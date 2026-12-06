import { expect, it, vi } from 'vitest';
import { readTool } from '../../../engine/import/tool';
import type { ToolReach } from '../../../engine/script-api';
import type { Receipt } from '../../../model/chat';
import type { Stored } from '../../../model/kinds';
import { toolId } from '../../../model/tool';
import { appendUserMessage, startChat } from '../../chat/chat-log';
import { setModuleAlways } from '../../library/modules';
import { setModuleModel } from '../../library/pack';
import type { Session } from '../../session';
import { answerable, testConnection, testModel, testServer } from '../../testing';
import { inProcessTools } from '../../testing/tool-transport';
import { ToolHost } from '../host';
import type { OpenFrame } from '../frame';
import { importTool } from '../store';
import { tunedWriter } from './models';

const server = testServer();
function withTools(test: (session: Session, connect: (open: OpenFrame) => ToolHost) => Promise<void>) {
  let open!: OpenFrame;
  return server.withSession((session) => test(session, (transport) => {
    open = transport;
    return session.tools as ToolHost;
  }), (session, services) => new ToolHost(session, services, (page) => open(page)));
}
const source = (version: string, lines: string) => {
  const read = readTool(new TextEncoder().encode(`//@api 1\n//@name test\n//@author jin\n//@version ${version}\n${lines}`));
  if (!read.ok) throw new Error('fixture');
  return read.tool;
};
async function fixture(session: Session, lines: string) {
  await answerable(session);
  const added = await importTool(session.store, session.files, source('1', lines));
  if (!added.ok) throw new Error(added.error);
  await setModuleAlways(session.store, added.data.id, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
  await session.store.projections.evaluate(chat);
  const tool = () => ({ module: added.data.id, tool: session.store.get('tool', toolId(added.data.id))!.value });
  const context = () => session.scriptPages.pageContext(chat, added.data.id)!;
  return { chat, module: added.data.id, tool, context };
}
const receipt: Receipt = { id: 'r1', connection: 'c1', source: 'OpenRouter', model: 'm1', modelName: 'Model One', state: 'done', cut: null, error: null, finishReason: 'stop', usage: { inputTokens: 12, outputTokens: 3, cachedInputTokens: null, cacheWriteInputTokens: null, reasoningTokens: null }, cost: null, replyId: null, firstTextMs: null, totalMs: 900, cache: null };

it("hands a plugin's model calls its settings, its own models' roles, speech options and signals, and answers their calls and causes", () => withTools(async (session, connect) => {
  const f = await fixture(session, '//@uses model\n//@uses embed\n//@uses speak\n//@image-model fast 빠른 그림\n//@decide-model judge 판정\n');
  const stop = new AbortController();
  const heard: Record<string, unknown> = {};
  const transport = inProcessTools((api) => api.on('prompt', async (chat) => {
    const asked = [{ role: 'user' as const, content: 'hi' }];
    heard.model = await chat.model('aux', asked, { settings: { temperature: 0.2, reasoning: { effort: 'low' } } });
    heard.badSettings = await chat.model('aux', asked, { settings: { context: 9 } as never }).catch(String);
    heard.translated = await chat.translate('Hi', { role: 'aux' });
    heard.drawn = await chat.draw({ prompt: 'sea' }, { role: 'fast' });
    heard.wrongKind = await chat.draw({ prompt: 'sea' }, { role: 'judge' }).catch(String);
    heard.decided = await chat.decide('in', { q: { type: 'noul', instructions: 'Is it?' } }, { role: 'judge' });
    heard.spoken = await chat.speak('Hi', { parts: ['dialogue'], language: 'Japanese', voice: 'v1' });
    heard.voices = await chat.voices();
    heard.embedded = await chat.embed(['a'], undefined, { signal: stop.signal }).catch(String);
    return null;
  }));
  const host = connect(transport.open);
  try {
    const context = f.context();
    let embedding: AbortSignal | undefined;
    const model = vi.fn<ToolReach['model']>(async () => ({ success: true, result: 'ok', receipt }));
    const translate = vi.fn<ToolReach['translate']>(async () => ({ success: false, result: '', reason: 'failed', code: 'prompt-missing' }));
    const draw = vi.fn<ToolReach['draw']>(async () => ({ ok: true, type: 'image/png', bytes: new Uint8Array([1]), sent: { width: 832, height: 1216, steps: null, scale: null, rescale: null, sampler: null, seed: 1 } }));
    const decide = vi.fn<ToolReach['decide']>(async () => ({ ok: true, model: 'd', answers: { q: { type: 'noul', noul: 0.9 } } }));
    const speak = vi.fn<ToolReach['speak']>(async () => ({ ok: true, type: 'audio/mpeg', bytes: new Uint8Array([2]) }));
    const voices = vi.fn<ToolReach['voices']>(async () => ({ ok: true, voices: [{ id: 'v1', name: 'Rachel', labels: { gender: 'female' }, preview: 'https://example.com/v1.mp3' }] }));
    const embed = vi.fn<ToolReach['embed']>((_texts, _as, _from, signal) => { embedding = signal; stop.abort(new Error('enough')); return new Promise<never>(() => {}); });
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, kind: 'new', by: 'user', reply: { index: 0, id: 'r', version: 'v' } } }, { ...context.host, model, translate, draw, decide, speak, voices, embed });
    expect(model.mock.calls[0]![6]).toEqual({ temperature: 0.2, reasoning: { effort: 'low' } });
    expect(heard.model).toEqual({ ok: true, text: 'ok', calls: [expect.objectContaining({ model: 'm1', name: 'Model One', input: 12, cached: null, output: 3, cost: null, ms: 900 })] });
    expect(heard.badSettings).toContain('Invalid settings');
    expect(translate.mock.calls[0]![5]).toBe('aux');
    expect(heard.translated).toEqual({ ok: false, reason: 'failed', code: 'prompt-missing' });
    expect(draw.mock.calls[0]![3]).toBe('fast');
    expect(heard.wrongKind).toContain('No image model named judge');
    expect(draw).toHaveBeenCalledTimes(1);
    expect(decide.mock.calls[0]![4]).toBe('judge');
    expect(speak.mock.calls[0]![3]).toEqual({ parts: ['dialogue'], into: 'Japanese', voice: 'v1' });
    expect(heard.voices).toEqual({ ok: true, voices: [{ id: 'v1', name: 'Rachel', labels: { gender: 'female' } }] });
    expect(heard.embedded).toContain('enough');
    expect(embedding!.aborted).toBe(true);
  } finally { host.close(); }
}));

