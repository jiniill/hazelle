import { runInNewContext } from 'node:vm';
import { noOutcome } from '../scripts/binding';
import { describe, expect, it, vi } from 'vitest';
import portingSample from '../../engine/import/fixtures/porting-sample.js.txt?raw';
import { readToolFile } from '../../engine/import/risu-plugin';
import { readTool } from '../../engine/import/tool';
import type { ToolEvent, ToolReach } from '../../engine/script-api';
import { without } from '../../model/fields';
import { toolId } from '../../model/tool';
import { memoryId } from '../../model/memory';
import type { Down, Up } from '../../tool-api/protocol';
import { type Receipt, shown } from '../../model/chat';
import { SIGNATURE } from '../../engine/assets';
import { keepAttachments } from '../files/attachments';
import { appendReply, appendScripted, appendTranslation, appendUserMessage, editMessage, startChat } from '../chat/chat-log';
import { editModule, setModuleAlways, setModuleDeleted } from '../library/modules';
import { setOrder } from '../library/characters';
import { createFolder } from '../library/folders';
import { importPortraits } from '../tasks/likeness';
import { ToolLate, ToolStuck } from '../scripts/binding';
import type { Session } from '../session';
import { directTransport, holdTransport } from '../models/relay';
import { answerable, inTurn, saying, speaking, stubRelay, testLog, testServer, TURNING } from '../testing';
import { RELAY_HEADER } from '../../contracts/http';
import { setGrant, setModels } from '../library/pack';
import { blankCard } from '../../engine/import/card';
import { chatNow, translationInput } from '../chat/chat-context';
import { translate, translateOnTool } from '../tasks/translate';
import { projectGreetings } from '../chat/greetings';
import { upsertChatLore } from '../library/lore';
import { inProcessRisu, inProcessTools } from '../testing/tool-transport';
import { ToolHost } from './host';
import { UNLOAD_MS, type OpenFrame } from './frame';
import type { TrialCalls } from './frame-state';
import { LIMITS } from '../../tool-api/limits';
import { importTool, saveToolChat, setToolData, setToolSettings, toolChatData, toolData, toolDataId } from './store';

const server = testServer();
function withTools(test: (session: Session, connect: (open: OpenFrame) => ToolHost) => Promise<void>) {
  let open!: OpenFrame;
  return server.withSession((session) => test(session, (transport) => {
    open = transport;
    return session.tools as ToolHost;
  }), (session, services) => new ToolHost(session, services, (page) => open(page)));
}
const source = (version = '1', uses = '//@uses model\n') => {
  const result = readTool(new TextEncoder().encode(`//@api 1\n//@name test\n//@author jin\n//@version ${version}\n${uses}//@page Open\n//@menu now Now\n//@setting {"key":"title","type":"text","label":"Title","default":"A"}`));
  if (!result.ok) throw new Error('fixture');
  return result.tool;
};
// The receipt a model call that answered leaves.
const replied: Receipt = { id: 'r1', connection: 'c1', source: 'OpenRouter', model: 'm1', modelName: 'Model One', state: 'done', cut: null, error: null, finishReason: 'stop', usage: null, cost: null, replyId: null, firstTextMs: null, totalMs: 900, cache: null };
// A Risu plugin's file as it imports, its uses read from its code.
const risuPlugin = (name = 'test', code = '') => {
  const result = readToolFile(new TextEncoder().encode(`//@api 3.0\n//@name ${name}\n${code}`));
  if (!result.ok) throw new Error('fixture');
  return result.tool;
};
async function fixture(session: Session, uses?: string, greeting?: string) {
  await answerable(session);
  const added = await importTool(session.store, session.files, source('1', uses));
  if (!added.ok) throw new Error(added.error);
  await setModuleAlways(session.store, added.data.id, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  const card = greeting === undefined ? null : await session.store.create('character', { card: { ...blankCard('Mira'), greetings: [greeting] }, folder: null, loreFolders: [] });
  if (card && !card.ok) throw new Error(card.error);
  await startChat(session.store, chat, { title: null, character: card?.data.id ?? null, models: {} }, card && projectGreetings([greeting!], [crypto.randomUUID()], 0));
  await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
  await session.store.projections.evaluate(chat);
  const tool = () => ({ module: added.data.id, tool: session.store.get('tool', toolId(added.data.id))!.value });
  const context = () => session.scriptPages.pageContext(chat, added.data.id)!;
  return { chat, module: added.data.id, tool, context };
}
const colors: Hazelle.Colors = { page: '#131216', surface: '#26232d', line: '#383441', text: '#f1ece4', muted: '#a8a1b4', accent: '#e6b35c', onAccent: '#1b1407', current: '#2f2b38', warn: '#e5484d' };
const page = (chat: string | null = null) => ({ window: {} as Window, chat, theme: 'dark' as const, colors, close: vi.fn() });

it('handshakes once, memoizes event reads, and sends only changed message tails', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools((api) => {
    api.on('prompt', async (chat) => {
      const messages = await chat.messages();
      await chat.state.get('summary');
      chat.state.set('summary', null);
      return messages.at(-1)!.text;
    });
  });
  const host = connect(transport.open);
  const reads = vi.spyOn(session.files, 'read');
  const states = vi.spyOn(session.store.evaluation, 'state');
  try {
    await host.warm(f.chat);
    const run = async () => { const context = f.context(); return host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, context.host); };
    expect(await run()).toMatchObject({ value: 'hello', writes: [['tool:jin/test:summary', ' null']] });
    expect(states).toHaveBeenCalledTimes(1);
    expect(await run()).toMatchObject({ value: 'hello' });
    expect(transport.frames).toHaveLength(1);
    expect(reads).toHaveBeenCalledTimes(1);
    const answers = (transport.frames[0]!.host.sent as Down[]).filter((message) => message.kind === 'answer' && typeof message.value === 'object' && message.value !== null && 'items' in message.value);
    expect(answers.map((message) => (message as Extract<Down, { kind: 'answer' }>).value)).toEqual([{ from: 0, items: [expect.objectContaining({ text: 'hello' })] }, { from: 1, items: [] }]);
  } finally { host.close(); }
}));

it('names each message by its own id and the version shown', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const said = session.store.foldedChat(f.chat).messages[0]!;
  await editMessage(session.store, f.chat, said, 'edited', null);
  await session.store.projections.evaluate(f.chat);
  let read: Hazelle.Message[] = [];
  const transport = inProcessTools((api) => { api.on('prompt', async (chat) => { read = await chat.messages(); return null; }); });
  const host = connect(transport.open);
  try {
    const context = f.context();
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, context.host);
    const edited = shown(session.store.foldedChat(f.chat).messages[0]!).id;
    expect(edited).not.toBe(said.id);
    expect(read).toEqual([expect.objectContaining({ index: 0, id: said.id, version: edited, text: 'edited' })]);
  } finally { host.close(); }
}));

it('tells whoever waits on its run what it says it is doing, trimmed and cut', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools((api) => api.on('prompt', (chat) => { chat.progress(` ${'가'.repeat(60)}`); return null; }));
  const host = connect(transport.open);
  try {
    const context = f.context();
    const progress = vi.fn<ToolReach['progress']>();
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, { ...context.host, progress });
    await vi.waitFor(() => expect(progress.mock.calls).toEqual([['가'.repeat(LIMITS.progressChars.value)]]));
  } finally { host.close(); }
}));

it('answers an input item with the text it returns and refuses any other answer', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools((api) => api.on('input', (_chat, item, text) => item === 'tidy' ? `${text}!` : 3 as unknown as string));
  const host = connect(transport.open);
  try {
    const context = f.context();
    expect(await host.run(f.chat, f.tool(), context.scope, { kind: 'input', item: 'tidy', text: 'hi' }, context.host)).toMatchObject({ value: 'hi!' });
    await expect(host.run(f.chat, f.tool(), context.scope, { kind: 'input', item: 'count', text: 'hi' }, context.host)).rejects.toThrow('Invalid tool outcome');
  } finally { host.close(); }
}));

it('aborts the model call an input item is waiting on when the run is stopped', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools((api) => api.on('input', async (chat, _item, text) => { await chat.model('main', [{ role: 'user', content: text }]); return 'never'; }));
  const host = connect(transport.open);
  let call!: AbortSignal;
  const model = vi.fn((_role: unknown, _messages: unknown, _owner: unknown, signal?: AbortSignal) => { call = signal!; return new Promise<never>(() => {}); });
  try {
    const context = f.context();
    const stop = new AbortController();
    const running = host.run(f.chat, f.tool(), context.scope, { kind: 'input', item: 'tidy', text: 'hi' }, { ...context.host, model }, stop.signal);
    await vi.waitFor(() => expect(model).toHaveBeenCalled());
    stop.abort();
    await expect(running).rejects.toThrow();
    expect(call.aborted).toBe(true);
  } finally { host.close(); }
}));

it('runs a draft as no installed plugin, keeping its storage and settings writes in its own copy across its events, lists the calls each made as its code names them, a failed one\'s and its console lines too, and names an error\'s line', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const code = [
    '//@api 1', '//@name draft', '//@author jin', '//@setting {"key":"title","type":"text","label":"Title","default":"A"}', '',
    'hazelle.on("prompt", async (chat) => { await hazelle.storage.set("seen", ((await hazelle.storage.get("seen")) ?? 0) + 1); await hazelle.setSetting("title", "B"); chat.state.set("n", 2); return `${await hazelle.storage.get("seen")}${(await hazelle.settings()).title}`; });',
    'hazelle.on("menu", () => { throw new Error("boom"); });',
    'hazelle.on("sending", async () => { console.info("late", { n: 1 }); await hazelle.assets.save(new Uint8Array(3)).catch(() => {}); for (let n = 0; n < 100; n++) await hazelle.storage.keys(); throw new Error("late"); });',
  ].join('\n');
  const read = readTool(new TextEncoder().encode(code));
  if (!read.ok) throw new Error('fixture');
  const draft = { code, module: null, tool: { manifest: read.tool.manifest, settings: { title: 'A' } } };
  const transport = inProcessTools((api, text) => {
    Object.defineProperty(globalThis, 'hazelle', { value: api, configurable: true });
    // As sandbox/api.ts names a plugin's code, so a stack names its lines.
    return (0, eval)(`${text}\n//# sourceURL=hazelle-plugin.js`) as void;
  });
  const host = connect(transport.open);
  const stored = () => [session.store.list('tool').length, session.store.list('tooldata').length];
  const before = stored();
  try {
    const { scope, host: reach } = f.context();
    let calls: TrialCalls[] = [];
    const trial = (...events: ToolEvent[]) => host.trial(f.chat, draft, new AbortController().signal, async (run, made) => {
      const ran = [];
      calls = [];
      for (const event of events) {
        try { ran.push(await run(scope, event, reach)); } finally { calls.push(made()); }
      }
      return ran;
    });
    const prompt: ToolEvent = { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } };
    expect(await trial(prompt, prompt)).toMatchObject([
      { outcome: { value: '1B', writes: [[expect.stringMatching(/:n$/), expect.any(String)]] }, writes: [{ kind: 'storage', key: 'seen', value: 1 }, { kind: 'setting', key: 'title', value: 'B' }] },
      { outcome: { value: '2B' }, writes: [{ kind: 'storage', key: 'seen', value: 2 }, { kind: 'setting', key: 'title', value: 'B' }] },
    ]);
    expect(calls).toEqual([
      { made: [{ method: 'hazelle.storage.get', args: '"seen"', gave: '', failed: false }, { method: 'hazelle.storage.set', args: '"seen", 1', gave: '', failed: false }, { method: 'hazelle.setSetting', args: '"title", "B"', gave: '', failed: false }, { method: 'hazelle.storage.get', args: '"seen"', gave: '1', failed: false }, { method: 'hazelle.settings', args: '', gave: '{"title":"B"}', failed: false }], omitted: 0 },
      { made: [{ method: 'hazelle.storage.get', args: '"seen"', gave: '1', failed: false }, { method: 'hazelle.storage.set', args: '"seen", 2', gave: '', failed: false }, { method: 'hazelle.setSetting', args: '"title", "B"', gave: '', failed: false }, { method: 'hazelle.storage.get', args: '"seen"', gave: '2', failed: false }, { method: 'hazelle.settings', args: '', gave: '{"title":"B"}', failed: false }], omitted: 0 },
    ]);
    await expect(trial({ kind: 'sending', text: 'hi', turn: { ...TURNING, message: TURNING.reply } })).rejects.toMatchObject({ message: 'late' });
    expect(calls[0]!.made).toHaveLength(100);
    expect(calls[0]!.made.slice(0, 3)).toEqual([{ method: 'console.info', args: '"late {\\"n\\":1}"', gave: '', failed: false }, { method: 'hazelle.assets.save', args: '"<3 bytes>"', gave: 'Not run in a test', failed: true }, { method: 'hazelle.storage.keys', args: '', gave: '[]', failed: false }]);
    expect(calls[0]!.omitted).toBe(2);
    await expect(trial({ kind: 'menu', item: 'now' })).rejects.toMatchObject({ message: 'boom', line: 7 });
    expect(await trial({ kind: 'input', item: 'tidy', text: '' })).toEqual([null]);
    expect(stored()).toEqual(before);
  } finally { host.close(); Reflect.deleteProperty(globalThis, 'hazelle'); }
}));

it('runs a draft over what the plugin it would replace has stored, its own writes on top, and leaves that as it was', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  await setToolData(session, f.module, 'seen', 5);
  await setToolData(session, f.module, 'old', 1);
  await saveToolChat(session.store, f.module, f.chat, [['note', 'kept']], []);
  const code = [
    '//@api 1', '//@name draft', '//@author jin', '',
    'hazelle.on("prompt", async (chat) => {',
    '  const before = [await hazelle.storage.get("seen"), (await hazelle.storage.keys()).sort(), await chat.data.get("note"), await chat.data.keys()];',
    '  await hazelle.storage.set("seen", 6); await hazelle.storage.delete("old"); await hazelle.storage.set("new", true);',
    '  return JSON.stringify([before, await hazelle.storage.get("seen"), await hazelle.storage.get("old") ?? null, (await hazelle.storage.keys()).sort()]);',
    '});',
  ].join('\n');
  const read = readTool(new TextEncoder().encode(code));
  if (!read.ok) throw new Error('fixture');
  const transport = inProcessTools((api, text) => {
    Object.defineProperty(globalThis, 'hazelle', { value: api, configurable: true });
    return (0, eval)(text) as void;
  });
  const host = connect(transport.open);
  try {
    const { scope, host: reach } = f.context();
    const run = (module: string | null) => host.trial(f.chat, { code, module, tool: { manifest: read.tool.manifest, settings: {} } }, new AbortController().signal, (run) => run(scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, reach));
    expect(JSON.parse((await run(f.module))!.outcome.value as string)).toEqual([[5, ['old', 'seen'], 'kept', ['note']], 6, null, ['new', 'seen']]);
    expect(JSON.parse((await run(null))!.outcome.value as string)).toEqual([[null, [], null, []], 6, null, ['new', 'seen']]);
    expect([await toolData(session, f.module, 'seen'), await toolData(session, f.module, 'old'), await toolData(session, f.module, 'new')]).toEqual([{ ok: true, data: 5 }, { ok: true, data: 1 }, { ok: true, data: undefined }]);
    expect(toolChatData(session.store, f.module, f.chat, 'note')).toBe('kept');
  } finally { host.close(); Reflect.deleteProperty(globalThis, 'hazelle'); }
}));

it('reads a version\'s translation with its message', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const said = shown(session.store.foldedChat(f.chat).messages[0]!);
  await appendTranslation(session.store, f.chat, said.id, { text: '안녕', receipt: null, at: 1 }, crypto.randomUUID());
  let read: Hazelle.Message[] = [];
  const transport = inProcessTools((api) => { api.on('prompt', async (chat) => { read = await chat.messages(); return null; }); });
  const host = connect(transport.open);
  try {
    const context = f.context();
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, context.host);
    expect(read).toEqual([expect.objectContaining({ text: 'hello', translation: { text: '안녕', sent: false, language: null, cut: false, outdated: false, of: 'shown' } })]);
  } finally { host.close(); }
}));

it('asks for its page from the background, shown as asking until the page comes up, and not again while it is open', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools((api) => { api.on('menu', (chat) => chat.openPage()); });
  const host = connect(transport.open);
  try {
    const context = f.context();
    const press = () => host.run(f.chat, f.tool(), context.scope, { kind: 'menu', item: 'now' }, context.host);
    await press();
    await vi.waitFor(() => expect(host.frames().get(f.module)).toEqual({ menu: [], actions: [], chat: f.chat, asking: true, page: true }));
    const close = host.page(f.module, page(f.chat));
    expect(host.frames().has(f.module)).toBe(false);
    await press();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(host.frames().has(f.module)).toBe(false);
    close();
  } finally { host.close(); }
}));

