import { expect, it, vi } from 'vitest';
import { blankCard } from '../../../engine/import/card';
import type { Assembled } from '../../../engine/pipeline';
import { readTool } from '../../../engine/import/tool';
import { shown, type Receipt } from '../../../model/chat';
import { appendPolished, appendReply, appendTranslation, appendUserMessage, editMessage, setBookmark, startChat } from '../../chat/chat-log';
import { projectGreetings } from '../../chat/greetings';
import { setModuleAlways } from '../../library/modules';
import type { Session } from '../../session';
import { answerable, testServer } from '../../testing';
import { inProcessTools } from '../../testing/tool-transport';
import { ToolHost } from '../host';
import { importTool, saveToolChat } from '../store';
import { requestsOf } from './message';

const server = testServer();
const call = (over: Partial<Receipt> = {}): Receipt => ({ id: crypto.randomUUID(), connection: 'c1', source: 'OpenRouter', model: 'm1', modelName: 'Model One', state: 'done', cut: null, error: null, finishReason: 'stop', usage: null, cost: null, replyId: null, firstTextMs: 100, totalMs: 900, cache: null, ...over });
const colors: Hazelle.Colors = { page: '#131216', surface: '#26232d', line: '#383441', text: '#f1ece4', muted: '#a8a1b4', accent: '#e6b35c', onAccent: '#1b1407', current: '#2f2b38', warn: '#e5484d' };

// A chat with a character greeting it twice over, the user's hello and a reply, read from this plugin's page.
function onPage(test: (session: Session, chat: string, module: string, read: () => Promise<Hazelle.Chat>) => Promise<void>) {
  const transport = inProcessTools(() => {});
  return server.withSession(async (session) => {
    await answerable(session);
    const tool = readTool(new TextEncoder().encode('//@api 1\n//@name hand\n//@author jin\n//@page Open'));
    if (!tool.ok) throw new Error('fixture');
    const added = await importTool(session.store, session.files, tool.tool);
    if (!added.ok) throw new Error(added.error);
    await setModuleAlways(session.store, added.data.id, true);
    const card = await session.store.create('character', { card: { ...blankCard('Mira'), greetings: ['Hello there.', 'Ahoy.'] }, folder: null, loreFolders: [] });
    if (!card.ok) throw new Error(card.error);
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, { title: null, character: card.data.id, models: {} }, projectGreetings(['Hello there.', 'Ahoy.'], [crypto.randomUUID(), crypto.randomUUID()], 1));
    await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
    const close = session.tools.page(added.data.id, { window: {} as Window, chat, theme: 'dark', colors, close: () => {} });
    try {
      await test(session, chat, added.data.id, async () => {
        await session.store.projections.evaluate(chat);
        await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
        return transport.frames[0]!.api!.page!.chat!;
      });
    } finally { close(); }
  }, (session, services) => new ToolHost(session, services, transport.open));
}
const reply = async (session: Session, chat: string, text: string, receipt: Receipt, message: string | null = null) => {
  const id = crypto.randomUUID();
  expect((await appendReply(session.store, chat, { id, message, replaces: null, at: 2, text, receipt, seed: id, reasoning: 'Thinking it over.' })).ok).toBe(true);
  return id;
};
const messages = (session: Session, chat: string) => session.store.foldedChat(chat).messages;

it('reads a message\'s marks and facts, its other versions by its id and the greeting\'s versions with their places on the card', () => onPage(async (session, chat, module, read) => {
  const hello = messages(session, chat)[1]!;
  await appendTranslation(session.store, chat, shown(hello).id, { text: '안녕', receipt: call({ state: 'cut', cut: 'length' }), at: 1 }, crypto.randomUUID());
  await editMessage(session.store, chat, messages(session, chat)[1]!, 'hello again', '안녕');
  const first = call({ state: 'cut', cut: 'length', tries: 2, pdf: true, discount: 'batch', usage: { inputTokens: 120, cachedInputTokens: 100, cacheWriteInputTokens: 30, outputTokens: 40, reasoningTokens: 7 } });
  const answered = await reply(session, chat, 'First.', first);
  await reply(session, chat, 'Second.', call({ state: 'failed', error: { kind: 'provider', status: 500, detail: 'boom' } }), answered);
  const second = shown(messages(session, chat)[2]!).id;
  await setBookmark(session.store, chat, answered, true, 'key');
  await saveToolChat(session.store, module, chat, [], [{ message: answered, version: second, text: 'B' }]);
  const page = await read();
  const [said, replied] = await page.messages();
  expect(said).toMatchObject({ edited: true, versions: 1, shown: 0, bookmark: null, badge: null, translation: { text: '안녕', sent: false, language: null, cut: true, outdated: true, of: 'shown' } });
  expect(replied).toMatchObject({ edited: false, versions: 2, shown: 1, bookmark: { name: 'key' }, badge: 'B', calls: [expect.objectContaining({ state: 'failed', error: { kind: 'provider', code: null, status: 500 } })] });
  expect(await page.versions(answered)).toEqual({ id: answered, shown: 1, versions: [
    expect.objectContaining({ raw: 'First.', greeting: null, calls: [{ model: 'm1', name: 'Model One', input: 120, cached: 100, output: 40, cost: null, ms: 900, connection: 'OpenRouter', firstMs: 100, cacheWrite: 30, reasoning: 7, tries: 2, discount: 'batch', pdf: true, state: 'cut', cut: 'length', finish: 'stop', error: null, toolsRefused: false }] }),
    expect.objectContaining({ version: second, raw: 'Second.' }),
  ] });
  expect((await page.versions(null))).toMatchObject({ shown: 1, versions: [{ raw: 'Hello there.', greeting: 0 }, { raw: 'Ahoy.', greeting: 1 }] });
  expect(await page.versions('gone')).toBeNull();
}));