it('tells which model each role runs on in the chat and what its catalog says it can do, and never its connection', () => withTools(async (session, connect) => {
  const f = await fixture(session, '//@uses model\n//@model quick 빠른\n//@decide-model judge 판정\n');
  const [connection] = session.store.list('connection');
  const price = { input: 1, output: 2, cacheRead: 0.1, cacheWrite: null, tiers: [{ above: 200_000, input: 2, output: 4, cacheRead: null, cacheWrite: null }] };
  await session.store.update('connection', connection!.id, (current) => ({ ...current, starred: current.starred.map((model) => ({ ...model, input: ['text', 'image'], contextLength: 32_000, maxOutput: 4_000, price })) }));
  let roles: Hazelle.Roles | undefined;
  const transport = inProcessTools((api) => api.on('prompt', async (chat) => { roles = (await chat.setup()).roles; return null; }));
  const host = connect(transport.open);
  try {
    const context = f.context();
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, kind: 'new', by: 'user', reply: { index: 0, id: 'r', version: 'v' } } }, context.host);
    const facts = { type: 'openrouter', id: testModel.id, name: testModel.name, vision: true, search: null, reasoning: null, context: 32_000, reply: 4_000, price };
    expect(roles).toEqual({ main: facts, aux: facts, translate: facts, embed: null, decide: null, image: null, speech: null, own: { quick: facts, judge: null } });
    expect(JSON.stringify(roles)).not.toContain(connection!.id);
  } finally { host.close(); }
}));

it("lays a plugin's settings over the 설정 묶음's without its seed, and refuses one the model does not take by the plugin's name", () => {
  const connection: Stored<'connection'> = { id: 'c', kind: 'connection', parent: null, rev: 1, value: testConnection };
  const writer = { route: { connection, model: { ...testModel, reasoning: true, takes: { settings: null, reasoning: { off: false, levels: ['low', 'high'], budget: null, adaptive: false } } } }, settings: { seed: 7, temperature: 1, topP: 0.9 } };
  expect(tunedWriter(writer, { temperature: 0.2, maxTokens: 300, reasoning: { effort: 'low' } })).toEqual({ ...writer, settings: { temperature: 0.2, topP: 0.9, maxOutput: 300, reasoning: { kind: 'level', level: 'low' } } });
  expect(tunedWriter(writer, { reasoning: 'off' })).toEqual({ refused: 'reasoning' });
  expect(tunedWriter(writer, { seed: 3 })).toMatchObject({ settings: { seed: 3 } });
});

it("drops a pick for a plugin's own model whose line changed its kind in an update", () => server.withSession(async (session) => {
  const added = await importTool(session.store, session.files, source('1', '//@model art 그림\n//@model quick 빠른\n'));
  if (!added.ok) throw new Error(added.error);
  const picked = { connection: 'c', model: 'm' };
  await setModuleModel(session.store, added.data.id, picked, 'art');
  await setModuleModel(session.store, added.data.id, picked, 'quick');
  await importTool(session.store, session.files, source('2', '//@image-model art 그림\n//@model quick 빠른\n'));
  expect(session.store.get('module', added.data.id)!.value.models).toEqual({ quick: picked });
}));