it('reads the calls that wrote a reply with its message, a continued reply\'s in order', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const call = (over: Partial<Receipt>): Receipt => ({ id: crypto.randomUUID(), connection: 'c1', source: 'OpenRouter', model: 'm1', modelName: 'Model One', state: 'done', cut: null, error: null, finishReason: 'stop', usage: null, cost: null, replyId: null, firstTextMs: 100, totalMs: 900, cache: null, ...over });
  const first = call({ state: 'cut', cut: 'length', usage: { inputTokens: 120, cachedInputTokens: 100, cacheWriteInputTokens: null, outputTokens: 40, reasoningTokens: null }, cost: { unit: 'usd', amount: 0.002, source: 'price-list' } });
  const id = crypto.randomUUID();
  expect((await appendReply(session.store, f.chat, { id, message: null, replaces: null, at: 2, text: 'Hi. And more.', receipt: call({ cost: 'pending', totalMs: 300, continues: first }), seed: id })).ok).toBe(true);
  await session.store.projections.evaluate(f.chat);
  let read: Hazelle.Message[] = [];
  const transport = inProcessTools((api) => { api.on('prompt', async (chat) => { read = await chat.messages(); return null; }); });
  const host = connect(transport.open);
  try {
    const context = f.context();
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, context.host);
    const facts = { connection: 'OpenRouter', firstMs: 100, cacheWrite: null, reasoning: null, tries: null, discount: null, pdf: false, cut: null, finish: 'stop', error: null, toolsRefused: false };
    expect(read.map(({ calls }) => calls)).toEqual([[], [
      { model: 'm1', name: 'Model One', input: 120, cached: 100, output: 40, cost: { unit: 'usd', amount: 0.002, estimated: true }, ms: 900, ...facts, state: 'cut', cut: 'length' },
      { model: 'm1', name: 'Model One', input: null, cached: null, output: null, cost: null, ms: 300, ...facts, state: 'done' },
    ]]);
  } finally { host.close(); }
}));

it('keeps a draft\'s chat open for its run, so it reads the chat\'s log after the studio\'s read of it let go', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const chat = crypto.randomUUID();
  const writing = session.store.retainChat(chat, { created: true });
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
  writing.release();
  const scope = (await chatNow(session, chat, new AbortController().signal))!;
  await vi.waitFor(() => expect(session.store.scopeState(chat)).toBe('unloaded'));
  const code = ['//@api 1', '//@name draft', '//@author jin', '', 'hazelle.on("prompt", async (chat) => (await chat.messages()).map(({ text }) => text).join());'].join('\n');
  const read = readTool(new TextEncoder().encode(code));
  if (!read.ok) throw new Error('fixture');
  const transport = inProcessTools((api, text) => {
    Object.defineProperty(globalThis, 'hazelle', { value: api, configurable: true });
    return (0, eval)(text) as void;
  });
  const host = connect(transport.open);
  try {
    const ran = await host.trial(chat, { code, module: null, tool: { manifest: read.tool.manifest, settings: {} } }, new AbortController().signal, (run) => run(scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, f.context().host));
    expect(ran).toMatchObject({ outcome: { value: 'hello' } });
    expect(session.store.scopeState(chat)).toBe('unloaded');
  } finally { host.close(); Reflect.deleteProperty(globalThis, 'hazelle'); }
}));

it('reads the greeting apart from the messages, which count from after it', () => withTools(async (session, connect) => {
  const f = await fixture(session, '', 'Welcome, {{user}}.');
  let read: { greeting: string | null; messages: Hazelle.Message[] } | null = null;
  const transport = inProcessTools((api) => { api.on('prompt', async (chat) => { read = { greeting: await chat.greeting(), messages: await chat.messages() }; return null; }); });
  const host = connect(transport.open);
  try {
    const context = f.context();
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, context.host);
    expect(read).toEqual({ greeting: expect.stringMatching(/^Welcome, (?!\{\{)/), messages: [expect.objectContaining({ index: 0, text: 'hello' })] });
  } finally { host.close(); }
}));

it('takes a tool\'s removal of a message the chat holds, and of no other', () => withTools(async (session, connect) => {
  const f = await fixture(session, '', 'Welcome.');
  const transport = inProcessTools((api) => { api.on('prompt', (chat) => { chat.remove(0); chat.remove(1); chat.remove(-1); return null; }); });
  const host = connect(transport.open);
  try {
    const context = f.context();
    expect((await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, context.host)).removed).toEqual([0]);
  } finally { host.close(); }
}));

it('unsets a variable back to the default the bot gives it', () => withTools(async (session, connect) => {
  const f = await fixture(session, '', 'Welcome.');
  let read: (string | undefined)[] = [];
  const transport = inProcessTools((api) => { api.on('prompt', async (chat) => { read = [await chat.variables.get('hp'), await chat.variables.get('mp')]; chat.variables.delete('hp'); chat.variables.delete('mp'); return null; }); });
  const host = connect(transport.open);
  try {
    const context = f.context();
    const scope = { ...context.scope, card: { ...context.scope.card!, variables: [['hp', '10'], ['mp', '5']] as [string, string][] }, variables: [['hp', '3']] as [string, string][] };
    const outcome = await host.run(f.chat, f.tool(), scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, context.host);
    expect(read).toEqual(['3', '5']);
    expect(outcome.writes).toEqual([['hp', '10']]);
  } finally { host.close(); }
}));

it('refuses undeclared spending and forged event contexts, and isolates module storage', () => withTools(async (session, connect) => {
  const f = await fixture(session, '');
  let answer: Hazelle.ModelAnswer | null = null;
  let fetched: Hazelle.FetchAnswer | null = null;
  let decided: Hazelle.DecideAnswer | null = null;
  let unbounded = '';
  let unnamed = '';
  let drawn: Hazelle.DrawAnswer | null = null;
  let undrawable = '';
  let unseen = '';
  const transport = inProcessTools((api) => api.on('prompt', async (chat) => {
    answer = await chat.model('aux', [{ role: 'user', content: 'hi' }]);
    fetched = await chat.fetch('https://api.example.com/');
    decided = await chat.decide('hi', { here: { type: 'noul', instructions: 'Is she here?' } });
    unbounded = await chat.decide('hi', { 'bad id': { type: 'noul', instructions: 'Is she here?' } }).then(() => '', (error: Error) => error.message);
    unnamed = await chat.model('sorter', [{ role: 'user', content: 'hi' }]).then(() => '', (error: Error) => error.message);
    drawn = await chat.draw({ prompt: '1girl' });
    undrawable = await chat.draw({ prompt: '1girl', shape: 'wide' as never }).then(() => '', (error: Error) => error.message);
    unseen = await chat.model('aux', [{ role: 'system', content: 'look', pictures: [new Uint8Array([137, 80, 78, 71])] }]).then(() => '', (error: Error) => error.message);
    return null;
  }));
  const host = connect(transport.open);
  try {
    const context = f.context();
    const model = vi.fn<ToolReach['model']>();
    const fetch = vi.fn<ToolReach['fetch']>();
    const decide = vi.fn<ToolReach['decide']>();
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, { ...context.host, model, fetch, decide });
    expect(answer).toEqual({ ok: false, reason: 'not-declared' });
    expect(fetched).toEqual({ ok: false, reason: 'not-declared' });
    expect(decided).toEqual({ ok: false, reason: 'not-declared' });
    expect(unbounded).toContain('Invalid questions');
    expect(unnamed).toContain('No model named sorter');
    expect(drawn).toEqual({ ok: false, reason: 'not-declared' });
    expect(undrawable).toContain('Invalid picture');
    expect(unseen).toContain('Invalid messages');
    expect(model).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(decide).not.toHaveBeenCalled();
    const frame = transport.frames[0]!;
    frame.emit({ kind: 'call', call: 900, event: 9999, method: 'model', args: ['aux', []] });
    await vi.waitFor(() => expect(frame.host.sent).toContainEqual(expect.objectContaining({ kind: 'answer', call: 900, ok: false, value: 'stopped' })));
    const other = await session.store.create('module', { name: 'other', description: '', namespace: null, loreFolders: [], regex: [], triggers: [], toggles: [] });
    if (!other.ok) throw new Error('fixture');
    await setToolData(session, other.data.id, 'secret', 'private');
    expect(await frame.api!.storage.get('secret')).toBeUndefined();
  } finally { host.close(); }
}));

it('tells a model call\'s reply as far as it is written, sent a part at a time, and stops the call its signal aborts', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const heard: string[] = [];
  const stop = new AbortController();
  let stopped: unknown;
  const transport = inProcessTools((api) => api.on('prompt', async (chat) => {
    await chat.model('aux', [{ role: 'user', content: 'hi' }], { onText: (text) => heard.push(text) });
    stopped = await chat.model('aux', [{ role: 'user', content: 'again' }], { signal: stop.signal }).catch((error: unknown) => error);
    return null;
  }));
  const host = connect(transport.open);
  try {
    const context = f.context();
    let call: AbortSignal | undefined;
    const model = vi.fn<ToolReach['model']>(async (_role, messages, _from, signal, onText) => {
      if (messages[0]!.content === 'again') { call = signal; stop.abort(new Error('enough')); return new Promise<never>(() => {}); }
      for (const text of ['The ti', 'The tide', 'The']) onText!(text);
      return { success: true, result: 'The', receipt: replied };
    });
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, { ...context.host, model });
    expect(heard).toEqual(['The ti', 'The tide', 'The']);
    expect(transport.frames[0]!.host.sent.filter((message) => (message as Down).kind === 'part')).toMatchObject([{ from: 0, text: 'The ti' }, { from: 6, text: 'de' }, { from: 3, text: '' }]);
    expect(stopped).toEqual(new Error('enough'));
    expect(model.mock.calls[1]![4]).toBeUndefined();
    await vi.waitFor(() => expect(call!.aborted).toBe(true));
  } finally { host.close(); }
}));

it("asks a model call to search the web, answers the pages it cites, and reads the app's own memory of the chat", () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const record = { id: 'r1', sources: [{ message: 'm1', version: 'v1' }], print: 'p', when: '밤', where: null, who: ['Mira'], what: 'Mira lit the lamp.', lines: [{ speaker: 'Mira', text: 'There.' }], outcome: 'The room is lit.', receipt: null, at: 1, pinned: true as const };
  await session.store.create('memory', { records: [{ ...record, receipt: { modelName: 'Gemini' } as Receipt, edited: true, recalled: true, state: [{ about: 'Mira', field: 'mood', value: 'calm' }], opens: ['the letter'], closes: [] }], chapters: [{ ...record, id: 'c1', from: 'risu', records: [{ id: 'r1', at: 1 }] }], state: [{ about: 'Mira', field: 'mood', value: 'calm', record: 'r1' }], threads: [{ id: 't', text: 'the letter', opened: 'r1' }] }, { id: memoryId(f.chat), parent: f.chat });
  let answered: unknown;
  let memory: unknown;
  const transport = inProcessTools((api) => api.on('prompt', async (chat) => {
    answered = await chat.model('aux', [{ role: 'user', content: 'news' }], { search: true });
    memory = await chat.memory();
    return null;
  }));
  const host = connect(transport.open);
  try {
    const context = f.context();
    const model = vi.fn<ToolReach['model']>(() => Promise.resolve({ success: true, result: 'Rain.', sources: [{ url: 'https://example.com/a', title: 'A' }], receipt: replied }));
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, { ...context.host, model });
    expect(model.mock.calls[0]![5]).toBe(true);
    expect(answered).toEqual({ ok: true, text: 'Rain.', sources: [{ url: 'https://example.com/a', title: 'A' }], calls: [expect.objectContaining({ model: 'm1', name: 'Model One', input: null, cached: null, output: null, cost: null, ms: 900 })] });
    const shown = { messages: ['m1'], when: '밤', where: null, who: ['Mira'], what: 'Mira lit the lamp.', lines: [{ speaker: 'Mira', text: 'There.' }], outcome: 'The room is lit.', pinned: true, forgotten: false, versions: ['v1'], at: 1 };
    expect(memory).toEqual({
      records: [{ id: 'r1', ...shown, edited: true, model: 'Gemini', from: null, recalled: true, carried: null, changes: [{ about: 'Mira', field: 'mood', value: 'calm' }], opens: ['the letter'], closes: [] }],
      chapters: [{ id: 'c1', ...shown, edited: false, model: null, from: 'risu', records: ['r1'] }],
      facts: [{ about: 'Mira', field: 'mood', value: 'calm', record: 'r1' }],
      threads: ['the letter'],
      openThreads: [{ text: 'the letter', record: 'r1' }],
    });
  } finally { host.close(); }
}));

it('offers a page\'s 되돌리기 as a notice under a cap of its own, runs it on the page once pressed, tells when nothing could run it any more, and refuses it in an event', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const undone: number[] = [];
  let refused: unknown;
  let shown: Hazelle.Chat | undefined;
  const transport = inProcessTools((api) => {
    if (api.page) { shown = api.page.chat!; return; }
    api.on('prompt', async (chat) => { refused = await chat.undoable('removed', () => {}).catch((error: unknown) => error); return null; });
  });
  const host = connect(transport.open);
  const offered = () => session.scriptInteractions.snapshot().notes.flatMap((note) => (note.kind === 'said' && note.undo ? [{ text: note.text, pressed: note.pressed, ...note.undo }] : []));
  try {
    const context = f.context();
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, context.host);
    expect(refused).toEqual(expect.objectContaining({ message: expect.stringContaining('An event ends before a press') }));
    const close = host.page(f.module, page(f.chat));
    const chat = await vi.waitFor(() => { expect(shown).toBeDefined(); return shown!; });
    const answers = await Promise.all(Array.from({ length: LIMITS.undoablesAMinute.value + 1 }, (_, at) => chat.undoable(`removed ${at}`, () => { undone.push(at); }).then(() => 'offered', (error: Error) => error.message)));
    expect(answers).toEqual([...Array.from({ length: LIMITS.undoablesAMinute.value }, () => 'offered'), 'flood']);
    expect(offered()).toHaveLength(LIMITS.undoablesAMinute.value);
    expect(offered()[3]).toMatchObject({ text: 'removed 3', pressed: true });
    offered()[3]!.run();
    await vi.waitFor(() => expect(undone).toEqual([3]));
    expect(offered()[0]!.gone.aborted).toBe(false);
    close();
    await vi.waitFor(() => expect(offered()[0]!.gone.aborted).toBe(true));
  } finally { host.close(); }
}));

it('passes a model call its cache points and nothing else of a message', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools((api) => api.on('prompt', async (chat) => {
    await chat.model('aux', [{ role: 'system', content: 'rules', cache: true, extra: 1 } as Hazelle.ModelMessage, { role: 'user', content: 'hi' }]);
    return null;
  }));
  const host = connect(transport.open);
  try {
    const context = f.context();
    const model = vi.fn<ToolReach['model']>(() => Promise.resolve({ success: true, result: '', receipt: replied }));
    await host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, { ...context.host, model });
    expect(model.mock.calls[0]![1]).toEqual([{ role: 'system', content: 'rules', cache: true }, { role: 'user', content: 'hi' }]);
  } finally { host.close(); }
}));

it('hands a tool the paragraphs finished of a reply still being written, and saves nothing but pictures in it', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  let wrote = '';
  const heard: Hazelle.Illustrating[] = [];
  const transport = inProcessTools((api) => api.on('illustrating', (chat, ask) => {
    heard.push(ask);
    try { chat.data.set('seen', true); } catch (error) { wrote = (error as Error).message; }
  }));
  const host = connect(transport.open);
  try {
    const context = f.context();
    const ask = { message: { index: 1, id: 'm1', version: 'v1' }, paragraphs: ['One.'], count: 1 };
    await host.run(f.chat, f.tool(), context.scope, { kind: 'illustrating', ask }, context.host);
    expect(heard).toEqual([ask]);
    expect(wrote).toBe('Nothing is saved in this event');
  } finally { host.close(); }
}));

it('hands a tool a bot script\'s model call with the model it asks for, takes the list it answers, refuses one that is no message list and saves nothing in it', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  let wrote = '';
  let bad = false;
  const transport = inProcessTools((api) => api.on('calling', (chat, messages, role) => {
    try { chat.data.set('seen', true); } catch (error) { wrote = (error as Error).message; }
    return bad ? [{ role: 'tool', content: 3 }] as never : [...messages, { role: 'system', content: role }];
  }));
  const host = connect(transport.open);
  try {
    const context = f.context();
    const run = () => host.run(f.chat, f.tool(), context.scope, { kind: 'calling', role: 'aux', messages: [{ role: 'user', content: 'sum' }] }, context.host);
    expect((await run()).value).toEqual([{ role: 'user', content: 'sum' }, { role: 'system', content: 'aux' }]);
    expect(wrote).toBe('Nothing is saved in this event');
    bad = true;
    await expect(run()).rejects.toThrow('Invalid tool outcome');
  } finally { host.close(); }
}));

