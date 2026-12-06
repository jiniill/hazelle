import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { blankCard } from '../../engine/import/card';
import { readTool } from '../../engine/import/tool';
import type { ToolReach } from '../../engine/script-api';
import { fold, type Receipt } from '../../model/chat';
import { appendScripted, appendUserMessage, startChat } from '../chat/chat-log';
import { setModuleAlways } from '../library/modules';
import { setModels } from '../library/pack';
import type { Session } from '../session';
import { answerable, pluginChat, saying, stubRelay, testServer, TURNING, type PluginRun } from '../testing';
import { inProcessTools } from '../testing/tool-transport';
import { ToolHost } from './host';
import { importTool, setToolSettings, toolChatData, toolData } from './store';

const server = testServer();
// An official plugin (plugins/official) as its file is, with its model calls allowed.
const official = (name: string, test: (run: PluginRun, reply: Hazelle.At, session: Session, module: string) => Promise<void>) => pluginChat(server, async (session) => {
  const read = readTool(new Uint8Array(await readFile(`plugins/official/${name}.js`)));
  if (!read.ok) throw new Error(read.failure.kind);
  const saved = await importTool(session.store, session.files, read.tool);
  if (!saved.ok) throw new Error(saved.error);
  await setModels(session.store, { kind: 'module', id: saved.data.id }, true);
  return saved.data.id;
}, test);

it('scores each reply with the decision model, keeps the sum in chat state, badges it and tells the prompt', () => official('affinity', async (run, reply) => {
  const decide = vi.fn<ToolReach['decide']>(async () => ({ ok: true, model: 'd', answers: { change: { type: 'score', score: 3.5, probabilities: [0, 0, 0, 0.5, 0.5] } } }));
  expect(await run({ kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } })).toMatchObject({ value: null });
  expect(await run({ kind: 'reply', reply: { ...reply, kind: 'new', cut: null } }, { decide })).toMatchObject({ tool: { badges: [{ index: 1, text: '♥8 ▲8' }] }, writes: [[expect.stringContaining(':affinity'), ' 8']] });
  expect(decide.mock.calls[0]!.slice(0, 2)).toEqual(['User: hello\n\nCharacter: The tide turns.', { change: expect.objectContaining({ type: 'score', criteria: expect.any(Array) }) }]);
  // No decision model: nothing is written, and the chat is told.
  const refused = await run({ kind: 'reply', reply: { ...reply, kind: 'new', cut: null } }, { decide: async () => ({ ok: false, reason: 'no-model' }) });
  expect(refused.writes).toEqual([]);
  expect(await run({ kind: 'menu', item: 'reset' })).toMatchObject({ writes: [[expect.stringContaining(':affinity'), ' 0']] });
}));

it('rolls the dice the chat model asks for, within their bounds, and keeps the last roll', () => official('dice', async (run) => {
  const rolled = await run({ kind: 'tool', name: 'roll', args: { count: 3, sides: 6, reason: '문 따기' }, turn: { ...TURNING, round: 1 } });
  expect(rolled.value).toMatch(/^3d6 = \[[1-6], [1-6], [1-6]\], total \d+$/);
  expect(rolled.writes).toEqual([[expect.stringContaining(':last'), expect.stringContaining('문 따기 · 3d6: ')]]);
  expect((await run({ kind: 'tool', name: 'roll', args: { count: 99, sides: 1 }, turn: { ...TURNING, round: 1 } })).value).toMatch(/^20d2 = /);
}));

it('rewrites the typed text with the aux model in the direction its setting says, and leaves it on a refusal', () => official('polish', async (run) => {
  const receipt: Receipt = { id: 'r1', connection: 'c1', source: 'OpenRouter', model: 'm1', modelName: 'Model One', state: 'done', cut: null, error: null, finishReason: 'stop', usage: null, cost: null, replyId: null, firstTextMs: null, totalMs: 900, cache: null };
  const model = vi.fn<ToolReach['model']>(async () => ({ success: true, result: ' 그녀는 웃었다. ', receipt }));
  expect(await run({ kind: 'input', item: 'polish', text: '그녀는 웃엇다' }, { model })).toMatchObject({ value: '그녀는 웃었다.' });
  expect(model.mock.calls[0]!.slice(0, 2)).toEqual(['aux', [{ role: 'system', content: expect.stringContaining('Fix awkward wording') }, { role: 'user', content: '그녀는 웃엇다' }]]);
  expect((await run({ kind: 'input', item: 'polish', text: '그녀는 웃엇다' }, { model: async () => ({ success: false, result: '', reason: 'no-model' }) })).value).toBeUndefined();
  expect((await run({ kind: 'input', item: 'polish', text: '  ' }, { model })).value).toBeUndefined();
}));