it('reads what a version holds beyond the message, and the bytes of the pictures and readings it may read', () => onPage(async (session, chat, module, read) => {
  const preread = { material: 1000, brief: 200, receipt: call(), saved: { unit: 'usd' as const, amount: 0.01, source: 'price-list' as const } };
  const answered = await reply(session, chat, 'Raw.', call({ preread, agents: [{ agent: 'a1', name: 'Planner', stage: 'pre', receipt: call(), note: 'Be brief.' }] }));
  const raw = shown(messages(session, chat)[2]!).id;
  await appendPolished(session.store, chat, messages(session, chat)[2]!, 'Polished.', [{ agent: 'a2', name: 'Editor', stage: 'post', receipt: call(), memory: 'kept' }]);
  const version = shown(messages(session, chat)[2]!).id;
  await appendTranslation(session.store, chat, version, { text: '다듬음.', receipt: call({ modelName: 'Translator' }), at: 3 }, crypto.randomUUID());
  const saved = await session.files.save([new Uint8Array([1, 2, 3])]);
  if (!saved.ok) throw new Error(saved.error);
  const [file] = saved.data;
  const placed = { message: answered, version: raw, file: file!, type: 'image/png', size: 3, at: 1 };
  const tool = (owner: string) => ({ ...placed, paragraph: 0, width: 8, height: 8, tool: { module: owner, name: owner }, slot: 'a' });
  const scene = { paragraph: 0, shape: 'square' as const, setting: '1girl', framing: 'portrait', characters: [{ name: 'Mira', look: 'red hair', outfit: 'coat', action: 'waving', x: 0.5, y: 0.5 }] };
  const sent = { prompt: '1girl', negative: 'blurry', characters: [], width: 832, height: 1216, seed: 42 };
  const drawn = await session.store.create('illustration', { ...placed, at: 2, scene, receipt: null, model: { connection: 'c1', model: 'nai' }, sent }, { parent: chat });
  const own = await session.store.create('illustration', tool(module), { parent: chat });
  const other = await session.store.create('illustration', tool('another'), { parent: chat });
  const reading = await session.store.create('speech', { message: answered, version, of: 'translation', file: file!, type: 'audio/mpeg', size: 3, at: 1 }, { parent: chat });
  await session.store.create('remark', { message: answered, version, mascot: 'yeongae', expression: 'calm', line: 'Nice.', receipt: call(), model: { connection: 'c1', model: 'm1' }, at: 1 }, { parent: chat });
  if (!drawn.ok || !own.ok || !other.ok || !reading.ok) throw new Error('fixture');
  const page = await read();
  expect(await page.details({ id: answered, version })).toEqual({
    reasoning: 'Thinking it over.', unpolished: 'Raw.', direction: null, search: null, tools: [],
    beside: [
      expect.objectContaining({ kind: 'agent', name: 'Planner', stage: 'pre', reused: false, note: 'Be brief.', memory: null }),
      expect.objectContaining({ kind: 'agent', name: 'Editor', stage: 'post', note: null, memory: 'kept' }),
      expect.objectContaining({ kind: 'preread', material: 1000, brief: 200, saved: { unit: 'usd', amount: 0.01, estimated: true } }),
      { kind: 'translation', call: expect.objectContaining({ name: 'Translator' }) },
    ],
    pictures: [
      { by: 'self', id: own.data.id, paragraph: 0, type: 'image/png', width: 8, height: 8, slot: 'a', caption: null },
      { by: 'other', paragraph: 0 },
      { by: 'app', id: drawn.data.id, paragraph: 0, type: 'image/png', call: null, scene: { shape: 'square', setting: '1girl', framing: 'portrait', characters: scene.characters }, sent: { ...sent, steps: null, scale: null, rescale: null, sampler: null } },
    ],
    readings: [{ id: reading.data.id, of: 'translation', language: null, type: 'audio/mpeg' }],
    mascot: { name: '영애', face: 'calm', line: 'Nice.' },
  });
  expect(await page.details({ id: answered, version: 'gone' })).toBeNull();
  expect(await page.file(own.data.id)).toEqual({ type: 'image/png', bytes: new Uint8Array([1, 2, 3]) });
  expect(await page.file(reading.data.id)).toEqual({ type: 'audio/mpeg', bytes: new Uint8Array([1, 2, 3]) });
  expect(await page.file(other.data.id)).toBeNull();
}));