it('asks once before a tool reaches the network, sends nothing when refused, and relays a consented fetch with its request and signal', () => withTools(async (session, connect) => {
  const f = await fixture(session, '//@uses network\n');
  const url = 'https://api.example.com/v1/chat';
  const log = stubRelay(() => new Response('{"error":"expired"}', { status: 401, headers: { [RELAY_HEADER]: 'upstream', 'content-type': 'application/json' } }));
  const relayed = globalThis.fetch;
  const signals: AbortSignal[] = [];
  let hold = false;
  vi.stubGlobal('fetch', (target: string, init: RequestInit) => {
    if (target !== '/api/relay') return relayed(target, init);
    signals.push(init.signal!);
    return hold ? new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))) : relayed(target, init);
  });
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api?.page?.chat).toBeTruthy());
    expect(transport.frames[0]!.api!.page!.colors).toEqual(colors);
    const chat = transport.frames[0]!.api!.page!.chat!;
    const init = { method: 'POST', headers: { authorization: 'Bearer secret' }, body: '{"q":1}' } as const;
    const refused = chat.fetch(url, init);
    await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toEqual([expect.objectContaining({ question: { kind: 'plugin', grants: ['network'], hosts: [] } })]));
    session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'no');
    expect(await refused).toEqual({ ok: false, reason: 'not-allowed' });
    expect(log).toEqual([]);
    expect(session.store.get('module', f.module)!.value.network).toBe(false);

    await setGrant(session.store, f.module, 'network', true);
    const answer = await chat.fetch(url, init);
    expect(log.map(({ sent }) => sent)).toEqual([{ url, method: 'POST', headers: { authorization: 'Bearer secret' }, body: '{"q":1}' }]);
    expect(answer).toMatchObject({ ok: true, status: 401 });
    if (!answer.ok) throw new Error('fixture');
    expect(new TextDecoder().decode(answer.body)).toBe('{"error":"expired"}');
    expect(answer.headers).toContainEqual(['content-type', 'application/json']);
    expect(answer.headers.map(([name]) => name)).not.toContain(RELAY_HEADER);
    await chat.fetch(url, { method: 'POST', body: new Uint8Array([0, 255, 137]) });
    expect(log.at(-1)!.sent).toEqual({ url, method: 'POST', headers: {}, body: 'AP+J', binary: true });

    hold = true;
    const abort = new AbortController();
    const held = chat.fetch(url, { signal: abort.signal });
    await vi.waitFor(() => expect(signals).toHaveLength(3));
    abort.abort();
    await expect(held).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(signals[2]!.aborted).toBe(true));
    expect(host.hosts().get(f.module)).toEqual(new Map([['api.example.com', 2]]));
  } finally { close(); host.close(); }
}));

it('asks one card for all of a plugin\'s uses once the tool starts in a chat, keeps it past a send, and saves its one answer to each', () => withTools(async (session) => {
  const f = await fixture(session, '//@uses network\n//@uses model\n');
  session.scriptInteractions.claims(f.chat);
  session.scriptInteractions.claims(f.chat);
  await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toEqual([expect.objectContaining({ question: { kind: 'plugin', grants: ['network', 'model'], hosts: [] } })]));
  await session.scriptPages.pageWrite(f.chat, f.module, noOutcome());
  expect(session.scriptInteractions.snapshot().questions).toHaveLength(1);
  session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
  await vi.waitFor(() => expect(session.store.get('module', f.module)!.value).toMatchObject({ network: true, botModels: true }));
  session.scriptInteractions.claims(f.chat);
  expect(session.scriptInteractions.snapshot().questions).toEqual([]);
}));

it('moves a plugin card to the chat on screen that joins it, since a card shows only in its own chat, and not to a background one', () => withTools(async (session) => {
  const f = await fixture(session, '//@uses model\n');
  const other = crypto.randomUUID();
  await server.hold(session.store, other);
  await startChat(session.store, other, { title: null, character: null, models: {} }, null);
  session.scriptInteractions.claims(f.chat);
  await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toMatchObject([{ chat: f.chat }]));
  session.scriptInteractions.claims(other);
  expect(session.scriptInteractions.snapshot().questions).toMatchObject([{ chat: other, question: { kind: 'plugin', grants: ['model'] } }]);
  session.scriptPages.screen(f.chat, { send: async () => null, rendered: () => null, place: () => null, composer: () => null });
  const sending = session.scriptPages.send(f.chat, '', { kind: 'module', id: f.module }, new AbortController().signal);
  expect(session.scriptInteractions.snapshot().questions).toMatchObject([{ chat: other }]);
  session.scriptInteractions.claims(f.chat);
  expect(session.scriptInteractions.snapshot().questions).toMatchObject([{ chat: f.chat }]);
  session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'no');
  await expect(sending).resolves.toEqual({ ok: false, reason: 'not-allowed' });
}));

it('tells that a consent answer could not be saved, and saves nothing for it', () => withTools(async (session) => {
  const f = await fixture(session, '//@uses model\n');
  session.scriptInteractions.claims(f.chat);
  await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toHaveLength(1));
  vi.spyOn(session.store, 'update').mockResolvedValueOnce({ ok: false, error: 'offline' });
  session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
  await vi.waitFor(() => expect(session.scriptInteractions.snapshot().notes).toContainEqual(expect.objectContaining({ kind: 'answer-unsaved', failure: { ok: false, error: 'offline' } })));
  expect(session.store.get('module', f.module)!.value.botModels).toBeUndefined();
}));

it('keeps a plugin card past the asker that stopped waiting, and sends nothing for it once answered', () => withTools(async (session) => {
  const f = await fixture(session, '//@uses model\n');
  const sent: string[] = [];
  session.scriptPages.screen(f.chat, { send: async (text) => { sent.push(text); return null; }, rendered: () => null, place: () => null, composer: () => null });
  const stop = new AbortController();
  const sending = session.scriptPages.send(f.chat, '', { kind: 'module', id: f.module }, stop.signal);
  await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toHaveLength(1));
  stop.abort();
  await expect(sending).resolves.toEqual({ ok: false, reason: 'not-allowed' });
  expect(session.scriptInteractions.snapshot().questions).toHaveLength(1);
  session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
  await vi.waitFor(() => expect(session.store.get('module', f.module)!.value.botModels).toBe(true));
  expect(sent).toEqual([]);
}));

it('lets no use borrow the answer of a card that never named it, as one asked before a re-import added the use', () => withTools(async (session) => {
  const f = await fixture(session, '//@uses memory\n');
  session.scriptInteractions.claims(f.chat);
  await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toMatchObject([{ question: { kind: 'plugin', grants: ['memory'] } }]));
  await session.store.update('tool', toolId(f.module), (tool) => ({ ...tool, manifest: { ...tool.manifest, uses: [...tool.manifest.uses, 'model'] } }));
  session.scriptPages.screen(f.chat, { send: async () => null, rendered: () => null, place: () => null, composer: () => null });
  const sending = session.scriptPages.send(f.chat, '', { kind: 'module', id: f.module }, new AbortController().signal);
  session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
  await expect(sending).resolves.toEqual({ ok: false, reason: 'not-allowed' });
  expect(session.store.get('module', f.module)!.value).toMatchObject({ takesMemory: true });
  expect(session.store.get('module', f.module)!.value.botModels).toBeUndefined();
}));

it('keeps a switch answered while its plugin card waited', () => withTools(async (session) => {
  const f = await fixture(session, '//@uses network\n//@uses model\n');
  session.scriptInteractions.claims(f.chat);
  await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toHaveLength(1));
  await setModels(session.store, { kind: 'module', id: f.module }, false);
  session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
  await vi.waitFor(() => expect(session.store.get('module', f.module)!.value).toMatchObject({ network: true, botModels: false }));
}));

// A pairer with a source queue shared across chats, as in 원문 번역문 병기.
async function pairing(session: Session, connect: (open: OpenFrame) => ToolHost) {
  await answerable(session);
  const added = await importTool(session.store, session.files, risuPlugin('pair', 'addRisuReplacer("translate")'));
  if (!added.ok) throw new Error(added.error);
  const module = added.data.id;
  await setModuleAlways(session.store, module, true);
  const opened = { title: null, character: null, models: {} };
  const makeChat = async () => {
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, opened, null);
    return chat;
  };
  const chat = await makeChat();
  const events: string[] = [];
  const transport = inProcessRisu((scope) => {
    const { addRisuReplacer } = scope.Risuai as { addRisuReplacer: (name: string, handler: (value: never, mode: string) => unknown) => void };
    const pending: string[] = [];
    addRisuReplacer('beforeRequest', (messages: Hazelle.ModelMessage[], mode) => {
      const message = messages.at(-1)!;
      events.push(mode + ' ' + message.content);
      pending.push(message.content.replace(/^# Source\n/u, ''));
      message.content += '!';
      return messages;
    });
    addRisuReplacer('afterRequest', (text: string, mode) => {
      events.push(mode + ' ' + text);
      return [pending.shift(), text].join(' / ');
    });
  });
  const host = connect(transport.open);
  await host.warm(chat);
  const ask = (text: string, where = chat, signal = new AbortController().signal) => {
    const input = translationInput(session, where, opened, [], { kind: 'input', text });
    const target = { id: crypto.randomUUID(), chat: where, result: crypto.randomUUID(), for: { kind: 'input', typed: text, language: input.language } } as const;
    return translate(session, input, target, signal, () => {});
  };
  const grant = (yes: boolean) => setGrant(session.store, module, 'translation', yes);
  return { host, events, ask, grant, makeChat, chat, transport, module };
}

it('pairs a chat translation only with consent, sends edits without the added source heading and leaves standalone translations alone', () => withTools(async (session, connect) => {
  const { host, events, ask, grant } = await pairing(session, connect);
  try {
    const log = stubRelay(inTurn([saying('첫째'), saying('둘째'), saying('셋째'), saying('넷째')]));
    await grant(false);
    expect(await ask('one')).toMatchObject({ ok: true, translation: { text: '첫째' } });
    await grant(true);
    expect(await ask('two')).toMatchObject({ ok: true, translation: { text: 'two / 둘째' } });
    expect(await ask('# Source\nthree')).toMatchObject({ ok: true, translation: { text: 'three / 셋째' } });
    expect(await translateOnTool(session, 'four', 'Korean', new AbortController().signal, () => {})).toMatchObject({ ok: true, translation: { text: '넷째' } });
    expect(events).toEqual(['translate # Source\ntwo', 'translate 둘째', 'translate # Source\nthree', 'translate 셋째']);
    expect(log.map(({ sent }) => JSON.parse(sent.body!).messages.at(-1).content)).toEqual(['one', 'two!', '# Source\nthree!', 'four']);
  } finally { host.close(); }
}));

it('keeps a shared pairer in order across chats and lets a queued request leave immediately on cancellation', () => withTools(async (session, connect) => {
  const { host, events, ask, grant, makeChat, chat } = await pairing(session, connect);
  try {
    const second = await makeChat();
    await grant(true);
    const held = speaking();
    const log = stubRelay(inTurn([held.response, saying('둘째')]));
    const run = vi.spyOn(session.scriptTurns.translations, 'run');
    const first = ask('one');
    await vi.waitFor(() => expect(log).toHaveLength(1));
    const controller = new AbortController();
    const cancelled = ask('gone', chat, controller.signal);
    const last = ask('two', second);
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(3));
    controller.abort();
    expect(await cancelled).toMatchObject({ ok: false, failure: { kind: 'stopped' } });
    expect(events).toEqual(['translate # Source\none']);
    held.say('첫째');
    held.end();
    expect(await first).toMatchObject({ ok: true, translation: { text: 'one / 첫째' } });
    expect(await last).toMatchObject({ ok: true, translation: { text: 'two / 둘째' } });
    expect(events).toEqual(['translate # Source\none', 'translate 첫째', 'translate # Source\ntwo', 'translate 둘째']);
  } finally { host.close(); }
}));

it('never recycles a lost source or lets a pairer hide the provider losing protected tokens', () => withTools(async (session, connect) => {
  const { host, events, ask, grant } = await pairing(session, connect);
  try {
    await grant(true);
    const held = speaking();
    const log = stubRelay(inTurn([saying('누락'), saying('⟦1⟧ 안녕'), held.response, saying('다음')]));
    expect(await ask('<img src="a.png"> Hello')).toEqual({ ok: false, failure: { kind: 'protected-lost', count: 1 } });
    expect(await ask('<img src="b.png"> Hi')).toMatchObject({ ok: true, translation: { text: '<img src="b.png"> Hi / <img src="b.png"> 안녕' } });
    const prior = ask('prior');
    await vi.waitFor(() => expect(log).toHaveLength(3));
    await grant(false);
    await grant(true);
    held.say('이전');
    held.end();
    expect(await prior).toMatchObject({ ok: true, translation: { text: '이전' } });
    expect(await ask('next')).toMatchObject({ ok: true, translation: { text: 'next / 다음' } });
    expect(events).not.toContain('translate 이전');
    expect(events).not.toContain('translate 누락');
  } finally { host.close(); }
}));

it('defers a failed pairer’s restart while the plugin is visible and recovers once the user closes it', () => withTools(async (session, connect) => {
  const { host, events, ask, grant, module, chat, transport } = await pairing(session, connect);
  try {
    await grant(true);
    stubRelay(inTurn([saying(''), saying('기본'), saying('복구')]));
    expect(await ask('lost')).toMatchObject({ ok: false, failure: { kind: 'failed' } });
    transport.frames[0]!.api!.frame!.show();
    await vi.waitFor(() => expect(host.frames().get(module)?.asking).toBe(true));
    const slot = { chat, place: vi.fn(), close: vi.fn(), look: () => LOOK };
    const detach = host.attach(module, slot);
    await vi.waitFor(() => expect(slot.place).toHaveBeenCalledOnce());
    expect(await ask('ordinary')).toMatchObject({ ok: true, translation: { text: '기본' } });
    expect(slot.close).not.toHaveBeenCalled();
    expect(transport.frames).toHaveLength(1);
    detach();
    expect(await ask('back')).toMatchObject({ ok: true, translation: { text: 'back / 복구' } });
    expect(events).toEqual(['translate # Source\nlost', 'translate # Source\nback', 'translate 복구']);
    expect(transport.frames).toHaveLength(2);
  } finally { host.close(); }
}));