// As much of a page's document as aside.js draws on.
class Node extends EventTarget {
  children: (Node | string)[] = [];
  parent: Node | null = null;
  className = '';
  value = '';
  hidden = false;
  checked = false;
  title = '';
  scrollTop = 0;
  readonly scrollHeight = 0;
  readonly clientHeight = 0;
  readonly style: Record<string, string> = {};
  private readonly attributes = new Map<string, string>();
  constructor(readonly tag: string) { super(); }
  get textContent(): string { return this.children.map((child) => (typeof child === 'string' ? child : child.textContent)).join(''); }
  set textContent(text: string) { this.children = [text]; }
  get previousSibling() { return this.parent?.children[this.parent.children.indexOf(this) - 1] ?? null; }
  append(...children: (Node | string)[]) { for (const child of children) { if (typeof child !== 'string') child.parent = this; this.children.push(child); } }
  replaceChildren(...children: (Node | string)[]) { this.children = []; this.append(...children); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  scrollIntoView() {}
  focus() {}
  find(by: (node: Node) => boolean): Node | undefined { return this.children.flatMap((child) => (typeof child === 'string' ? [] : [child, child.find(by)])).find((child) => child && by(child)); }
}

it('answers a question beside the chat from the card, its lorebook and the talk, shows the reply as marked, keeps each session with the chat, which gains no message, and leaves out what the user unchecks for the bot', async () => {
  const body = new Node('body');
  // The page's clock and its one pending timer, so that a save held back is run here.
  let ahead = 0;
  let pending = () => {};
  class Clock extends Date { static override now() { return Date.now() + ahead; } }
  const transport = inProcessTools((api, code) => {
    runInNewContext(code, { hazelle: api, document: { head: new Node('head'), body: api.page ? body : new Node('body'), createElement: (tag: string) => new Node(tag) }, navigator: {}, AbortController, Date: Clock, setTimeout: (run: () => void) => { pending = run; return 1; }, clearTimeout: () => {} }, { timeout: 1000 });
  });
  await server.withSession(async (session) => {
    await answerable(session);
    const read = readTool(new Uint8Array(await readFile('plugins/official/aside.js')));
    if (!read.ok) throw new Error(read.failure.kind);
    expect(read.tool.manifest).toMatchObject({ uses: ['model'], models: [{ id: 'ask', label: '질문 모델' }], composer: { label: '질문' }, inputs: [] });
    const saved = await importTool(session.store, session.files, read.tool);
    if (!saved.ok) throw new Error(saved.error);
    const module = saved.data.id;
    await setModuleAlways(session.store, module, true);
    await setModels(session.store, { kind: 'module', id: module }, true);
    await setToolSettings(session, module, { wish: '반말로 답해 줘.' });
    const character = await session.store.create('character', { card: { ...blankCard('Mira'), description: 'A sailor of the north sea.', toggles: [{ key: 'storm', label: 'Storms', kind: 'check', default: '1' }] }, folder: null, loreFolders: [] });
    if (!character.ok) throw new Error(character.error);
    const entry = { keys: ['port'], secondaryKeys: [], enabled: true, constant: false, selective: false, useRegex: false, caseSensitive: false, insertionOrder: 0, priority: null, position: null, folder: null };
    await session.store.create('lore', { ...entry, name: 'Port', content: 'The port never freezes.' }, { parent: character.data.id });
    await session.store.create('lore', { ...entry, name: 'Shut', content: 'A closed entry.', enabled: false }, { parent: character.data.id });
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, { title: null, character: character.data.id, models: {} }, null);
    await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
    await appendScripted(session.store, chat, { edits: [], removed: [], added: [{ follows: null, ahead: null, messages: [{ role: 'assistant', text: 'The tide turns.' }] }], vars: null });
    await session.store.projections.evaluate(chat);
    const log = stubRelay(() => saying('**미라**는 ', '북해의 선원이에요.'));
    const close = session.tools.page(module, { window: {} as Window, chat, theme: 'dark', colors: { page: '#131216', surface: '#26232d', line: '#383441', text: '#f1ece4', muted: '#a8a1b4', accent: '#e6b35c', onAccent: '#1b1407', current: '#2f2b38', warn: '#e5484d' }, close: () => {} });
    try {
      const meter = await vi.waitFor(() => { const found = body.find(({ className }) => className === 'meter'); expect(found?.textContent).toMatch(/^약 [\d,]+ 토큰$/); return found!; });
      expect(meter.title).toBe('카드 · 로어북 1 · 대화 2');
      expect(log).toEqual([]);
      body.find(({ tag }) => tag === 'textarea')!.value = '어떤 봇이에요?';
      body.find(({ className }) => className === 'send')!.dispatchEvent(new Event('click'));
      const thread = body.find(({ className }) => className === 'thread')!;
      await vi.waitFor(() => expect(thread.find(({ className }) => className === 'foot')?.textContent).toBe('카드 · 로어북 1 · 대화 2복사'));
      expect(thread.find(({ tag }) => tag === 'strong')?.textContent).toBe('미라');
      expect(thread.textContent).toContain('어떤 봇이에요?미라는 북해의 선원이에요.');
      const sent = JSON.parse(log[0]!.sent.body!) as { messages: { role: string; content: string }[] };
      expect(sent.messages.map(({ role }) => role)).toEqual(['system', 'system', 'user']);
      for (const text of ['You are a guide beside a roleplay chat', 'Do not give away secrets', '# Character card: Mira', 'A sailor of the north sea.', '- Storms (storm): on', '### Lorebook entry: Port [sent when the talk says: port]\nThe port never freezes.']) expect(sent.messages[0]!.content).toContain(text);
      expect(sent.messages[0]!.content).toMatch(/Do not give away secrets[^\n]*\n\nThe user's standing request[^\n]*\n반말로 답해 줘\.\n\n# Character card: Mira/);
      expect(sent.messages[0]!.content).not.toContain('A closed entry.');
      expect(sent.messages[1]!.content).toContain('Mira: The tide turns.');
      expect(sent.messages[2]!.content).toBe('어떤 봇이에요?');
      const sessions = () => toolChatData(session.store, module, chat, 'sessions') as { id: string }[] | undefined;
      const press = (within: Node, text: string) => within.find((node) => node.tag === 'button' && node.textContent === text)!.dispatchEvent(new Event('click'));
      const first = await vi.waitFor(() => { expect(sessions()).toMatchObject([{ title: '어떤 봇이에요?', count: 1 }]); return sessions()![0]!; });
      expect(toolChatData(session.store, module, chat, `session:${first.id}`)).toEqual([{ q: '어떤 봇이에요?', a: '**미라**는 북해의 선원이에요.', note: '카드 · 로어북 1 · 대화 2' }]);

      press(body, '새 질문');
      await vi.waitFor(() => expect(thread.find(({ className }) => className === 'empty')).toBeDefined());
      body.find(({ tag }) => tag === 'textarea')!.value = '로어북은요?';
      body.find(({ className }) => className === 'send')!.dispatchEvent(new Event('click'));
      const second = await vi.waitFor(() => { expect(sessions()).toMatchObject([{ title: '로어북은요?', count: 1 }, { title: '어떤 봇이에요?', count: 1 }]); return sessions()![0]!; });
      expect((JSON.parse(log[1]!.sent.body!) as { messages: { role: string }[] }).messages.map(({ role }) => role)).toEqual(['system', 'system', 'user']);

      press(body, '지난 질문');
      const rows = () => thread.find(({ className }) => className === 'list')!.children as Node[];
      expect(rows().map((row) => row.find(({ className }) => className === 'title')!.textContent)).toEqual(['로어북은요?', '어떤 봇이에요?']);
      rows()[1]!.find(({ className }) => className === 'open')!.dispatchEvent(new Event('click'));
      await vi.waitFor(() => expect(thread.textContent).toContain('어떤 봇이에요?미라는 북해의 선원이에요.'));
      press(body, '지난 질문');
      press(rows()[0]!, '삭제');
      await vi.waitFor(() => expect(sessions()).toMatchObject([{ id: first.id }]));
      expect(toolChatData(session.store, module, chat, `session:${second.id}`)).toBeUndefined();
      expect(rows()).toHaveLength(1);
      const offered = await vi.waitFor(() => { const note = session.scriptInteractions.snapshot().notes.find((each) => each.kind === 'said' && each.undo); expect(note).toMatchObject({ text: '질문을 삭제했어요.', from: { kind: 'module', id: module } }); return note as { undo: { run(): void } }; });
      offered.undo.run();
      await vi.waitFor(() => expect(sessions()).toMatchObject([{ id: second.id }, { id: first.id }]));
      expect(toolChatData(session.store, module, chat, `session:${second.id}`)).toEqual([{ q: '로어북은요?', a: '**미라**는 북해의 선원이에요.', note: '카드 · 로어북 1 · 대화 2' }]);
      expect(rows()).toHaveLength(2);

      press(body, '읽는 내용');
      const shelves = await vi.waitFor(() => { const list = thread.find(({ className }) => className === 'list'); expect(list?.find(({ className }) => className === 'shelf')).toBeDefined(); return list!.children.slice(1) as Node[]; });
      expect(shelves.map((shelf) => shelf.find(({ tag }) => tag === 'summary')!.textContent)).toEqual([expect.stringMatching(/^카드2개 · 약 [\d,]+ 토큰$/), expect.stringMatching(/^캐릭터 로어북1개 · 약 [\d,]+ 토큰$/)]);
      expect(shelves[0]!.find(({ className }) => className === 'pieces')!.children.map((piece) => (piece as Node).find(({ className }) => className === 'title')!.textContent)).toEqual(['설명', '토글']);
      const uncheck = (box: Node) => { box.checked = false; box.dispatchEvent(new Event('change')); };
      uncheck(shelves[1]!.find(({ tag }) => tag === 'input')!);
      await vi.waitFor(() => expect(meter.title).toBe('카드 · 로어북 0/1 · 대화 2'));
      expect(shelves[1]!.find(({ tag }) => tag === 'summary')!.textContent).toBe('캐릭터 로어북0/1개 · 약 0 토큰');
      const off = () => toolData(session, module, `off:${character.data.id}`);
      // The host saves a tool's writes a second after they come.
      await vi.waitFor(async () => expect(await off()).toEqual({ ok: true, data: [`lore:${character.data.id}:Port`] }), { timeout: 3000 });
      uncheck(shelves[0]!.find(({ className }) => className === 'pieces')!.children.map((piece) => (piece as Node).find(({ tag }) => tag === 'input')!)[1]!);
      await vi.waitFor(() => expect(meter.title).toBe('카드 1/2 · 로어북 0/1 · 대화 2'));
      // A second change inside the page's own interval between saves waits for it.
      ahead = 2000;
      pending();
      await vi.waitFor(async () => expect(await off()).toEqual({ ok: true, data: [`lore:${character.data.id}:Port`, 'part:toggles'] }), { timeout: 3000 });
      body.find(({ tag }) => tag === 'textarea')!.value = '항구는요?';
      body.find(({ className }) => className === 'send')!.dispatchEvent(new Event('click'));
      await vi.waitFor(() => expect(log).toHaveLength(3));
      const pared = (JSON.parse(log[2]!.sent.body!) as { messages: { content: string }[] }).messages[0]!.content;
      expect(pared).toContain('A sailor of the north sea.');
      for (const text of ['The port never freezes.', '- Storms (storm): on']) expect(pared).not.toContain(text);
      await vi.waitFor(() => expect(thread.textContent).toContain('카드 1/2 · 로어북 0/1 · 대화 2복사'));
      expect(fold(session.store.children('entry', chat))).toHaveLength(2);
    } finally { close(); }
  }, (session, services) => new ToolHost(session, services, transport.open));
});