it('tells a plugin its own tool calls on a reply whole, another plugin\'s only as there, and one of no known plugin as such', () => onPage(async (session, chat, module, read) => {
  const asked = (name: string, owner?: string) => ({ id: name, name, arguments: '{"q":"tide"}', result: 'High.', ...(owner && { module: owner }) });
  const first = call({ tools: [asked('p1_look', module), { ...asked('p1_look', module), arguments: 'not json', result: null }] });
  const answered = await reply(session, chat, 'Reply.', call({ continues: first, tools: [asked('p2_other', 'another'), asked('p1_old')] }));
  const version = shown(messages(session, chat)[2]!).id;
  expect((await (await read()).details({ id: answered, version }))!.tools).toEqual([
    { by: 'self', call: 0, name: 'look', args: { q: 'tide' }, result: 'High.' },
    { by: 'self', call: 0, name: 'look', args: null, result: null },
    { by: 'other', call: 1 },
    { by: 'unknown', call: 1 },
  ]);
}));

it('tells each logged call the version it went with, its facts and what the prompt of a chat reply held', () => onPage(async (session, chat) => {
  const agent = call();
  const written = call({ agents: [{ agent: 'a1', name: 'Planner', stage: 'pre', receipt: agent }] });
  const answered = await reply(session, chat, 'Reply.', written);
  const version = shown(messages(session, chat)[2]!).id;
  const lore = [
    { id: 'l1', name: 'Port', why: { kind: 'keys', matched: [{ query: 'primary', key: 'port', source: { kind: 'message', id: answered } }] }, fate: { kind: 'placed', tokens: 10 } },
    { id: 'l2', name: 'Dock', why: { kind: 'keys', matched: [{ query: 'secondary', key: 'dock', source: { kind: 'entry', id: 'l1' } }] }, fate: { kind: 'merged', into: 'l1', tokens: 3 } },
    { id: 'l3', name: 'Sea', why: { kind: 'constant' }, fate: { kind: 'dropped', cause: 'budget', tokens: 99 } },
    { id: 'l4', name: 'Bay', why: { kind: 'decorator', name: 'keep_activate_after_match' }, fate: { kind: 'dropped', cause: 'no-block', target: 'ending' } },
  ];
  const memory = { by: null, sent: ['r1'], found: ['r2'], records: { over: 0, stale: 0, forgotten: 0, deleted: 0, changed: 0, rendered: 0 }, unrecorded: 0, covered: 4, missing: 1, slot: true };
  const prompt = { lore, loreBudget: 500, memory, dropped: 2 } as unknown as Assembled;
  const logged = (receipt: Receipt, at: number, purpose: 'reply' | 'agent' | 'memory', sent?: Assembled) => ({ chat, purpose, at, picked: false, receipt, request: { url: 'https://example.com', body: '{}' }, response: null, ...(sent && { prompt: sent }) });
  const told = requestsOf(session.store, chat, { entries: [logged(written, 1, 'reply', prompt), logged(agent, 2, 'agent'), logged(call(), 3, 'memory')], omitted: 0 });
  expect(told.map(({ message }) => message)).toEqual([{ id: answered, version }, { id: answered, version }, null]);
  expect(told[0]!.call).toMatchObject({ model: 'm1', state: 'done' });
  expect(told[0]!.sent).toEqual({
    lore: [
      { name: 'Port', owner: null, why: { kind: 'keys', matched: [{ key: 'port', of: 'keys', in: null }] }, fate: { kind: 'in' } },
      { name: 'Dock', owner: null, why: { kind: 'keys', matched: [{ key: 'dock', of: 'secondaryKeys', in: 'Port' }] }, fate: { kind: 'merged', into: 'Port' } },
      { name: 'Sea', owner: null, why: { kind: 'always' }, fate: { kind: 'out', cause: 'budget' } },
      { name: 'Bay', owner: null, why: { kind: 'kept' }, fate: { kind: 'out', cause: 'place', place: 'ending' } },
    ],
    budget: 500, memory: { by: null, sent: ['r1'], found: ['r2'], covered: 4, missing: 1, slot: true }, dropped: 2,
  });
  expect(told[1]!.sent).toBeNull();
}));