async function networkFrame(session: Session, connect: (open: OpenFrame) => ToolHost) {
  await answerable(session);
  const added = await importTool(session.store, session.files, risuPlugin('test', 'nativeFetch;'));
  if (!added.ok) throw new Error(added.error);
  const module = added.data.id;
  await setModuleAlways(session.store, module, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  let nativeFetch!: typeof fetch;
  const transport = inProcessRisu((scope) => { nativeFetch = (scope.Risuai as { nativeFetch: typeof fetch }).nativeFetch; });
  const host = connect(transport.open);
  await setGrant(session.store, module, 'network', true);
  await host.warm(chat);
  return { host, transport, module, chat, nativeFetch };
}

const redirect = (location: string) => Response.json({ error: 'upstream-redirect', location }, { status: 502, headers: { [RELAY_HEADER]: 'error' } });

it('keeps binary local plugin storage intact through the frame port and a fresh account read', () => withTools(async (session, connect) => {
  const { host, module, transport } = await networkFrame(session, connect);
  const frame = transport.frames[0]!.api!.frame!;
  try {
    const buffer = new Uint8Array([0, 255, 7]).buffer;
    const calls = [frame.storage.set('local:model', buffer), frame.storage.set('local:bytes', new Uint8Array(buffer, 1)), frame.storage.set('local:blob', new Blob([buffer], { type: 'image/png' }))];
    new Uint8Array(buffer).fill(99);
    await Promise.all(calls);
    expect(await toolData(session, module, 'local:model')).toEqual({ ok: true, data: new Uint8Array([0, 255, 7]).buffer });
    expect(await toolData(session, module, 'local:bytes')).toEqual({ ok: true, data: new Uint8Array([255, 7]) });
    const blob = (await frame.storage.get<Blob>('local:blob'))!;
    expect(blob.type).toBe('image/png');
    expect([...await blob.bytes()]).toEqual([0, 255, 7]);
    await expect(frame.storage.set('local:huge', new Blob([new ArrayBuffer(LIMITS.binaryValueBytes.value + 1)]))).rejects.toThrow('too-large');
    expect(host.issues().get(module)).toEqual([{ resource: 'storage', host: '', reason: 'storage' }]);
  } finally { host.close(); }
}));

it('reports only unique Risu resource types and hosts to inspection, without a URL, query, credentials or arbitrary directive', () => withTools(async (session, connect) => {
  const { host, chat, module, transport } = await networkFrame(session, connect);
  const frame = transport.frames[0]!.api!.frame!;
  try {
    frame.blocked('script-src-elem', 'https://js.test');
    frame.blocked('script-src-elem', 'https://js.test');
    frame.blocked('img-src', 'https://user:private@img.test/path?key=private');
    frame.blocked('private', 'https://img.test');
    frame.blocked('script-src-attr', 'inline');
    await vi.waitFor(() => expect(host.issues().get(module)).toEqual([
      { resource: 'script', host: 'js.test', reason: 'unsupported' },
      { resource: 'script', host: '', reason: 'inline' },
    ]));
    const entries = session.scriptJournal.log(chat).entries.filter(({ issue }) => issue);
    expect(entries.map(({ issue }) => issue)).toEqual(host.issues().get(module));
    expect(JSON.stringify(entries)).not.toContain('private');
  } finally { host.close(); }
}));

it('relays each anonymous Risu download hop separately, dropping headers and keeping signed addresses off the port', () => withTools(async (session, connect) => {
  const { host, module, nativeFetch, transport } = await networkFrame(session, connect);
  const log = stubRelay(({ url }) => url.endsWith('/file') ? redirect('/v2') : url.endsWith('/v2') ? redirect('https://cdn.example.org/download?signature=private') : new Response('OK', { headers: { [RELAY_HEADER]: 'upstream' } }));
  try {
    expect(await (await nativeFetch('https://example.org/file', { headers: { accept: 'application/octet-stream' } })).text()).toBe('OK');
    expect(log.map(({ sent }) => sent)).toEqual([
      { method: 'GET', url: 'https://example.org/file', headers: { accept: 'application/octet-stream' }, body: null },
      { method: 'GET', url: 'https://example.org/v2', headers: {}, body: null, publicOnly: true },
      { method: 'GET', url: 'https://cdn.example.org/download?signature=private', headers: {}, body: null, publicOnly: true },
    ]);
    expect(host.hosts().get(module)).toEqual(new Map([['example.org', 2], ['cdn.example.org', 1]]));
    expect(JSON.stringify(transport.frames[0]!.host.sent)).not.toContain('signature');
  } finally { host.close(); }
}));

it('does not send private addresses through a hosted relay and reports the grantable device port only', () => withTools(async (session, connect) => {
  const { host, module, nativeFetch } = await networkFrame(session, connect);
  const log = stubRelay(() => null);
  try {
    await expect(nativeFetch('https://192.168.0.1/private?secret=private')).rejects.toThrow('not-public');
    await expect(nativeFetch('http://127.0.0.1:8000/private?token=private')).rejects.toThrow('local-not-allowed');
    await expect(nativeFetch('http://example.org/q')).rejects.toThrow('not-https');
    expect(log).toHaveLength(0);
    expect(host.hosts().get(module)).toBeUndefined();
    expect(host.issues().get(module)).toEqual([
      { resource: 'request', method: 'GET', host: '192.168.0.1', reason: 'private' },
      { resource: 'request', method: 'GET', host: '127.0.0.1:8000', reason: 'local' },
      { resource: 'request', method: 'GET', host: 'example.org', reason: 'https' },
    ]);
  } finally { host.close(); }
}));

it('leaves a native plugin redirect refused and never exposes the relay location, even on an explicit follow', () => withTools(async (session, connect) => {
  const f = await fixture(session, '//@uses network\n');
  await setGrant(session.store, f.module, 'network', true);
  const log = stubRelay(() => redirect('https://cdn.example.org/download?key=secret'));
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api?.page?.chat).toBeTruthy());
    const chat = transport.frames[0]!.api!.page!.chat!;
    expect(await chat.fetch('https://example.org/', { follow: true })).toEqual({ ok: false, reason: 'refused', code: 'upstream-redirect' });
    expect(log).toHaveLength(1);
  } finally { close(); host.close(); }
}));

it('checks consent on every hop and stops before the next address if consent changes', () => withTools(async (session, connect) => {
  const { host, nativeFetch } = await networkFrame(session, connect);
  const log = stubRelay(() => redirect('https://cdn.example.org/final'));
  const grant = vi.spyOn(session.scriptInteractions, 'granted').mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  try {
    await expect(nativeFetch('https://example.org/file')).rejects.toThrow('not-allowed');
    expect(log).toHaveLength(1);
    expect(grant).toHaveBeenCalledTimes(2);
  } finally { grant.mockRestore(); host.close(); }
}));

it('closes a guest Risu request to uninspectable redirects, credentials and private addresses', () => withTools(async (session, connect) => {
  const { host, nativeFetch } = await networkFrame(session, connect);
  const guest = directTransport(null, 'needs-account');
  const before = globalThis.fetch;
  const browser = vi.fn(async () => new Response('public'));
  vi.stubGlobal('fetch', browser);
  holdTransport(guest);
  try {
    expect(await (await nativeFetch('https://example.org/file')).text()).toBe('public');
    expect(browser).toHaveBeenCalledWith('https://example.org/file', expect.objectContaining({ redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' }));
    for (const url of ['https://127.0.0.1:8000/', 'https://192.168.0.1/', 'http://example.org/', 'https://user:secret@example.org/']) {
      await expect(nativeFetch(url)).rejects.toThrow(TypeError);
    }
    expect(browser).toHaveBeenCalledTimes(1);
  } finally { vi.stubGlobal('fetch', before); holdTransport(session.transport); guest.close(); host.close(); }
}));

it('stops a Risu download before credentials, private addresses, POST replay, loops or a sixth redirect', () => withTools(async (session, connect) => {
  const { host, nativeFetch, transport } = await networkFrame(session, connect);
  const url = 'https://example.org/file';
  try {
    for (const target of ['http://other.test', 'https://user:key@other.test', 'https://10.0.0.1', 'https://localhost:11434', 'https://[::1]', 'https://[', '#loop']) {
      const log = stubRelay(() => redirect(target));
      await expect(nativeFetch(url)).rejects.toThrow('upstream-redirect');
      expect(log).toHaveLength(1);
    }
    const manual: RequestInit[] = [{ method: 'POST', body: 'hi' }, { headers: { Authorization: 'Bearer secret' } }, { headers: { 'x-api-key': 'test' } }, { redirect: 'error' }, { redirect: 'manual' }];
    for (const init of manual) {
      const log = stubRelay(() => redirect('https://other.test/?signature=private'));
      await expect(nativeFetch(url, init)).rejects.toThrow('upstream-redirect');
      expect(log).toHaveLength(1);
    }
    expect(JSON.stringify(transport.frames[0]!.host.sent)).not.toContain('signature');
    let hop = 0;
    const log = stubRelay(() => redirect('/' + ++hop));
    await expect(nativeFetch(url)).rejects.toThrow('upstream-redirect');
    expect(log).toHaveLength(6);
  } finally { host.close(); }
}));

it('opens a Risu frame with the sandbox network variant only under its module consent, and restarts it when given or withdrawn', () => withTools(async (session, connect) => {
  const { host, module, chat, transport } = await networkFrame(session, connect);
  try {
    expect(transport.frames.map((frame) => frame.opening)).toEqual([{ role: 'frame', network: true }]);
    const unloaded = vi.fn();
    transport.frames[0]!.stop = unloaded;
    await setGrant(session.store, module, 'network', false);
    expect(transport.frames[0]!.host.closed).toBe(true);
    expect(unloaded).not.toHaveBeenCalled();
    await host.warm(chat);
    expect(transport.frames[1]!.opening).toEqual({ role: 'frame', network: false });
    await setGrant(session.store, module, 'network', true);
    await vi.waitFor(() => expect(transport.frames.map((frame) => frame.opening)).toEqual([{ role: 'frame', network: true }, { role: 'frame', network: false }, { role: 'frame', network: true }]), { timeout: UNLOAD_MS * 2 });
    await vi.waitFor(() => expect(transport.frames[1]!.host.closed).toBe(true), { timeout: UNLOAD_MS * 2 });
  } finally { host.close(); }
}));

it('times out a prompt without applying its late outcome, while model waits still answer pings', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  let finish!: (value: Hazelle.ModelAnswer) => void;
  const transport = inProcessTools((api) => api.on('prompt', async (chat) => {
    await chat.model('aux', []);
    chat.state.set('late', true);
    return 'late';
  }));
  const host = connect(transport.open);
  const context = f.context();
  const model = vi.fn<ToolReach['model']>(() => new Promise((resolve) => { finish = (value) => resolve(value.ok ? { success: true, result: value.text, receipt: replied } : { success: false, result: '', reason: value.reason }); }));
  try {
    await host.warm(f.chat);
    vi.useFakeTimers();
    const abort = new AbortController();
    const running = host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, { ...context.host, model }, abort.signal);
    const refused = expect(running).rejects.toBeInstanceOf(ToolLate);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(transport.frames[0]!.host.closed).toBe(false);
    abort.abort(new ToolLate());
    await refused;
    finish({ ok: true, text: 'done', calls: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(session.store.children('entry', f.chat).filter(({ value }) => value.type === 'vars')).toEqual([]);
  } finally { vi.useRealTimers(); host.close(); }
}));

it('resets stalls after loading, then disables three consecutive stalled loads and tells once', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools((api) => api.on('prompt', () => 'ready'));
  let silent = true;
  const host = connect((page) => {
    const connection = transport.open(page);
    transport.frames.at(-1)!.sandbox.silent = silent;
    return connection;
  });
  vi.spyOn(session.files, 'read').mockResolvedValue({ ok: true, data: source().bytes });
  const stall = async () => {
    const context = f.context();
    const running = host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, context.host);
    const refused = expect(running).rejects.toBeInstanceOf(ToolStuck);
    await vi.advanceTimersByTimeAsync(8001);
    await refused;
    expect(transport.frames.at(-1)!.host.closed).toBe(true);
  };
  try {
    vi.useFakeTimers();
    await stall();
    await stall();
    silent = false;
    await host.warm(f.chat);
    transport.frames.at(-1)!.sandbox.silent = true;
    await vi.advanceTimersByTimeAsync(10_001);
    expect(transport.frames.at(-1)!.host.closed).toBe(true);
    silent = true;
    await stall();
    await stall();
    await host.warm(f.chat);
    await host.warm(f.chat);
    expect(session.scriptInteractions.snapshot().notes.filter((note) => note.kind === 'stuck' && note.disabled)).toHaveLength(1);
    expect(transport.frames).toHaveLength(5);
    expect(host.hears(f.module, 'showing')).toBe(false);
    const context = f.context();
    await expect(host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, context.host)).rejects.toMatchObject({ disabled: true });
  } finally { vi.useRealTimers(); host.close(); }
}));

it('waits for slow code and page chat reads before starting the load watchdog, and passes a missing persona as null', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  let read!: () => void;
  vi.spyOn(session.files, 'read').mockImplementation(() => new Promise((resolve) => { read = () => resolve({ ok: true, data: source().bytes }); }));
  const retain = session.store.retainChat.bind(session.store);
  let loaded!: () => void;
  vi.spyOn(session.store, 'retainChat').mockImplementation((chat) => {
    const lease = retain(chat);
    return { ...lease, ready: lease.ready.then(() => new Promise<null>((resolve) => { loaded = () => resolve(null); })) };
  });
  for (const { id } of session.store.list('persona')) await session.store.update('persona', id, (value) => ({ ...value, deleted: Date.now() }));
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  try {
    vi.useFakeTimers();
    host.page(f.module, page(f.chat));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(transport.frames[0]!.host.closed).toBe(false);
    read();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(transport.frames[0]!.host.sent).not.toContainEqual(expect.objectContaining({ kind: 'load' }));
    loaded();
    await vi.advanceTimersByTimeAsync(0);
    expect(transport.frames[0]!.api!.page!.chat!.persona).toBeNull();
    expect(session.scriptInteractions.snapshot().notes).toEqual([]);
  } finally { vi.useRealTimers(); host.close(); }
}));

describe('tool storage transport', () => {
  it('merges writes by key, fans out changes from both frames and other devices, and sends new settings', () => withTools(async (session, connect) => {
    const f = await fixture(session);
    const changes: string[][] = [];
    const settings: Hazelle.Settings[] = [];
    const transport = inProcessTools((api) => {
      api.storage.onChange((keys) => changes.push(keys));
      if (api.context === 'background') api.on('settings', (values) => { settings.push(values); });
    });
    const host = connect(transport.open);
    const close = host.page(f.module, page());
    try {
      await host.warm(f.chat);
      await vi.waitFor(() => expect(transport.frames.every((frame) => frame.api !== null)).toBe(true));
      const [a, b] = transport.frames.map((frame) => frame.api!);
      const writes = vi.spyOn(session.store, 'batch');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const first = a!.storage.set('note', 'first');
      const last = b!.storage.set('note', 'last');
      await vi.advanceTimersByTimeAsync(1001);
      vi.useRealTimers();
      await Promise.all([first, last]);
      expect(await toolData(session, f.module, 'note')).toEqual({ ok: true, data: 'last' });
      expect(writes.mock.calls.filter(([batch]) => batch.some((write) => 'kind' in write && write.kind === 'tooldata'))).toHaveLength(1);
      await vi.waitFor(() => expect(changes).toHaveLength(2));
      expect(changes).toEqual([['note'], ['note']]);
      const object = await toolDataId(f.module, 'note');
      await session.store.update('tooldata', object, () => ({ key: 'note', value: 'another device' }));
      await vi.waitFor(() => expect(changes).toHaveLength(4));
      expect(await a!.storage.get('note')).toBe('another device');
      await setToolSettings(session, f.module, { title: 'B' });
      await vi.waitFor(() => expect(settings).toEqual([{ title: 'B' }]));
    } finally { vi.useRealTimers(); close(); host.close(); }
  }));

  it('permits at most its writes a minute per tool', () => withTools(async (session, connect) => {
    const f = await fixture(session);
    const transport = inProcessTools(() => {});
    const host = connect(transport.open);
    try {
      await host.warm(f.chat);
      const api = transport.frames[0]!.api!;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const writes = Array.from({ length: LIMITS.writesAMinute.value + 1 }, (_, index) => api.storage.set(String(index), index));
      const settled = Promise.allSettled(writes);
      await vi.advanceTimersByTimeAsync(1001);
      vi.useRealTimers();
      const results = await settled;
      expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(LIMITS.writesAMinute.value);
      expect(results.filter(({ status }) => status === 'rejected')).toHaveLength(1);
      expect(session.store.children('tooldata', f.module)).toHaveLength(LIMITS.writesAMinute.value);
    } finally { vi.useRealTimers(); host.close(); }
  }));
});

it('restarts changed code, closes on deletion, idles without a page, and retains the file cache', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const read = vi.spyOn(session.files, 'read');
  try {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await host.warm(f.chat);
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 1);
    expect(transport.frames[0]!.host.closed).toBe(true);
    vi.useRealTimers();
    await host.warm(f.chat);
    expect(read).toHaveBeenCalledTimes(1);
    await importTool(session.store, session.files, source('2'));
    await vi.waitFor(() => expect(transport.frames[1]!.host.closed).toBe(true));
    await host.warm(f.chat);
    expect(read).toHaveBeenCalledTimes(2);
    await setModuleDeleted(session.store, f.module, Date.now());
    await vi.waitFor(() => expect(transport.frames[2]!.host.closed).toBe(true));
    expect(host.menus(f.chat)).toEqual([]);
  } finally { vi.useRealTimers(); host.close(); }
}));

it('ignores malformed outcomes and all messages from a frame after it has closed', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  let release!: () => void;
  const transport = inProcessTools((api) => api.on('prompt', () => new Promise<string>((resolve) => { release = () => resolve('late'); })));
  const host = connect(transport.open);
  try {
    const context = f.context();
    const running = host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, context.host);
    const refused = expect(running).rejects.toThrow('Invalid tool outcome');
    await vi.waitFor(() => expect(release).toBeDefined());
    const frame = transport.frames[0]!;
    const event = (frame.host.sent as Down[]).find((message) => message.kind === 'event')!;
    frame.emit({ kind: 'done', id: event.id, outcome: { writes: [['key', NaN]], edits: [], removed: [], added: [] } } as unknown as Up);
    await refused;
    const receive = frame.host.onmessage!;
    host.close();
    receive(new MessageEvent('message', { data: { kind: 'call', call: 90, method: 'storage.set', args: ['after-close', true] } }));
    await Promise.resolve();
    expect(await toolData(session, f.module, 'after-close')).toEqual({ ok: true, data: undefined });
  } finally { release?.(); host.close(); }
}));

it('notifies a running tool after pulling a data change written on another device', async () => {
  const account = await server.account();
  const added = await importTool(account.store, account.files, source());
  if (!added.ok) throw new Error(added.error);
  await setModuleAlways(account.store, added.data.id, true);
  const chat = crypto.randomUUID();
  await server.hold(account.store, chat);
  await startChat(account.store, chat, { title: null, character: null, models: {} }, null);
  const changes = vi.fn();
  const transport = inProcessTools((api) => { api.storage.onChange(changes); });
  const host = new ToolHost({ ...account, log: testLog() }, { journal: { report: () => {} }, turn: () => null, drawings: { landed: () => {} }, pages: { pageContext: () => null, readContext: () => { throw new Error('no chat is read here'); }, chatsOf: () => [], pageWrite: async () => {}, send: async () => ({ ok: true as const }), rendered: () => null, place: () => null, composer: () => null, onRedrawn: () => {}, editCard: async () => ({ ok: true as const }), editPortraits: async () => ({ ok: true as const, kept: [] }) } }, transport.open);
  try {
    await host.warm(chat);
    const peer = await account.open();
    await peer.pull();
    expect((await setToolData({ store: peer, files: account.files }, added.data.id, 'remote', { note: 'from another device' })).ok).toBe(true);
    expect(await account.store.pull()).toBeNull();
    await vi.waitFor(() => expect(changes).toHaveBeenCalledWith(['remote']));
    expect(await transport.frames[0]!.api!.storage.get('remote')).toEqual({ note: 'from another device' });
    const big = 'r'.repeat(LIMITS.rowBytes.value);
    expect((await setToolData({ store: peer, files: account.files }, added.data.id, 'remote', big)).ok).toBe(true);
    expect(await account.store.pull()).toBeNull();
    await vi.waitFor(() => expect(changes).toHaveBeenCalledTimes(2));
    expect(changes).toHaveBeenLastCalledWith(['remote']);
    expect(await transport.frames[0]!.api!.storage.get('remote')).toBe(big);
  } finally { host.close(); }
});

it('reads a page\'s chat state once while nothing changes, again once the chat does or the minute turns, and keeps no read that failed', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  const states = vi.spyOn(session.store.evaluation, 'state');
  // From the top of the next minute, so none turns under the reads before the one that is stepped to.
  let from = Math.ceil(Date.now() / 60_000) * 60_000;
  const started = performance.now();
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => Math.floor(from + performance.now() - started));
  try {
    await vi.waitFor(() => expect(transport.frames[0]!.api).not.toBeNull());
    const chat = transport.frames[0]!.api!.page!.chat!;
    const texts = async () => (await chat.messages()).map(({ text }) => text);
    expect(await texts()).toEqual(['hello']);
    expect(await chat.variables.entries()).toEqual([]);
    expect(await texts()).toEqual(['hello']);
    expect(states).toHaveBeenCalledTimes(1);
    await appendUserMessage(session.store, f.chat, { id: crypto.randomUUID(), text: 'again' });
    states.mockResolvedValueOnce({ kind: 'runaway' });
    await expect(chat.messages()).rejects.toThrow();
    expect(await texts()).toEqual(['hello', 'again']);
    expect(await texts()).toEqual(['hello', 'again']);
    expect(states).toHaveBeenCalledTimes(3);
    await setModels(session.store, { kind: 'module', id: f.module }, true);
    expect(await texts()).toEqual(['hello', 'again']);
    expect(states).toHaveBeenCalledTimes(4);
    from += 60_000;
    expect(await texts()).toEqual(['hello', 'again']);
    expect(states).toHaveBeenCalledTimes(5);
  } finally { clock.mockRestore(); close(); host.close(); }
}));

it('applies page chat writes through the page runtime, distinguishes null and deletion, and keeps the page alive while open', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const descriptor = page(f.chat);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const close = host.page(f.module, descriptor);
  try {
    await vi.waitFor(() => expect(transport.frames[0]!.api).not.toBeNull());
    const chat = transport.frames[0]!.api!.page!.chat!;
    chat.state.set('nullable', null);
    expect(await chat.state.get('nullable')).toBeNull();
    await vi.waitFor(() => expect(session.store.children('entry', f.chat).filter(({ value }) => value.type === 'vars')).toMatchObject([{ value: { stays: true, set: [['tool:jin/test:nullable', ' null']] } }]));
    chat.state.delete('nullable');
    expect(await chat.state.get('nullable')).toBeUndefined();
    await vi.waitFor(() => expect(session.store.children('entry', f.chat).filter(({ value }) => value.type === 'vars')).toHaveLength(2));
    expect(await chat.state.get('nullable')).toBeUndefined();
    await host.warm(f.chat);
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 1);
    expect(transport.frames[0]!.host.closed).toBe(false);
    vi.useRealTimers();
    expect(descriptor.close).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); close(); host.close(); }
}));

it('writes the chat\'s own lorebook by name and its variables unprefixed, sends through the open chat screen once models are allowed, and reads a message as it draws it', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  const screen = vi.fn<(text: string) => Promise<'busy' | 'failed' | null>>(async () => null);
  try {
    await vi.waitFor(() => expect(transport.frames[0]!.api).not.toBeNull());
    const chat = transport.frames[0]!.api!.page!.chat!;
    expect(await chat.send('go')).toEqual({ ok: false, reason: 'closed' });
    const [hello] = await chat.messages();
    expect(await chat.rendered(hello!)).toBeNull();
    const drawn = { html: '<p>hello</p>', css: '', text: 'hello', translation: null };
    const greeting = { html: '<p>welcome</p>', css: '', text: 'welcome', translation: null };
    const leave = session.scriptPages.screen(f.chat, { send: screen, rendered: (at) => (at === null ? greeting : at.id === hello!.id && at.version === hello!.version ? drawn : null), place: () => null, composer: () => null });
    expect(await chat.rendered(hello!)).toEqual(drawn);
    expect(await chat.rendered(null)).toEqual(greeting);
    await setModels(session.store, { kind: 'module', id: f.module }, true);
    chat.writeLore({ name: 'save', keys: ['hero'], text: '{}', always: false, on: true });
    chat.variables.set('sh_Player', 'Jin');
    expect(() => chat.variables.set('tool:other/x:k', '1')).toThrow();
    chat.state.set('turn', 1);
    expect(await chat.variables.entries()).toEqual([['sh_Player', 'Jin']]);
    expect(await chat.send('')).toEqual({ ok: true });
    expect(session.store.children('entry', f.chat).filter(({ value }) => value.type === 'vars')).toMatchObject([{ value: { set: expect.arrayContaining([['sh_Player', 'Jin']]) } }]);
    expect(await chat.variables.get('sh_Player')).toBe('Jin');
    expect(await chat.state.get('turn')).toBe(1);
    expect(await chat.variables.entries()).toEqual([['sh_Player', 'Jin']]);
    const rows = () => session.store.children('entry', f.chat).filter(({ value }) => value.type === 'vars').length;
    const before = rows();
    chat.variables.delete('sh_Player');
    await vi.waitFor(() => expect(rows()).toBe(before + 1));
    expect(session.store.children('entry', f.chat).findLast(({ value }) => value.type === 'vars')).toMatchObject({ value: { set: [['sh_Player', 'null']] } });
    expect([await chat.variables.get('sh_Player'), await chat.variables.entries()]).toEqual([undefined, []]);
    chat.variables.delete('sh_Player');
    chat.variables.delete('never');
    chat.variables.set('door', 'open');
    await vi.waitFor(() => expect(rows()).toBe(before + 2));
    expect(session.store.children('entry', f.chat).findLast(({ value }) => value.type === 'vars')).toMatchObject({ value: { set: [['door', 'open']] } });
    expect(await chat.variables.entries()).toEqual([['door', 'open']]);
    chat.remove(0);
    await vi.waitFor(() => expect(session.store.children('entry', f.chat).filter(({ value }) => value.type === 'delete')).toMatchObject([{ value: { message: hello!.id } }]));
    expect(screen).toHaveBeenCalledWith('');
    expect(session.store.children('lore', f.chat).map(({ value }) => value)).toMatchObject([{ name: 'save', keys: ['hero'], content: '{}', constant: false, enabled: true }]);
    screen.mockResolvedValueOnce('busy');
    expect(await chat.send('go')).toEqual({ ok: false, reason: 'busy' });
    leave();
  } finally { close(); host.close(); }
}));

it('allows a standalone page storage but refuses chat calls with no chat capability', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page());
  try {
    await vi.waitFor(() => expect(transport.frames[0]!.api).not.toBeNull());
    const frame = transport.frames[0]!;
    expect(frame.api!.page!.chat).toBeNull();
    frame.emit({ kind: 'call', call: 77, method: 'model', args: ['aux', []] });
    await vi.waitFor(() => expect(frame.host.sent).toContainEqual({ kind: 'answer', call: 77, ok: false, value: 'no-chat' }));
    expect(session.scriptInteractions.snapshot().questions).toEqual([]);
  } finally { close(); host.close(); }
}));

it('shares the write budget with forged page outcomes and bounds tool notices across ids', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const apply = vi.spyOn(session.scriptPages, 'pageWrite').mockResolvedValue();
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]!.api).not.toBeNull());
    const frame = transport.frames[0]!;
    await expect(frame.api!.storage.set('x'.repeat(257), null)).rejects.toThrow('key-too-long');
    for (let i = 0; i < 1000; i++) frame.emit({ kind: 'done', id: 0, outcome: { writes: [], edits: [], removed: [], added: [{ role: 'char', text: 'flood' }], data: [], badges: [], lore: [], variables: [] } });
    await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(LIMITS.writesAMinute.value));
    expect(frame.host.sent).toContainEqual(expect.objectContaining({ kind: 'answer', call: 0, ok: false, value: 'too-many-writes' }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const write = expect(frame.api!.storage.set('over-budget', true)).rejects.toThrow('too-many-writes');
    await vi.advanceTimersByTimeAsync(1001);
    await write;
    vi.useRealTimers();
    for (let i = 0; i < 10; i++) frame.emit({ kind: 'failed', id: 0, message: 'same failure' });
    for (let i = 0; i < 10; i++) frame.emit({ kind: 'call', call: 100 + i, method: 'say', args: ['normal', `notice ${i}`] });
    await vi.waitFor(() => expect(session.scriptInteractions.snapshot().notes).toHaveLength(3));
    expect(session.scriptInteractions.snapshot().notes.filter((note) => note.kind === 'failed')).toHaveLength(1);
  } finally { vi.useRealTimers(); close(); host.close(); }
}));

it('runs a new chat\'s frame tool from its draft before the first save, and lets go of a draft once it is left', () => withTools(async (session, connect) => {
  await answerable(session);
  const added = await importTool(session.store, session.files, risuPlugin());
  if (!added.ok) throw new Error(added.error);
  await setModuleAlways(session.store, added.data.id, true);
  const module = added.data.id;
  const chat = crypto.randomUUID();
  const draft = { title: null, character: null, models: {} };
  const pressed = vi.fn();
  const transport = inProcessRisu((scope) => {
    const risu = scope.Risuai as Record<string, (...args: unknown[]) => Promise<unknown>>;
    void risu.registerButton!({ name: 'Cast', id: 'cast' }, async () => pressed(await risu.getCurrentChatIndex!()));
  });
  const host = connect(transport.open);
  try {
    expect(host.menusOf(draft).map((menu) => menu.module)).toEqual([module]);
    const leave = host.draft(chat, draft);
    await vi.waitFor(() => expect(host.items(module)).toEqual([{ id: 'cast', label: 'Cast' }]));
    await setToolData(session, module, 'touch', 1);
    expect(host.frames().get(module)?.chat).toBe(chat);
    await server.hold(session.store, chat);
    await startChat(session.store, chat, draft, null);
    await session.scriptCommands.menu(chat, module, 'cast');
    await vi.waitFor(() => expect(pressed).toHaveBeenCalledWith(expect.any(Number)));
    expect(pressed).not.toHaveBeenCalledWith(-1);
    leave();
    await Promise.resolve();
    expect(host.frames().get(module)?.chat).toBe(chat);
    host.draft(crypto.randomUUID(), draft)();
    await vi.waitFor(() => expect(host.frames().get(module)?.chat).toBeNull());
  } finally { host.close(); }
}));

it('runs a frame tool as one frame: its registered items, a press from the chat, a remounted slot, its page and the chat it reads', () => withTools(async (session, connect) => {
  await answerable(session);
  const added = await importTool(session.store, session.files, risuPlugin());
  if (!added.ok) throw new Error(added.error);
  await setModuleAlways(session.store, added.data.id, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  const module = added.data.id;
  const pressed = vi.fn();
  const opens = vi.fn();
  const transport = inProcessRisu((scope) => {
    const risu = scope.Risuai as Record<string, (...args: unknown[]) => Promise<unknown>>;
    void risu.registerButton!({ name: 'Cast', id: 'cast' }, async () => { pressed(await risu.getCurrentChatIndex!()); await risu.showContainer!('fullscreen'); });
    void risu.registerSetting!('Open', () => { opens(); return risu.showContainer!('fullscreen'); });
  });
  const host = connect(transport.open);
  try {
    await host.warm(chat);
    const { items } = host;
    await vi.waitFor(() => expect(items(module)).toEqual([{ id: 'cast', label: 'Cast' }]));
    expect(transport.frames.map((frame) => frame.api?.context)).toEqual(['frame']);
    await session.scriptCommands.menu(chat, module, 'cast');
    await vi.waitFor(() => expect(host.frames().get(module)).toEqual({ menu: [{ id: 'cast', label: 'Cast' }], actions: [], chat, asking: true }));
    expect(pressed.mock.calls[0]![0]).toEqual(expect.any(Number));
    expect(pressed.mock.calls[0]![0]).not.toBe(-1);
    const shownIn = { chat, place: vi.fn(), close: vi.fn(), look: () => LOOK };
    const detach = host.attach(module, shownIn);
    await vi.waitFor(() => expect(shownIn.place).toHaveBeenCalledTimes(1));
    expect(host.frames().get(module)?.asking).toBe(false);
    detach();
    const remounted = { chat, place: vi.fn(), close: vi.fn(), look: () => LOOK };
    const detachRemounted = host.attach(module, remounted);
    await vi.waitFor(() => expect(remounted.place).toHaveBeenCalledTimes(1));
    expect(opens).not.toHaveBeenCalled();
    detachRemounted();
    await vi.waitFor(() => expect(host.frames().get(module)?.asking).toBe(false));
    const opened = { chat: null, place: vi.fn(), close: vi.fn(), look: () => LOOK };
    host.attach(module, opened);
    await vi.waitFor(() => expect(opened.place).toHaveBeenCalledTimes(1));
    expect(opens).toHaveBeenCalledTimes(1);
    expect(transport.frames).toHaveLength(1);
  } finally { host.close(); }
}));

it('lists every name a Risu plugin missed in 점검, and files a notice only for one Risu has and Hazelle not yet', () => withTools(async (session, connect) => {
  await answerable(session);
  const added = await importTool(session.store, session.files, risuPlugin());
  if (!added.ok) throw new Error(added.error);
  await setModuleAlways(session.store, added.data.id, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  const noticed = vi.spyOn(session.scriptInteractions, 'report');
  const transport = inProcessRisu((scope) => {
    const risu = scope.Risuai as Record<string, (() => Promise<unknown>) | undefined>;
    void risu.saveSecretHeader!().catch(() => {});
    void risu.addProvider;
    void risu.getCurrentCharacter!().catch(() => {});
  });
  const host = connect(transport.open);
  try {
    await host.warm(chat);
    await vi.waitFor(() => expect(noticed.mock.calls.map(([, result]) => (result as { missing: string[] }).missing)).toEqual([['saveSecretHeader'], [], []]));
    expect(session.scriptJournal.log(chat).entries.map(({ missing }) => missing)).toEqual([['saveSecretHeader'], ['addProvider'], ['getCurrentCharacter']]);
  } finally { host.close(); }
}));

// A frame tool that does nothing, on in a new chat, and its frame warmed there.
async function idleFrame(session: Session, connect: (open: OpenFrame) => ToolHost) {
  await answerable(session);
  const added = await importTool(session.store, session.files, risuPlugin());
  if (!added.ok) throw new Error(added.error);
  await setModuleAlways(session.store, added.data.id, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  const module = added.data.id;
  const transport = inProcessRisu(() => {});
  const host = connect(transport.open);
  await host.warm(chat);
  await vi.waitFor(() => expect(host.frames().get(module)).toBeDefined());
  return { chat, module, host, frame: transport.frames[0]!.api!.frame! };
}

it('carries a frame tool\'s word to another only where each names the other and the user let both talk, with its sender\'s name', () => withTools(async (session, connect) => {
  await answerable(session);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  const install = async (name: string, talks: string[]) => {
    const added = await importTool(session.store, session.files, risuPlugin(name, `//@allowed-ipc ${talks.join(' ')}`));
    if (!added.ok) throw new Error(added.error);
    await setModuleAlways(session.store, added.data.id, true);
    return added.data.id;
  };
  const modules = { libra: await install('libra', ['hayaku', 'libra']), hayaku: await install('hayaku', ['libra']), lone: await install('lone', ['libra']) };
  const transport = inProcessRisu(() => {});
  const host = connect(transport.open);
  try {
    await host.warm(chat);
    await vi.waitFor(() => expect([...host.frames().keys()].sort()).toEqual(Object.values(modules).sort()));
    const heard: Record<string, unknown[][]> = {};
    const frames = Object.fromEntries(transport.frames.map(({ api }) => {
      const { name } = api!.tool;
      api!.frame!.heard((...word) => { (heard[name] ??= []).push(word); });
      return [name, api!.frame!];
    }));
    await setGrant(session.store, modules.libra, 'plugins', false);
    await expect(frames.libra!.tell('hayaku', 'tools', 1)).rejects.toThrow('not-allowed');
    for (const module of [modules.libra, modules.lone]) await setGrant(session.store, module, 'plugins', true);
    // hayaku has not been let, lone is not named by libra, and no plugin is named gone.
    await vi.waitFor(async () => { await frames.libra!.tell('hayaku', 'tools', 2); });
    await frames.lone!.tell('libra', 'tools', 3);
    await frames.libra!.tell('gone', 'tools', 4);
    await setGrant(session.store, modules.hayaku, 'plugins', true);
    await vi.waitFor(async () => {
      await frames.libra!.tell('hayaku', 'tools', { id: 5 });
      expect(heard.hayaku?.at(-1)).toEqual(['libra', 'tools', { id: 5 }]);
    });
    await frames.hayaku!.tell('libra', 'back', 6);
    await frames.libra!.tell('libra', 'self', 7);
    await vi.waitFor(() => expect(heard.libra).toEqual([['hayaku', 'back', 6], ['libra', 'self', 7]]));
    expect(heard.hayaku!.every(([, , data]) => typeof data === 'object')).toBe(true);
    expect(heard.lone).toBeUndefined();
  } finally {
    host.close();
  }
}));

it('makes a module of a tool let make them from a module file, rewrites it in place writing only what changed, and turns it on for every chat', () => withTools(async (session, connect) => {
  await answerable(session);
  const added = await importTool(session.store, session.files, risuPlugin('test', 'setDatabase(enabledModules);'));
  if (!added.ok) throw new Error(added.error);
  const module = added.data.id;
  await setModuleAlways(session.store, module, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  const transport = inProcessRisu(() => {});
  const host = connect(transport.open);
  try {
    await host.warm(chat);
    await vi.waitFor(() => expect(host.frames().get(module)).toBeDefined());
    const api = transport.frames[0]!.api!;
    await setGrant(session.store, module, 'modules', false);
    expect(await api.modules()).toBeNull();
    await expect(api.saveModule({ id: 'omni-display', name: 'Display' })).rejects.toThrow('not-allowed');
    await setGrant(session.store, module, 'modules', true);
    await vi.waitFor(async () => expect(await api.modules()).toEqual([]));
    const saved = await api.assets.save(Uint8Array.from(atob(PICTURE), (char) => char.charCodeAt(0)));
    const entry = (content: string) => ({ comment: 'roster', key: '', secondkey: '', alwaysActive: false, selective: false, mode: 'normal', insertorder: 0, content });
    const file = {
      id: 'omni-display', name: 'Display', namespace: 'omni.display', lorebook: [entry('{"n":1}'), { ...entry('kept'), comment: 'kept' }],
      regex: [{ comment: 'show', in: '<x>', out: '<b>x</b>', type: 'editdisplay' }],
      trigger: [{ comment: 'edit', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: 'listenEdit("editDisplay", function(_, data) return data end)' }] }],
    };
    const id = await api.saveModule(file, [{ name: 'shot', saved }]);
    const [made] = (await api.modules())!;
    expect(made).toMatchObject({ id, always: false, file: { id: 'omni-display', name: 'Display', namespace: 'omni.display' }, assets: [{ name: 'shot', saved }] });
    expect((made!.file.lorebook as { comment: string; content: string }[]).map(({ comment, content }) => [comment, content])).toEqual([['roster', '{"n":1}'], ['kept', 'kept']]);
    expect(session.store.get('module', id)!.value).toMatchObject({ madeBy: module, risu: 'omni-display', regex: [{ name: 'show', stage: 'display' }], triggers: [{ kind: 'lua' }] });

    const held = () => [session.store.get('module', id)!.rev, ...session.store.children('lore', id).map((lore) => lore.id), ...session.store.children('asset', id).map((asset) => asset.id)];
    const before = held();
    expect(await api.saveModule(made!.file, [{ name: 'shot', saved }])).toBe(id);
    expect(await api.saveModule(file, [{ name: 'shot', saved }])).toBe(id);
    expect(held()).toEqual(before);

    const kept = session.store.children('lore', id).find(({ value }) => value.name === 'kept')!.id;
    await api.saveModule({ ...file, lorebook: [entry('{"n":2}'), file.lorebook[1]!] }, []);
    const lore = session.store.children('lore', id);
    expect(lore.map(({ value }) => value.content).sort()).toEqual(['kept', '{"n":2}']);
    expect(lore.find(({ value }) => value.name === 'kept')!.id).toBe(kept);
    expect([session.store.get('module', id)!.rev, session.store.children('asset', id)]).toEqual([before[0], []]);
    await api.saveModule({ ...file, name: 'Shown' }, []);
    expect(session.store.get('module', id)!.value).toMatchObject({ name: 'Shown', madeBy: module });
    await expect(api.saveModule(file, [{ name: 'shot', saved: 'f'.repeat(64) }])).rejects.toThrow('saved no asset');

    await api.setModuleAlways(id, true);
    expect((await api.modules())![0]!.always).toBe(true);
    await expect(api.setModuleAlways(module, true)).rejects.toThrow('gone');
  } finally { host.close(); }
}));

it.each(['held', 'released before read', 'released before messages'])('lists and reads another chat only with permission (%s)', (release) => withTools(async (session, connect) => {
  await answerable(session);
  const added = await importTool(session.store, session.files, risuPlugin('test', 'character.chats;'));
  if (!added.ok) throw new Error(added.error);
  const module = added.data.id;
  await setModuleAlways(session.store, module, true);
  const card = await session.store.create('character', { card: blankCard('Mira'), folder: null, loreFolders: [] });
  if (!card.ok) throw new Error(card.error);
  const [open, past] = [crypto.randomUUID(), crypto.randomUUID()].sort() as [string, string];
  await server.hold(session.store, open);
  const lease = session.store.retainChat(past);
  expect(await lease.ready).toBeNull();
  const unload = async () => {
    lease.release();
    await vi.waitFor(() => expect(session.store.scopeState(past)).toBe('unloaded'));
  };
  for (const chat of [open, past]) {
    await startChat(session.store, chat, { title: chat === past ? 'Before' : null, character: card.data.id, models: {} }, null);
  }
  await appendUserMessage(session.store, past, { id: crypto.randomUUID(), text: 'old words' });
  await session.store.projections.evaluate(past);
  const transport = inProcessRisu(() => {});
  const host = connect(transport.open);
  try {
    await host.warm(open);
    await vi.waitFor(() => expect(host.frames().get(module)).toBeDefined());
    const api = transport.frames[0]!.api!;
    await setGrant(session.store, module, 'chats', false);
    expect(await api.chats(card.data.id)).toBeNull();
    await expect(api.read(past)).rejects.toThrow('not-allowed');
    await setGrant(session.store, module, 'chats', true);
    await vi.waitFor(async () => expect(await api.chats(card.data.id)).toMatchObject([{ id: open, name: '새 채팅' }, { id: past, name: 'Before' }]));
    if (release === 'released before read') await unload();
    const read = await api.read(past);
    if (release === 'released before messages') await unload();
    expect([read.id, read.character?.name, read.length]).toEqual([past, 'Mira', 1]);
    expect((await read.messages()).map(({ raw }) => raw)).toEqual(['old words']);
    if (release !== 'held') await vi.waitFor(() => expect(session.store.scopeState(past)).toBe('unloaded'));
    expect(await (await api.frame!.chat())!.messages()).toEqual([]);
    await expect(api.read(crypto.randomUUID())).rejects.toThrow('gone');
    await setGrant(session.store, module, 'chats', false);
    await expect(read.messages()).rejects.toThrow('not-allowed');
  } finally { lease.release(); host.close(); }
}));

it('answers a frame tool the chat screen\'s rows in one call, each as the screen draws it and the sheet once', () => withTools(async (session, connect) => {
  const { chat, host, frame } = await idleFrame(session, connect);
  try {
    const welcome = { html: '<p>welcome</p>', css: '.b { color: red; }', text: 'welcome', translation: null };
    expect(await frame.rendered(chat, [null])).toEqual({ css: '', rows: [null] });
    expect([await frame.place(chat), await frame.composer(chat)]).toEqual([null, null]);
    const asked: unknown[][] = [];
    const leave = session.scriptPages.screen(chat, { send: async () => null, rendered: (at) => (at === null ? welcome : null), place: (...at) => { asked.push(at); return at[0] === 'gone' ? null : [1, 2, 3, 4]; }, composer: () => [1, 3, 3, 4] });
    expect(await frame.rendered(chat, [{ index: 0, id: 'm', version: 'v' }, null])).toEqual({ css: welcome.css, rows: [null, { html: welcome.html, text: welcome.text, translation: null }] });
    await expect(frame.rendered(chat, [{ index: 0 } as Hazelle.At])).rejects.toThrow('Invalid tool call');
    const chip = { tag: 'span', data: [['data-kind', 'voice']] as [string, string][], nth: 1, of: 2 };
    expect([await frame.place(chat), await frame.place(chat, null), await frame.place(chat, 'm', chip), await frame.place(chat, 'm', { ...chip, data: [] }), await frame.place(chat, 'gone')]).toEqual([[1, 2, 3, 4], [1, 2, 3, 4], [1, 2, 3, 4], [1, 2, 3, 4], null]);
    expect(await frame.composer(chat)).toEqual([1, 3, 3, 4]);
    expect(asked).toEqual([[undefined, undefined], [null, undefined], ['m', chip], ['m', { ...chip, data: [] }], ['gone', undefined]]);
    await expect(frame.place(chat, 'm', { ...chip, data: [['class', 'voice']] })).rejects.toThrow('Invalid tool call');
    await expect(frame.place(chat, 'm', { ...chip, nth: 2 })).rejects.toThrow('Invalid tool call');
    leave();
  } finally { host.close(); }
}));

const LOOK = { theme: 'light' as const, colors };

it('tells a frame tool once that the chat screen whose rows it read drew them anew, and that it left', () => withTools(async (session, connect) => {
  const { chat, host, frame } = await idleFrame(session, connect);
  try {
    const told = vi.fn();
    frame.redrawn(told);
    const leave = session.scriptPages.screen(chat, { send: async () => null, rendered: () => null, place: () => null, composer: () => null });
    session.scriptPages.redrawn(chat);
    await frame.rendered(chat, [null]);
    session.scriptPages.redrawn(chat);
    session.scriptPages.redrawn(chat);
    await frame.rendered(chat, [null]);
    expect(told).toHaveBeenCalledTimes(1);
    leave();
    await frame.chat();
    expect(told).toHaveBeenCalledTimes(2);
  } finally { host.close(); }
}));

it('lays a frame tool\'s layer: its boxes are drawn without telling it, its word of a missed pointer reaches the screen, and it is told when the screen takes it back', () => withTools(async (session, connect) => {
  const { chat, module, host, frame } = await idleFrame(session, connect);
  try {
    const told = vi.fn();
    frame.layered(told);
    expect(await frame.look()).toBeNull();
    const screen = { chat, theme: 'light' as const, colors: () => LOOK.colors, draw: vi.fn(), missed: vi.fn() };
    const laid = host.layer(module, screen);
    expect(await frame.look()).toEqual(LOOK);
    await vi.waitFor(() => expect(told.mock.calls).toEqual([[true, 'light']]));
    frame.layer([[1, 2, 3, 4]], [[5, 6, 7, 8]]);
    await vi.waitFor(() => expect(screen.draw.mock.lastCall?.[1]).toEqual({ takes: [[1, 2, 3, 4]], shows: [[5, 6, 7, 8]] }));
    frame.missed('down');
    frame.missed('anywhere' as 'down');
    frame.missed('over');
    await vi.waitFor(() => expect(screen.missed.mock.calls).toEqual([['down'], ['over']]));
    expect(told).toHaveBeenCalledTimes(1);
    laid.taken();
    await vi.waitFor(() => expect(told.mock.calls).toEqual([[true, 'light'], [true, 'light']]));
    const pressed = vi.fn();
    frame.pressed(pressed);
    const press = { type: 'click' as const, clientX: 10, clientY: 20, button: 0, buttons: 0, altKey: false, ctrlKey: false, shiftKey: false, metaKey: false };
    laid.pressed(press);
    await vi.waitFor(() => expect(pressed.mock.calls).toEqual([[press]]));
    laid.close();
    laid.pressed(press);
    await vi.waitFor(() => expect(told).toHaveBeenLastCalledWith(false, 'dark'));
    expect(screen.draw).toHaveBeenLastCalledWith(null, { takes: [], shows: [] });
  } finally { host.close(); }
}));

it('keeps a frame tool\'s rooms under its chat\'s messages, replaced and given back, tells it where the screen draws them by its own rows, and gives them back when the screen leaves or the tool is off', () => withTools(async (session, connect) => {
  const { chat, module, host, frame } = await idleFrame(session, connect);
  try {
    const message = crypto.randomUUID();
    await appendUserMessage(session.store, chat, { id: message, text: 'hello' });
    const leave = session.scriptPages.screen(chat, { send: async () => null, rendered: () => null, place: () => null, composer: () => null });
    await frame.room(chat, message, 120);
    await frame.room(chat, message, 80);
    expect(host.rooms().get(module)).toEqual({ chat, rows: new Map([[message, 80]]) });
    await expect(frame.room(chat, null, 10)).rejects.toThrow('no greeting');
    await expect(frame.room(chat, 'gone', 10)).rejects.toThrow('holds no message');
    await expect(frame.room(crypto.randomUUID(), message, 10)).rejects.toThrow('open for the frame');
    for (const height of [-1, Infinity, NaN]) await expect(frame.room(chat, message, height)).rejects.toThrow('Invalid tool call');
    const roomed = vi.fn();
    frame.roomed(roomed);
    frame.layered(() => {});
    const laid = host.layer(module, { chat, theme: 'light', colors: () => LOOK.colors, draw: vi.fn(), missed: vi.fn() });
    laid.roomed([{ message, box: [0, 10, 100, 90] }, { message: 'unkept', box: [0, 0, 1, 1] }]);
    await vi.waitFor(() => expect(roomed).toHaveBeenLastCalledWith([{ row: message, box: [0, 10, 100, 90] }]));
    await frame.room(chat, message, 0);
    expect(host.rooms().has(module)).toBe(false);
    await frame.room(chat, message, 40);
    leave();
    expect(host.rooms().has(module)).toBe(false);
    const again = session.scriptPages.screen(chat, { send: async () => null, rendered: () => null, place: () => null, composer: () => null });
    await frame.room(chat, message, 40);
    await setModuleAlways(session.store, module, false);
    await vi.waitFor(() => expect(host.rooms().has(module)).toBe(false));
    again();
    laid.close();
  } finally { host.close(); }
}));

it('writes a tool\'s own settings field and refuses a value the field cannot hold', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  try {
    await host.warm(f.chat);
    const api = transport.frames[0]!.api!;
    await api.setSetting('title', 'B');
    expect(session.store.get('tool', toolId(f.module))!.value.settings).toEqual({ title: 'B' });
    await expect(api.setSetting('title', 3)).rejects.toThrow('Invalid tool call');
    await expect(api.setSetting('missing', 'x')).rejects.toThrow('Invalid tool call');
  } finally { host.close(); }
}));

it('reads the chat\'s lorebook by owner, how the chat is set up with the limits of each model it calls and what its modules bring that is on, and the account\'s personas and characters', () => withTools(async (session, connect) => {
  const f = await fixture(session, '//@model ask Ask\n', 'Hello.');
  const character = session.store.get('chat', f.chat)!.value.character!;
  await upsertChatLore(session.store, f.chat, { name: 'Gate', keys: ['gate'], secondaryKeys: [], content: 'The gate is shut.', enabled: true, constant: false, selective: false, useRegex: false, caseSensitive: false, insertionOrder: 0, priority: null, position: null });
  const bold = { name: 'bold', find: '\\*(.+?)\\*', replace: '<b>$1</b>', stage: 'display', flags: null } as const;
  const tick = { name: 'tick', on: 'start', conditions: [], effects: [], kind: 'lua' as const, code: 'print(1)' };
  await session.store.update('module', f.module, (module) => ({
    ...module, regex: [{ id: 'r1', ...bold }, { id: 'r2', ...bold, name: 'off', off: true }], triggers: [{ id: 't1', ...tick }, { id: 't2', ...tick, off: true }, { id: 't3', ...tick, kind: 'blocks' }],
    toggles: [{ kind: 'divider', label: 'Tone' }, { key: 'mood', label: 'Mood', kind: 'choice', options: ['calm', 'wild'], default: '1' }],
  }));
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
    const api = transport.frames[0]!.api!;
    expect(await api.page!.chat!.lorebook()).toEqual([{ name: 'Gate', keys: ['gate'], text: 'The gate is shut.', always: false, on: true, secondaryKeys: [], selective: false, regex: false, caseSensitive: false, order: 0, priority: null, position: null, folder: null, owner: { kind: 'chat', id: f.chat } }]);
    const account = await api.account();
    expect(account.characters).toMatchObject([{ id: character, name: 'Mira' }]);
    const setup = await api.page!.chat!.setup();
    expect(setup).toMatchObject({ illustrate: { auto: false, note: '', pov: false, comic: false, model: null, characters: null }, persona: account.personas.find(({ current }) => current)?.id ?? null, limits: { context: null, reply: null }, models: { aux: { context: null, reply: null }, ask: { context: null, reply: null } }, modules: [{ id: f.module, name: 'test', regex: [bold], lua: [{ name: 'tick', code: 'print(1)' }], toggles: [{ key: 'mood', label: 'Mood', kind: 'choice', options: ['calm', 'wild'], value: '1' }] }] });
  } finally { close(); host.close(); }
}));

it('takes today\'s reading of the installed file before its code loads, asking the grants it adds, with no restart', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  // As an earlier reader left it, with a stale answer since.
  await session.store.update('tool', toolId(f.module), (current) => ({ ...without(current, 'reader'), manifest: { ...current.manifest, uses: [] } }));
  await session.store.update('module', f.module, (current) => ({ ...current, botModels: true }));
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const opened = page(f.chat);
  const close = host.page(f.module, opened);
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
    expect(f.tool().tool.manifest.uses).toEqual(['model']);
    expect(session.store.get('module', f.module)!.value.botModels).toBeUndefined();
    expect(transport.frames).toHaveLength(1);
    expect(opened.close).not.toHaveBeenCalled();
  } finally { close(); host.close(); }
}));

it('tells the account\'s shelf as the library lists it in its own order, and its plugins as 설정 lists them', () => withTools(async (session, connect) => {
  const f = await fixture(session, undefined, 'Hello.');
  const mira = session.store.get('chat', f.chat)!.value.character!;
  const made = async (result: Promise<{ ok: true; data: { id: string } } | { ok: false; error: string }>) => {
    const saved = await result;
    if (!saved.ok) throw new Error(saved.error);
    return saved.data.id;
  };
  const sea = await made(createFolder(session.store, 'character', 'Sea', null));
  const deep = await made(createFolder(session.store, 'character', 'Deep', sea));
  const character = (name: string, folder: string | null) => made(session.store.create('character', { card: blankCard(name), folder, loreFolders: [] }));
  const [ann, bo, cy] = [await character('Ann', null), await character('Bo', sea), await character('Cy', deep)];
  await setOrder(session.store, [mira, ann]);
  await editModule(session.store, f.module, { name: 'Renamed' });
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
    const { shelf, plugins } = await transport.frames[0]!.api!.account();
    expect(shelf).toEqual({ folders: [{ id: sea, name: 'Sea', folders: [{ id: deep, name: 'Deep', folders: [], characters: [cy] }], characters: [bo] }], loose: [mira, ann] });
    expect(plugins).toMatchObject([{ id: f.module, name: 'test', displayName: 'Renamed', version: '1', always: true, risu: false, talks: [] }]);
  } finally { close(); host.close(); }
}));

it('reads the open chat\'s model calls as 응답 정보 shows them, oldest first and only those with a request, while it is let', () => withTools(async (session, connect) => {
  const f = await fixture(session, '//@uses requests\n');
  const receipt = (error: Receipt['error']): Receipt => ({ id: crypto.randomUUID(), connection: 'c1', source: 'OpenRouter', model: 'm1', modelName: 'Model One', state: error ? 'failed' : 'done', cut: null, error, finishReason: null, usage: null, cost: null, replyId: null, firstTextMs: null, totalMs: 900, cache: null });
  const url = 'https://openrouter.ai/api/v1/chat/completions';
  session.log.record({ chat: f.chat, purpose: 'reply', at: 20, picked: false, receipt: receipt(null), request: { url, body: '{"model":"m1"}' }, response: 'data: hi' });
  session.log.record({ chat: f.chat, purpose: 'translation', at: 10, picked: false, receipt: receipt({ kind: 'provider', status: 429, detail: 'slow down' }), request: { url, body: '{}' }, response: null });
  session.log.record({ chat: f.chat, purpose: 'reply', at: 30, picked: true, receipt: receipt(null), request: null, response: null });
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
    const chat = transport.frames[0]!.api!.page!.chat!;
    await setGrant(session.store, f.module, 'requests', false);
    expect(await chat.requests()).toBeNull();
    await setGrant(session.store, f.module, 'requests', true);
    expect(await chat.requests()).toEqual([
      { at: 10, purpose: 'translation', url, body: '{}', response: null, status: 429, message: null, call: expect.objectContaining({ state: 'failed', error: { kind: 'provider', code: null, status: 429 } }), sent: null },
      { at: 20, purpose: 'reply', url, body: '{"model":"m1"}', response: 'data: hi', status: null, message: null, call: expect.objectContaining({ state: 'done', error: null }), sent: null },
    ]);
  } finally { close(); host.close(); }
}));

it('hands a tool the reply request\'s body, takes the object it answers, refuses any other answer and saves nothing in it', () => withTools(async (session, connect) => {
  const f = await fixture(session, '//@uses body\n');
  let wrote = '';
  let bad = false;
  const transport = inProcessTools((api) => api.on('wiring', (chat, body, wire) => {
    try { chat.data.set('seen', true); } catch (error) { wrote = (error as Error).message; }
    return bad ? ['not', 'a', 'body'] as never : { ...body, format: wire.format };
  }));
  const host = connect(transport.open);
  try {
    const context = f.context();
    const run = () => host.run(f.chat, f.tool(), context.scope, { kind: 'wiring', body: { model: 'm' }, wire: { format: 'gemini', stream: false } }, context.host);
    expect((await run()).value).toEqual({ model: 'm', format: 'gemini' });
    expect(wrote).toBe('Nothing is saved in this event');
    bad = true;
    await expect(run()).rejects.toThrow('Invalid tool outcome');
  } finally { host.close(); }
}));

it('reads a text\'s CBS after the chat with the variables it leaves, setting none', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
    const chat = transport.frames[0]!.api!.page!.chat!;
    chat.variables.set('hero', 'Jin');
    await vi.waitFor(() => expect(session.store.children('entry', f.chat).some(({ value }) => value.type === 'vars')).toBe(true));
    expect(await Promise.all([chat.cbs('{{getvar::hero}} {{setvar::hero::Rook}}{{getvar::hero}}'), chat.cbs('{{lastmessage}}')])).toEqual(['Jin Jin', 'hello']);
  } finally { close(); host.close(); }
}));

it('reads a picture the chat holds by its inlay name, and no signature or missing one', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const saved = await session.files.save([bytes, new Uint8Array([1])]);
  if (!saved.ok) throw new Error(saved.error);
  await keepAttachments(session.store, f.chat, [{ name: 'pic', type: 'image/png', size: 4, file: saved.data[0]! }, { name: 'sig', type: SIGNATURE, size: 1, file: saved.data[1]! }], []);
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
    const chat = transport.frames[0]!.api!.page!.chat!;
    expect(await chat.inlay('pic')).toEqual({ type: 'image/png', bytes });
    expect(await chat.inlay('sig')).toBeNull();
    expect(await chat.inlay('none')).toBeNull();
  } finally { close(); host.close(); }
}));

it('rewrites the chat\'s character\'s card under the character\'s one answer, the first greeting in place', () => withTools(async (session, connect) => {
  const f = await fixture(session, undefined, 'Hello.');
  const character = session.store.get('chat', f.chat)!.value.character!;
  await session.store.update('character', character, (current) => ({ ...current, card: { ...current.card, greetings: ['Hello.', 'Hi again.'] } }));
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
    const chat = transport.frames[0]!.api!.page!.chat!;
    const asked = chat.editCard({ description: 'A captain', greeting: 'Ahoy.' });
    await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toEqual([expect.objectContaining({ question: { kind: 'card', name: 'Mira' }, from: { kind: 'module', id: f.module } })]));
    session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
    expect(await asked).toEqual({ ok: true });
    expect(session.store.get('character', character)!.value).toMatchObject({ cardWrites: true, card: { description: 'A captain', greetings: ['Ahoy.', 'Hi again.'] } });
    await expect(chat.editCard({ description: 3 } as never)).rejects.toThrow('Invalid tool call');
  } finally { close(); host.close(); }
}));

it('reads the card\'s later greetings, its other texts, variables and toggles, scripts that are on and own assets, and adds lore and the tool\'s saved assets to the character', () => withTools(async (session, connect) => {
  const f = await fixture(session, undefined, 'Hello.');
  const character = session.store.get('chat', f.chat)!.value.character!;
  const wave = { name: 'wave', find: '~', replace: '!', stage: 'display', flags: null } as const;
  await session.store.update('character', character, (current) => ({ ...current, card: { ...current.card, nickname: 'Mi', greetings: ['Hello.', 'Hi again.'], exampleDialogue: 'Mira: Aye.', creator: 'Ren', variables: [['hp', '10']], toggles: [{ key: 'nsfw', label: 'Mature', kind: 'check', default: '0' }], regex: [{ id: 'r1', ...wave }, { id: 'r2', ...wave, name: 'off', off: true }] } }));
  const smile = new Uint8Array([137, 80, 78, 71, 1]);
  const held = await session.files.save([smile, new Uint8Array([137, 80, 78, 71, 2])]);
  if (!held.ok) throw new Error(held.error);
  await session.store.create('asset', { name: 'smile', type: 'image/png', size: 5, file: held.data[0]! }, { parent: character });
  await session.store.create('asset', { name: 'wall', type: 'image/png', size: 5, file: held.data[1]!, use: 'background' }, { parent: character });
  const written = { keys: ['k'], secondaryKeys: ['x'], enabled: true, constant: false, selective: true, useRegex: false, caseSensitive: false, insertionOrder: 7, priority: null, position: null, folder: null };
  for (const [name, content] of [['', 'one'], ['', 'two'], ['Keep', 'three']] as const) await session.store.create('lore', { ...written, name, content }, { parent: character });
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
    const api = transport.frames[0]!.api!;
    const chat = api.page!.chat!;
    const card = (await chat.card())!;
    expect(card).toMatchObject({ nickname: 'Mi', greeting: 'Hello.', alternates: ['Hi again.'], exampleDialogue: 'Mira: Aye.', systemPrompt: '', creator: 'Ren', variables: [['hp', '10']], scripts: [wave], lua: [], toggles: [{ key: 'nsfw', label: 'Mature', kind: 'check', value: '0' }], assets: [{ name: 'smile', type: 'image/png', saved: null }] });
    expect(await chat.asset(card.assets[0]!.id)).toEqual({ type: 'image/png', bytes: smile });
    expect(await chat.asset('none')).toBeNull();
    const saved = await api.assets.save(Uint8Array.from(atob(PICTURE), (char) => char.charCodeAt(0)));
    const entry = { name: 'Data', keys: [], text: '{"version":1}', always: false, on: true };
    const asked = chat.editCard({ lore: [entry], assets: [{ name: 'made.png', saved }] });
    await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toHaveLength(1));
    session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
    expect(await asked).toEqual({ ok: true });
    expect(await chat.editCard({ lore: [{ ...entry, text: '{"version":2}' }, { name: 'Keep', keys: ['k2'], text: 'new', always: true, on: true }], assets: [{ name: 'made.png', saved }] })).toEqual({ ok: true });
    const lore = session.store.children('lore', character).map(({ value }) => value);
    expect(lore.map(({ name, content }) => [name, content]).sort()).toEqual([['', 'one'], ['', 'two'], ['Data', '{"version":2}'], ['Keep', 'new']]);
    expect(lore.find(({ name }) => name === 'Keep')).toEqual({ ...written, name: 'Keep', keys: ['k2'], content: 'new', constant: true });
    expect((await chat.card())!.assets).toEqual([expect.objectContaining({ name: 'smile', saved: null }), { id: expect.any(String) as string, name: 'made.png', type: 'image/png', saved }]);
    expect((await chat.lorebook()).find(({ name }) => name === 'Data')).toEqual({ ...entry, text: '{"version":2}', secondaryKeys: [], selective: false, regex: false, caseSensitive: false, order: 100, priority: null, position: null, folder: null, owner: { kind: 'character', id: character } });
    await session.store.update('character', character, (current) => ({ ...current, loreFolders: [{ id: 'f1', name: 'Saves' }] }));
    await session.store.update('lore', session.store.children('lore', character).find(({ value }) => value.name === 'Data')!.id, (current) => ({ ...current, folder: 'f1', caseSensitive: true }));
    expect(await chat.editCard({ lore: [{ ...entry, secondaryKeys: ['x'], selective: true, order: 7, position: 'after_char' }] })).toEqual({ ok: true });
    expect((await chat.lorebook()).find(({ name }) => name === 'Data')).toMatchObject({ text: '{"version":1}', secondaryKeys: ['x'], selective: true, regex: false, caseSensitive: true, order: 7, position: 'after_char', folder: 'Saves' });
    await expect(chat.editCard({ lore: [{ ...entry, name: '' }] })).rejects.toThrow('More than one lore entry is named ');
    await expect(chat.editCard({ lore: [entry, entry] })).rejects.toThrow('More than one lore entry is named Data');
    await expect(chat.editCard({ assets: [{ name: 'x', saved: 'none' }] })).rejects.toThrow('This tool saved no asset named none');
  } finally { close(); host.close(); }
}));

it('reads the cards and assets of the chat\'s 등장인물 and the 삽화 프로필 of everyone in it, making none', () => withTools(async (session, connect) => {
  const f = await fixture(session, undefined, 'Hello.');
  const character = session.store.get('chat', f.chat)!.value.character!;
  const guest = await session.store.create('character', { card: { ...blankCard('Noa'), description: 'A pilot' }, folder: null, loreFolders: [] });
  if (!guest.ok) throw new Error(guest.error);
  const wing = new Uint8Array([137, 80, 78, 71, 3]);
  const held = await session.files.save([wing]);
  if (!held.ok) throw new Error(held.error);
  await session.store.create('asset', { name: 'wing', type: 'image/png', size: 5, file: held.data[0]! }, { parent: guest.data.id });
  await session.store.update('chat', f.chat, (chat) => ({ ...chat, cast: [guest.data.id] }));
  const portrait = { name: 'Noa', aliases: [], look: 'girl, short hair', outfits: [{ name: 'flight', tags: 'flight suit' }], artist: '', source: 'user' as const };
  await importPortraits(session.store, guest.data.id, [portrait]);
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
    const chat = transport.frames[0]!.api!.page!.chat!;
    const cast = await chat.cast();
    expect(cast).toMatchObject([{ id: guest.data.id, name: 'Noa', description: 'A pilot', assets: [{ name: 'wing', saved: null }] }]);
    expect(await chat.asset(cast[0]!.assets[0]!.id)).toEqual({ type: 'image/png', bytes: wing });
    expect(await chat.portraits()).toEqual(expect.arrayContaining([{ owner: { kind: 'character', id: character }, portraits: [], made: false }, { owner: { kind: 'module', id: f.module }, portraits: [], made: false }, { owner: { kind: 'cast', id: guest.data.id }, portraits: [portrait], made: true }]));
    expect(session.store.list('likeness')).toHaveLength(1);
  } finally { close(); host.close(); }
}));

it('puts a tool\'s pictures after the paragraphs it names, one to a slot, and refuses a paragraph the version lacks or a ninth slot', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  await appendScripted(session.store, f.chat, { edits: [], removed: [], added: [{ follows: null, ahead: null, messages: [{ role: 'assistant', text: 'The tide turns.\n\nGulls rise.' }] }], vars: null });
  await session.store.projections.evaluate(f.chat);
  const bytes = Uint8Array.from(atob(PICTURE), (char) => char.charCodeAt(0));
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  // Stored in no order of its own.
  const placed = () => session.store.children('illustration', f.chat).map(({ value }) => 'tool' in value && [value.slot ?? '', value.paragraph, value.line]).sort();
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
    const chat = transport.frames[0]!.api!.page!.chat!;
    const [, reply] = await chat.messages();
    await chat.picture(reply!, bytes, { paragraph: 0, slot: 'opening' });
    await chat.picture(reply!, bytes);
    expect(placed()).toEqual([['', 1, 'Gulls rise.'], ['opening', 0, 'The tide turns.']]);
    await chat.picture(reply!, bytes, { paragraph: 1, slot: 'opening' });
    expect(placed()).toEqual([['', 1, 'Gulls rise.'], ['opening', 1, 'Gulls rise.']]);
    await expect(chat.picture(reply!, bytes, { paragraph: 2 })).rejects.toThrow('no-paragraph');
    for (let slot = 0; slot < 6; slot++) await chat.picture(reply!, bytes, { slot: String(slot) });
    await expect(chat.picture(reply!, bytes, { slot: 'ninth' })).rejects.toThrow('too-many-slots');
    expect(placed()).toHaveLength(8);
  } finally { close(); host.close(); }
}));

it('writes the character\'s 삽화 프로필 under its card\'s answer, over the app\'s and its own and never over the user\'s', () => withTools(async (session, connect) => {
  const f = await fixture(session, undefined, 'Hello.');
  const character = session.store.get('chat', f.chat)!.value.character!;
  const made = (name: string, look: string) => ({ name, aliases: [], look, outfits: [], artist: '' });
  await importPortraits(session.store, character, [{ ...made('Mira', 'girl'), source: 'text' }, { ...made('Rook', 'boy, scar'), source: 'user' }]);
  const transport = inProcessTools(() => {});
  const host = connect(transport.open);
  const close = host.page(f.module, page(f.chat));
  try {
    await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
    const chat = transport.frames[0]!.api!.page!.chat!;
    const asked = chat.editPortraits([made('mira', 'girl, silver hair'), made('Rook', 'boy'), made('Sora', 'girl, hat')]);
    await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toMatchObject([{ question: { kind: 'card' } }]));
    session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
    expect(await asked).toEqual({ ok: true, kept: ['Rook'] });
    const mine = (await chat.portraits()).find(({ owner }) => owner.kind === 'character')!.portraits;
    expect(mine.map(({ name, look, source }) => [name, look, source])).toEqual([['Rook', 'boy, scar', 'user'], ['mira', 'girl, silver hair', 'tool'], ['Sora', 'girl, hat', 'tool']]);
    expect(await chat.editPortraits(Array.from({ length: LIMITS.portraits.value - 2 }, (_, index) => made(`Extra ${index}`, '')))).toEqual({ ok: false, reason: 'too-many' });
    await expect(chat.editPortraits([made('Ann', ''), { ...made('Bea', ''), aliases: ['ann'] }])).rejects.toThrow('Invalid portraits');
    // A 등장인물's are asked for under its own card, by its name.
    const guest = await session.store.create('character', { card: blankCard('Noa'), folder: null, loreFolders: [] });
    if (!guest.ok) throw new Error(guest.error);
    await expect(chat.editPortraits([made('Noa', 'girl')], guest.data.id)).rejects.toThrow('no 등장인물');
    await session.store.update('chat', f.chat, (current) => ({ ...current, cast: [guest.data.id] }));
    const joined = chat.editPortraits([made('Noa', 'girl')], guest.data.id);
    await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toMatchObject([{ question: { kind: 'card', name: 'Noa' } }]));
    session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'no');
    expect(await joined).toEqual({ ok: false, reason: 'not-allowed' });
    expect(session.store.get('character', guest.data.id)!.value.cardWrites).toBe(false);
  } finally { close(); host.close(); }
}));

it('answers a frame tool\'s unload callbacks while its port stays open, then closes it', () => withTools(async (session, connect) => {
  await answerable(session);
  const added = await importTool(session.store, session.files, risuPlugin());
  if (!added.ok) throw new Error(added.error);
  const module = added.data.id;
  await setModuleAlways(session.store, module, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  const transport = inProcessRisu((scope) => {
    const risu = scope.Risuai as { onUnload(callback: () => unknown): Promise<void>; pluginStorage: { setItem(key: string, value: string): Promise<void> } };
    void risu.onUnload(() => risu.pluginStorage.setItem('last', 'saved'));
  });
  const host = connect(transport.open);
  try {
    await host.warm(chat);
    await vi.waitFor(() => expect(host.hears(module, 'menu')).toBe(true));
    await setModuleAlways(session.store, module, false);
    await vi.waitFor(async () => expect(await toolData(session, module, 'plugin:last')).toEqual({ ok: true, data: 'saved' }), { timeout: 3000 });
    await vi.waitFor(() => expect(transport.frames[0]!.host.closed).toBe(true));
  } finally { host.close(); }
}));

it('learns of a listener a tool adds after it has loaded', () => withTools(async (session, connect) => {
  const f = await fixture(session);
  let later!: () => void;
  const transport = inProcessTools((api) => { later = () => api.on('showing', () => {}); });
  const host = connect(transport.open);
  try {
    expect(host.hears(f.module, 'showing')).toBeNull();
    await host.warm(f.chat);
    expect(host.hears(f.module, 'showing')).toBe(false);
    later();
    await vi.waitFor(() => expect(host.hears(f.module, 'showing')).toBe(true));
  } finally { host.close(); }
}));

// A 1×1 PNG, what the sample's OffscreenCanvas stands in for here; only a browser run draws one.
const PICTURE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
class Canvas {
  getContext() { return { fillStyle: '', fillRect: () => {} }; }
  async convertToBlob() { return new Blob([Uint8Array.from(atob(PICTURE), (char) => char.charCodeAt(0))], { type: 'image/png' }); }
}

it('runs the porting sample as imported: each reply gets its picture as a 삽화, and its message action redraws it, after a fresh frame too', () => withTools(async (session, connect) => {
  await answerable(session);
  const read = readToolFile(new TextEncoder().encode(portingSample));
  if (!read.ok) throw new Error('fixture');
  expect(read.tool.manifest).toMatchObject({ uses: [], risu: { verdict: 'all', missing: [], hosts: [] } });
  const added = await importTool(session.store, session.files, read.tool);
  if (!added.ok) throw new Error(added.error);
  const module = added.data.id;
  await setModuleAlways(session.store, module, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
  await appendScripted(session.store, chat, { edits: [], removed: [], added: [{ follows: null, ahead: null, messages: [{ role: 'assistant', text: 'The tide turns.\nGulls rise.' }] }], vars: null });
  await session.store.projections.evaluate(chat);
  const reply = session.store.foldedChat(chat).messages[1]!.id;
  let slots!: { attachPicture(chatId: string, bytes: Uint8Array): Promise<void>; registerMessageAction(item: { id: string; label: string }, callback: () => void): Promise<void> };
  let registerMCP!: (module: { identifier: string }, list: () => Promise<object[]>, call: () => Promise<object[]>) => Promise<void>;
  const transport = inProcessRisu((scope, code) => {
    Object.assign(scope, { OffscreenCanvas: Canvas, console });
    slots = scope.PluginSlots as typeof slots;
    ({ registerMCP } = scope.Risuai as { registerMCP: typeof registerMCP });
    runInNewContext(code, scope);
  });
  const host = connect(transport.open);
  const pictures = () => session.store.children('illustration', chat);
  try {
    await host.warm(chat);
    await vi.waitFor(() => expect(host.actions(module)).toEqual([{ id: 'redraw', label: '다시 그리기' }]));
    const context = session.scriptPages.pageContext(chat, module)!;
    // The reply event ends before the picture is drawn; the picture lands after it, as a slow one would.
    await host.run(chat, { module, tool: session.store.get('tool', toolId(module))!.value }, context.scope, { kind: 'reply', reply: { index: 1, id: reply, version: reply, kind: 'new', cut: null } }, context.host);
    await vi.waitFor(() => expect(pictures()).toHaveLength(1));
    const first = pictures()[0]!;
    expect(first.value).toEqual({ message: reply, version: reply, file: expect.any(Object), type: 'image/png', size: atob(PICTURE).length, at: expect.any(Number), paragraph: 1, line: expect.any(String), width: 1, height: 1, tool: { module, name: '포팅 예제' }, caption: '응답에 맞춘 색' });

    await setModuleAlways(session.store, module, false);
    await vi.waitFor(() => expect(transport.frames[0]!.host.closed).toBe(true), { timeout: 3000 });
    await setModuleAlways(session.store, module, true);
    await host.warm(chat);
    await vi.waitFor(() => expect(host.actions(module)).toEqual([{ id: 'redraw', label: '다시 그리기' }]));
    expect(transport.frames).toHaveLength(2);
    expect(pictures().map(({ id }) => id)).toEqual([first.id]);
    await session.scriptCommands.action(chat, module, 'redraw', reply);
    await vi.waitFor(() => expect(pictures()[0]!.rev).toBeGreaterThan(first.rev));
    expect(pictures().map(({ id }) => id)).toEqual([first.id]);
    // Past the header's cap of three, or on a message no chat read holds, the call fails where the plugin can see it.
    for (const id of ['a', 'b']) await slots.registerMessageAction({ id, label: id }, () => {});
    await expect(slots.registerMessageAction({ id: 'c', label: 'c' }, () => {})).rejects.toThrow('At most 3');
    expect(host.actions(module).map(({ id }) => id)).toEqual(['redraw', 'a', 'b']);
    await expect(slots.attachPicture(crypto.randomUUID(), new Uint8Array())).rejects.toThrow('no chat read here has message');
    // A tool for the chat model registered while it runs is held as a header's //@tool is; one that line would not
    // take is refused, and the ones held stay.
    await registerMCP({ identifier: 'plugin:notes' }, async () => [{ name: 'find_note', description: 'Finds a note.' }], async () => []);
    expect(host.functions(module)).toEqual([{ name: 'find_note', description: 'Finds a note.', parameters: { type: 'object', properties: {} } }]);
    await expect(registerMCP({ identifier: 'plugin:bad' }, async () => [{ name: 'no good', description: 'Is none.' }], async () => [])).rejects.toThrow('a //@tool line takes');
    expect(host.functions(module).map(({ name }) => name)).toEqual(['find_note']);
    // The user moved to another chat while it was drawn: the picture still lands on the message it was drawn for.
    const other = crypto.randomUUID();
    await server.hold(session.store, other);
    await startChat(session.store, other, { title: null, character: null, models: {} }, null);
    await host.warm(other);
    const before = pictures()[0]!.rev;
    await slots.attachPicture(reply, Uint8Array.from(atob(PICTURE), (char) => char.charCodeAt(0)));
    expect(pictures()[0]!.rev).toBeGreaterThan(before);
    expect(session.store.children('illustration', other)).toEqual([]);
  } finally { host.close(); }
}));

it('retains private Risu arguments through a new declaration and accepts only safe integers for int settings', () => withTools(async (session, connect) => {
  const { host, module, transport, chat } = await networkFrame(session, connect);
  const api = transport.frames[0]!.api!;
  try {
    await api.setSetting('context_window', '10');
    expect(await api.settings()).toMatchObject({ context_window: '10' });
    const changed = await importTool(session.store, session.files, risuPlugin('test', '//@arg context_window int Window\nnativeFetch;'));
    expect(changed).toMatchObject({ ok: true, data: { id: module } });
    await host.warm(chat);
    const latest = transport.frames.at(-1)!.api!;
    expect(await latest.settings()).toMatchObject({ context_window: 10 });
    for (const invalid of ['10px', '1.2', '', ' ', '1e2', '9007199254740993', true, 0.25]) {
      await expect(latest.setSetting('context_window', invalid)).rejects.toThrow('Invalid tool call');
    }
    await latest.setSetting('context_window', ' 12 ');
    await expect(latest.setSetting('large', 'x'.repeat(LIMITS.rowBytes.value))).rejects.toThrow('too-large');
    expect(await latest.settings()).toEqual({ context_window: 12 });
    expect(await latest.storage.keys()).toEqual([]);
  } finally { host.close(); }
}));

it('streams Risu downloads before EOF and cancels after headers without widening relay methods', () => withTools(async (session, connect) => {
  const { host, nativeFetch, module } = await networkFrame(session, connect);
  const cancelled = vi.fn();
  const log = stubRelay(() => new Response(new ReadableStream({
    start(controller) { controller.enqueue(Uint8Array.of(9)); },
    cancel: cancelled,
  }), { headers: { [RELAY_HEADER]: 'upstream' } }));
  try {
    const url = 'https://example.org/file';
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      await expect(nativeFetch(url, { method })).rejects.toThrow('local-method');
    }
    expect(log).toHaveLength(0);
    expect(host.issues().get(module)?.map(({ method }) => method)).toEqual(['PUT', 'PATCH', 'DELETE']);
    const cancel = new AbortController();
    const reader = (await nativeFetch(url, { signal: cancel.signal })).body!.getReader();
    expect((await reader.read()).value).toEqual(Uint8Array.of(9));
    const pending = reader.read();
    cancel.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
  } finally { host.close(); }
}));

it('takes a Risu answer off the connection to its end though the plugin reads only its status', () => withTools(async (session, connect) => {
  const { host, nativeFetch } = await networkFrame(session, connect);
  let left = 5;
  const ended = vi.fn();
  stubRelay(() => new Response(new ReadableStream({
    pull(controller) {
      if (left-- > 0) return controller.enqueue(Uint8Array.of(left));
      ended();
      controller.close();
    },
  }, { highWaterMark: 0 }), { headers: { [RELAY_HEADER]: 'upstream' } }));
  try {
    const answer = await nativeFetch('https://example.org/file');
    expect(answer.ok).toBe(true);
    await vi.waitFor(() => expect(ended).toHaveBeenCalledOnce());
    expect([...new Uint8Array(await answer.arrayBuffer())]).toEqual([4, 3, 2, 1, 0]);
  } finally { host.close(); }
}));

it('saves a tagged Risu inlay only with permission in its active chat, validates data URLs and refuses late revoked writes', () => withTools(async (session, connect) => {
  await answerable(session);
  const added = await importTool(session.store, session.files, risuPlugin('images', 'Risuai.createInlay(bytes)'));
  if (!added.ok) throw new Error(added.error);
  const module = added.data.id;
  await setModuleAlways(session.store, module, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  type Risu = {
    createInlay(data: string | Uint8Array, opts?: { name?: string }): Promise<string | null>;
    readInlay(id: string): Promise<{ name: string; data: string } | null>;
    requestPluginPermission(name: string): Promise<boolean>;
  };
  let risu!: Risu;
  const transport = inProcessRisu((scope) => { risu = scope.Risuai as Risu; });
  const host = connect(transport.open);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const fake = vi.fn(async () => ({ close: vi.fn() }));
  vi.stubGlobal('createImageBitmap', fake);
  try {
    await setGrant(session.store, module, 'inlay', false);
    await host.warm(chat);
    expect(await risu.requestPluginPermission('inlay')).toBe(false);
    expect(await risu.createInlay(png)).toBeNull();
    expect(session.store.children('inlay', chat)).toHaveLength(0);
    await setGrant(session.store, module, 'inlay', true);
    expect(await risu.requestPluginPermission('inlay')).toBe(true);
    await expect(risu.createInlay('https://example.org/pic.png')).rejects.toThrow(/data URI/);
    await expect(risu.createInlay('data:image/svg+xml;base64,AAAA')).rejects.toThrow(/data URI/);
    await expect(risu.createInlay(new Uint8Array([1, 2]))).rejects.toThrow('not-a-picture');
    expect(fake).not.toHaveBeenCalled();
    const name = await risu.createInlay(png, { name: '달.png' });
    expect(name).toMatch(/^[a-f0-9-]{36}$/);
    expect(await risu.readInlay(name!)).toEqual({ name: '달.png', data: png, type: 'image', ext: 'png' });
    const [held] = session.store.children('inlay', chat);
    expect(held?.value).toMatchObject({ name, type: 'image/png', label: '달.png' });
    expect(held?.value.attached).toBeUndefined();
    const api = transport.frames[0]!.api!.frame!;
    const open = (await api.chat())!;
    expect(await api.createInlay({ ...open, id: 'elsewhere' }, new Uint8Array(), null)).toBeNull();
    fake.mockImplementationOnce(async () => {
      await setGrant(session.store, module, 'inlay', false);
      return { close: vi.fn() };
    });
    expect(await risu.createInlay(png)).toBeNull();
    expect(session.store.children('inlay', chat)).toHaveLength(1);
  } finally { host.close(); }
}));
