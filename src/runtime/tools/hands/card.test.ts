import { expect, it, vi } from 'vitest';
import { blankCard } from '../../../engine/import/card';
import { readTool } from '../../../engine/import/tool';
import type { ToolReach } from '../../../engine/script-api';
import { LIMITS } from '../../../tool-api/limits';
import type { Character } from '../../../model/library';
import { likenessId } from '../../../model/likeness';
import { toolId } from '../../../model/tool';
import { appendUserMessage, startChat } from '../../chat/chat-log';
import { projectGreetings } from '../../chat/greetings';
import { createModule, setCharacterModule, setModuleAlways } from '../../library/modules';
import { setGrant } from '../../library/pack';
import { chatPrompt } from '../../library/prompts';
import { importPortraits } from '../../tasks/likeness';
import type { Session } from '../../session';
import { answerable, testServer, TURNING } from '../../testing';
import { inProcessTools } from '../../testing/tool-transport';
import { ToolHost } from '../host';
import type { OpenFrame } from '../frame';
import { importTool } from '../store';

const server = testServer();
const withTools = (test: (session: Session, connect: (open: OpenFrame) => ToolHost) => Promise<void>) => {
  let open!: OpenFrame;
  return server.withSession((session) => test(session, (transport) => { open = transport; return session.tools as ToolHost; }), (session, services) => new ToolHost(session, services, (page) => open(page)));
};
const PICTURE = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (char) => char.charCodeAt(0));
const colors = { page: '#000', surface: '#000', line: '#000', text: '#fff', muted: '#888', accent: '#fc0', onAccent: '#000', current: '#111', warn: '#f00' };

// A chat with Mira, who greets, and a page of a plugin on in it.
async function opened(session: Session, connect: (open: OpenFrame) => ToolHost, on?: (api: Hazelle.Api) => void) {
  await answerable(session);
  const tool = readTool(new TextEncoder().encode('//@api 1\n//@name test\n//@author jin\n//@version 1\n//@uses model\n//@page Open'));
  if (!tool.ok) throw new Error('fixture');
  const added = await importTool(session.store, session.files, tool.tool);
  if (!added.ok) throw new Error(added.error);
  const plugin = added.data.id;
  await setModuleAlways(session.store, plugin, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  const card = await session.store.create('character', { card: { ...blankCard('Mira'), greetings: ['Hello.'] }, folder: null, loreFolders: [] });
  if (!card.ok) throw new Error(card.error);
  const character = card.data.id;
  await startChat(session.store, chat, { title: null, character, models: {} }, projectGreetings(['Hello.'], [crypto.randomUUID()], 0));
  await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
  await session.store.projections.evaluate(chat);
  const transport = inProcessTools(on ?? (() => {}));
  const host = connect(transport.open);
  const close = host.page(plugin, { window: {} as Window, chat, theme: 'dark', colors, close: vi.fn() });
  await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
  const api = transport.frames[0]!.api!;
  const done = () => { close(); host.close(); };
  return { chat, character, plugin, api, page: api.page!.chat!, done, host, tool: () => ({ module: plugin, tool: session.store.get('tool', toolId(plugin))!.value }) };
}
const edited = (session: Session, id: string, change: (current: Character) => Character) => session.store.update('character', id, change);
const saved = async (session: Session, bytes: Uint8Array<ArrayBuffer>[]) => {
  const files = await session.files.save(bytes);
  if (!files.ok) throw new Error(files.error);
  return files.data;
};
const answered = async (session: Session, answer: 'yes' | 'no' = 'yes') => {
  await vi.waitFor(() => expect(session.scriptInteractions.snapshot().questions).toHaveLength(1));
  const [question] = session.scriptInteractions.snapshot().questions;
  session.scriptInteractions.answer(question!.id, answer);
  return question!.question;
};

it("reads a card's backgrounds, avatar, settings, survey, note, origin and own modules, and its toggle panel whole", () => withTools(async (session, connect) => {
  const f = await opened(session, connect);
  const module = crypto.randomUUID();
  await createModule(session.store, 'Bell', module, null);
  await setCharacterModule(session.store, f.character, module, true);
  const question = { id: 'q1', title: 'Name?', description: '', type: 'text' as const, varName: 'name', required: true, placeholder: 'Jin', options: [] };
  await edited(session, f.character, (current) => ({
    ...current, translatorNote: 'Keep names', origin: { id: 'gone', name: 'Old Mira' }, modules: [module, 'missing'],
    card: {
      ...current.card, utility: true, background: '<b>sky</b>', loreSettings: { scanDepth: 3, tokenBudget: null, recursive: null, fullWordMatching: true },
      onboarding: { enabled: true, mode: 'form', title: 'Before', description: 'Tell me', html: '', floatingButton: true, questions: [question] },
      toggles: [{ kind: 'divider', label: 'Tone' }, { key: 'mood', label: 'Mood', kind: 'choice', options: ['calm', 'wild'], default: '1' }, { kind: 'group', label: 'More' },
        { key: 'note', label: 'Note', kind: 'text', lines: true, default: '' }, { kind: 'groupEnd' }, { kind: 'unread', text: '=raw=' }],
      togglePresets: [{ id: 'p1', name: 'Calm', values: { mood: '0' } }],
    },
  }));
  const [wall, face] = await saved(session, [new Uint8Array([137, 80, 78, 71, 1]), new Uint8Array([137, 80, 78, 71, 2])]);
  await session.store.create('asset', { name: 'wall', type: 'image/png', size: 5, file: wall!, use: 'background' }, { parent: f.character });
  const avatar = await session.store.create('avatar', { type: 'image/png', size: 5, thumb: '', file: face! }, { parent: f.character });
  if (!avatar.ok) throw new Error(avatar.error);
  try {
    const card = (await f.page.card())!;
    expect(card).toMatchObject({
      assets: [], backgrounds: [{ name: 'wall', type: 'image/png', saved: null }], avatar: { id: avatar.data.id, type: 'image/png' }, utility: true, backgroundHtml: '<b>sky</b>',
      loreSettings: { scanDepth: 3, tokenBudget: null, recursive: null, wholeWords: true }, translatorNote: 'Keep names', origin: { id: 'gone', name: 'Old Mira' }, modules: [module],
      onboarding: { on: true, mode: 'form', title: 'Before', description: 'Tell me', html: '', questions: [{ title: 'Name?', description: '', kind: 'text', variable: 'name', required: true, placeholder: 'Jin', options: [] }] },
      toggles: [{ key: 'mood', label: 'Mood', kind: 'choice', options: ['calm', 'wild'], value: '1', default: '1' }, { key: 'note', label: 'Note', kind: 'text', lines: true, value: '', default: '' }],
      layout: [{ kind: 'divider', label: 'Tone' }, { kind: 'toggle', key: 'mood' }, { kind: 'group', label: 'More' }, { kind: 'toggle', key: 'note' }, { kind: 'groupEnd' }],
      togglePresets: [{ name: 'Calm', values: { mood: '0' } }],
    });
    expect(await f.page.asset(card.backgrounds[0]!.id)).toEqual({ type: 'image/png', bytes: new Uint8Array([137, 80, 78, 71, 1]) });
    expect(await f.page.asset(avatar.data.id)).toEqual({ type: 'image/png', bytes: new Uint8Array([137, 80, 78, 71, 2]) });
    expect((await f.api.account()).loreSettings).toEqual({ scanDepth: expect.any(Number) as number, tokenBudget: expect.any(Number) as number, recursive: expect.any(Boolean) as boolean, wholeWords: expect.any(Boolean) as boolean });
  } finally { f.done(); }
}));

it('tells the prompt\'s own toggles and each module on: why, who made it, its background and pictures, which the chat reads', () => withTools(async (session, connect) => {
  const f = await opened(session, connect);
  const prompt = chatPrompt(session.store, session.store.get('chat', f.chat)!.value);
  if (prompt.kind !== 'prompt') throw new Error('fixture');
  await session.store.update('prompt', prompt.prompt.id, (current) => ({ ...current, toggles: [{ key: 'long', label: 'Long', kind: 'check', default: '1' }] }));
  const module = crypto.randomUUID();
  await createModule(session.store, 'Bell', module, null);
  await session.store.update('module', module, (current) => ({ ...current, description: 'Rings', namespace: 'bell', background: '<i>b</i>', madeBy: f.plugin }));
  await setModuleAlways(session.store, module, true);
  await setCharacterModule(session.store, f.character, module, true);
  const [ring] = await saved(session, [new Uint8Array([137, 80, 78, 71, 9])]);
  const asset = await session.store.create('asset', { name: 'ring', type: 'image/png', size: 5, file: ring! }, { parent: module });
  if (!asset.ok) throw new Error(asset.error);
  try {
    const setup = await f.page.setup();
    expect(setup.prompt).toEqual({ id: prompt.prompt.id, name: prompt.prompt.value.name, toggles: [{ key: 'long', label: 'Long', kind: 'check', value: '1', default: '1' }], layout: [{ kind: 'toggle', key: 'long' }], togglePresets: [] });
    expect(setup.modules).toEqual([
      expect.objectContaining({ id: f.plugin, assets: [], on: ['always'], madeBy: null }),
      { id: module, name: 'Bell', description: 'Rings', namespace: 'bell', regex: [], lua: [], toggles: [], layout: [], togglePresets: [], backgroundHtml: '<i>b</i>', assets: [{ id: asset.data.id, name: 'ring', type: 'image/png', saved: null }], on: ['always', 'character'], madeBy: f.plugin },
    ]);
    expect(await f.page.asset(asset.data.id)).toEqual({ type: 'image/png', bytes: new Uint8Array([137, 80, 78, 71, 9]) });
  } finally { f.done(); }
}));

it('tells profiles made empty apart from ones not made yet', () => withTools(async (session, connect) => {
  const f = await opened(session, connect);
  await importPortraits(session.store, f.plugin, []);
  try {
    expect(await f.page.portraits()).toEqual(expect.arrayContaining([{ owner: { kind: 'character', id: f.character }, portraits: [], made: false }, { owner: { kind: 'module', id: f.plugin }, portraits: [], made: true }]));
  } finally { f.done(); }
}));

it('lists every lorebook the chat reads with its folders in order, an empty one among them', () => withTools(async (session, connect) => {
  const f = await opened(session, connect);
  await edited(session, f.character, (current) => ({ ...current, loreFolders: [{ id: 'a', name: 'Places' }, { id: 'b', name: 'Empty' }] }));
  await session.store.update('chat', f.chat, (current) => ({ ...current, loreFolders: [{ id: 'c', name: 'Notes' }] }));
  try {
    expect(await f.page.loreFolders()).toEqual([
      { owner: { kind: 'character', id: f.character }, folders: ['Places', 'Empty'] }, { owner: { kind: 'chat', id: f.chat }, folders: ['Notes'] }, { owner: { kind: 'module', id: f.plugin }, folders: [] },
    ]);
  } finally { f.done(); }
}));

it('tells which entries fire for a prompt now, why, and where each went', () => withTools(async (session, connect) => {
  const f = await opened(session, connect);
  const entry = { secondaryKeys: [], enabled: true, selective: false, useRegex: false, caseSensitive: false, insertionOrder: 100, priority: null, position: null, folder: null };
  await session.store.create('lore', { ...entry, name: 'Sky', keys: [], content: 'The sky is red.', constant: true }, { parent: f.character });
  await session.store.create('lore', { ...entry, name: 'Greet', keys: ['hello'], content: 'Greetings matter.', constant: false }, { parent: f.character });
  await session.store.create('lore', { ...entry, name: 'Sea', keys: ['ocean'], content: 'The sea.', constant: false }, { parent: f.character });
  try {
    const fired = await f.page.loreFired();
    expect(fired).toHaveLength(2);
    expect(fired).toEqual(expect.arrayContaining([
      { name: 'Sky', owner: { kind: 'character', id: f.character }, why: { kind: 'always' }, fate: { kind: 'in' } },
      { name: 'Greet', owner: { kind: 'character', id: f.character }, why: { kind: 'keys', matched: [{ key: 'hello', of: 'keys', in: null }] }, fate: { kind: 'in' } },
    ]));
  } finally { f.done(); }
}));

it('rewrites every card field it reads, scripts in the places of those on, asking for the scripts apart', () => withTools(async (session, connect) => {
  const f = await opened(session, connect);
  const script = (id: string, name: string, off?: true) => ({ id, name, find: 'x', replace: 'y', stage: 'display' as const, flags: null, ...(off && { off }) });
  const lua = (id: string, name: string) => ({ id, kind: 'lua' as const, name, code: 'print(1)', on: 'start' as const, conditions: [], effects: [] });
  await edited(session, f.character, (current) => ({
    ...current, card: {
      ...current.card, regex: [script('r1', 'a'), script('r2', 'b', true), script('r3', 'c')], triggers: [lua('t1', 'one'), { ...lua('t2', 'block'), kind: 'blocks' as const }, lua('t3', 'three')],
      toggles: [{ kind: 'unread', text: '=raw=' }], togglePresets: [{ id: 'p1', name: 'Calm', values: { k: '0' } }], background: '<b>old</b>',
    },
  }));
  const written = (name: string) => ({ name, find: 'f', replace: 'r', stage: 'output' as const, flags: 'gi' });
  try {
    const asked = f.page.editCard({
      nickname: 'Mi', alternates: ['Hi again.'], systemPrompt: 'Be kind.', variables: [['hp', '9']], utility: true, translatorNote: 'Names stay.', backgroundHtml: '',
      scripts: [written('X'), written('Y'), written('Z')], lua: [{ name: 'L', code: 'print(2)' }],
      toggles: [{ kind: 'caption', label: 'Hi' }, { key: 'k', label: 'K', kind: 'check', default: '1' }], togglePresets: [{ name: 'Calm', values: { k: '1' } }, { name: 'New', values: {} }],
      loreSettings: { scanDepth: 4, tokenBudget: null, recursive: true, wholeWords: null },
      onboarding: { on: true, mode: 'form', title: 'T', description: '', html: '', questions: [{ title: 'Q', description: '', kind: 'single', variable: 'v', required: false, placeholder: '', options: [{ label: 'A', value: 'a' }] }] },
    });
    expect(await answered(session)).toEqual({ kind: 'card', name: 'Mira' });
    expect(await answered(session)).toEqual({ kind: 'scripts', name: 'Mira' });
    expect(await asked).toEqual({ ok: true });
    const { card, translatorNote } = session.store.get('character', f.character)!.value;
    expect(card.regex).toEqual([{ id: 'r1', ...written('X') }, script('r2', 'b', true), { id: 'r3', ...written('Y') }, { id: expect.any(String) as string, ...written('Z') }]);
    expect(card.triggers).toEqual([{ ...lua('t1', 'L'), code: 'print(2)' }, { ...lua('t2', 'block'), kind: 'blocks' }]);
    expect(card.toggles).toEqual([{ kind: 'caption', label: 'Hi' }, { key: 'k', label: 'K', kind: 'check', default: '1' }, { kind: 'unread', text: '=raw=' }]);
    expect(card.togglePresets).toEqual([{ id: 'p1', name: 'Calm', values: { k: '1' } }, { id: expect.any(String) as string, name: 'New', values: {} }]);
    expect(card).toMatchObject({ nickname: 'Mi', greetings: ['Hello.', 'Hi again.'], systemPrompt: 'Be kind.', variables: [['hp', '9']], utility: true, loreSettings: { scanDepth: 4, tokenBudget: null, recursive: true, fullWordMatching: null } });
    expect(card.background).toBeUndefined();
    expect(card.onboarding).toEqual({ enabled: true, mode: 'form', title: 'T', description: '', html: '', floatingButton: false, questions: [{ id: '0', title: 'Q', description: '', type: 'single', varName: 'v', required: false, placeholder: '', options: [{ label: 'A', value: 'a' }] }] });
    expect(translatorNote).toBe('Names stay.');
    expect(await f.page.editCard({ onboarding: null, translatorNote: '' })).toEqual({ ok: true });
    expect(session.store.get('character', f.character)!.value).not.toHaveProperty('translatorNote');
    await expect(f.page.editCard({ toggles: [{ key: 'k', label: 'A', kind: 'check', default: '0' }, { key: 'k', label: 'B', kind: 'text', default: '' }] })).rejects.toThrow('Two toggles share a key');
    await expect(f.page.editCard({ toggles: [{ key: 'c', label: 'C', kind: 'choice', options: ['a'], default: '1' }] })).rejects.toThrow('Invalid tool call');
  } finally { f.done(); }
}));

it("rewrites a 등장인물's card under that character's own answer", () => withTools(async (session, connect) => {
  const f = await opened(session, connect);
  const guest = await session.store.create('character', { card: blankCard('Noa'), folder: null, loreFolders: [] });
  if (!guest.ok) throw new Error(guest.error);
  try {
    await expect(f.page.editCard({ description: 'A pilot' }, guest.data.id)).rejects.toThrow('no 등장인물');
    await session.store.update('chat', f.chat, (current) => ({ ...current, cast: [guest.data.id] }));
    const asked = f.page.editCard({ description: 'A pilot' }, guest.data.id);
    expect(await answered(session)).toEqual({ kind: 'card', name: 'Noa' });
    expect(await asked).toEqual({ ok: true });
    expect(session.store.get('character', guest.data.id)!.value).toMatchObject({ cardWrites: true, card: { description: 'A pilot' } });
    expect(session.store.get('character', f.character)!.value.cardWrites).toBeUndefined();
  } finally { f.done(); }
}));

it("asks before a rewrite of the card's scripts under a card answer given, once, and never where the card's is no", () => withTools(async (session, connect) => {
  const f = await opened(session, connect);
  const lua = [{ name: 'L', code: 'print(2)' }];
  const triggers = () => session.store.get('character', f.character)!.value.card.triggers;
  try {
    await edited(session, f.character, (current) => ({ ...current, cardWrites: true }));
    expect(await f.page.editCard({ description: 'A pilot' })).toEqual({ ok: true });
    const refused = f.page.editCard({ lua });
    expect(await answered(session, 'no')).toEqual({ kind: 'scripts', name: 'Mira' });
    expect(await refused).toEqual({ ok: false, reason: 'not-allowed' });
    expect(session.store.get('character', f.character)!.value.scriptWrites).toBe(false);
    expect(triggers()).toEqual([]);
    expect(await f.page.editCard({ lua })).toEqual({ ok: false, reason: 'not-allowed' });
    await edited(session, f.character, (current) => ({ ...current, scriptWrites: undefined }));
    const allowed = f.page.editCard({ lua });
    expect(await answered(session)).toEqual({ kind: 'scripts', name: 'Mira' });
    expect(await allowed).toEqual({ ok: true });
    expect(await f.page.editCard({ lua: [{ name: 'M', code: 'print(3)' }] })).toEqual({ ok: true });
    expect(triggers().map(({ name }) => name)).toEqual(['M']);
    await edited(session, f.character, (current) => ({ ...current, cardWrites: false, scriptWrites: undefined }));
    expect(await f.page.editCard({ lua })).toEqual({ ok: false, reason: 'not-allowed' });
    expect(session.scriptInteractions.snapshot().questions).toEqual([]);
  } finally { f.done(); }
}));

it('files a written entry in the folder it names, making it where the lorebook has none, in a card and in the chat', () => withTools(async (session, connect) => {
  const f = await opened(session, connect);
  const entry = { name: 'Data', keys: [], text: 'x', always: false, on: true };
  const folderOf = (owner: string) => {
    const held = session.store.children('lore', owner).find(({ value }) => value.name === 'Data')!.value.folder;
    const folders = (session.store.get('character', owner) ?? session.store.get('chat', owner))!.value.loreFolders ?? [];
    return folders.find(({ id }) => id === held)?.name ?? null;
  };
  try {
    const asked = f.page.editCard({ lore: [{ ...entry, folder: 'Saves' }] });
    await answered(session);
    expect(await asked).toEqual({ ok: true });
    expect(folderOf(f.character)).toBe('Saves');
    expect(await f.page.editCard({ lore: [{ ...entry, text: 'y' }] })).toEqual({ ok: true });
    expect(folderOf(f.character)).toBe('Saves');
    expect(await f.page.editCard({ lore: [{ ...entry, folder: null }] })).toEqual({ ok: true });
    expect(folderOf(f.character)).toBeNull();
    expect(session.store.get('character', f.character)!.value.loreFolders.map(({ name }) => name)).toEqual(['Saves']);
    f.page.writeLore({ ...entry, folder: 'Notes' });
    await vi.waitFor(() => expect(session.store.children('lore', f.chat)).toHaveLength(1));
    expect(folderOf(f.chat)).toBe('Notes');
    await expect(f.page.editCard({ lore: [{ ...entry, folder: ' ' }] })).rejects.toThrow('Invalid tool call');
  } finally { f.done(); }
}));

it('writes the profiles of a module it made under its grant to make modules, and of none another made', () => withTools(async (session, connect) => {
  const f = await opened(session, connect);
  const made = crypto.randomUUID();
  const other = crypto.randomUUID();
  for (const [id, by] of [[made, f.plugin], [other, 'someone']] as const) {
    await createModule(session.store, id, id, null);
    await session.store.update('module', id, (current) => ({ ...current, madeBy: by }));
    await setModuleAlways(session.store, id, true);
  }
  await setGrant(session.store, f.plugin, 'modules', true);
  const portrait = { name: 'Bell', aliases: [], look: 'bell', outfits: [], artist: '' };
  try {
    expect(await f.page.editPortraits([portrait], made)).toEqual({ ok: true, kept: [] });
    expect(session.store.get('likeness', likenessId(made))!.value.portraits).toEqual([{ ...portrait, source: 'tool' }]);
    await expect(f.page.editPortraits([portrait], other)).rejects.toThrow('no 등장인물');
    await setGrant(session.store, f.plugin, 'modules', false);
    expect(await f.page.editPortraits([portrait], made)).toEqual({ ok: false, reason: 'not-allowed' });
  } finally { f.done(); }
}));

it('refuses profiles past what one owner saves in, by name', () => withTools(async (session, connect) => {
  const f = await opened(session, connect);
  const noise = Array.from({ length: 2_000_000 }, () => String.fromCharCode(33 + Math.floor(Math.random() * 90))).join('');
  try {
    const asked = f.page.editPortraits([{ name: 'Mira', aliases: [], look: noise, outfits: [], artist: '' }]);
    await answered(session);
    expect(await asked).toEqual({ ok: false, reason: 'too-large' });
  } finally { f.done(); }
}));

it('sends a model call more pictures than six, and names the most past it', () => withTools(async (session, connect) => {
  let answer: Hazelle.ModelAnswer | null = null;
  let refused = '';
  const f = await opened(session, connect, (api) => api.on('prompt', async (chat) => {
    answer = await chat.model('aux', [{ role: 'user', content: 'look', pictures: Array.from({ length: 12 }, () => PICTURE) }]);
    refused = await chat.model('aux', [{ role: 'user', content: 'look', pictures: Array.from({ length: LIMITS.modelPictures.value + 1 }, () => PICTURE) }]).then(() => '', (error: Error) => error.message);
    return null;
  }));
  try {
    const context = session.scriptPages.pageContext(f.chat, f.plugin)!;
    const model = vi.fn<ToolReach['model']>(() => Promise.resolve({ success: true, result: 'Twelve.', receipt: { id: 'r1', connection: 'c1', source: 'OpenRouter', model: 'm1', modelName: 'Model One', state: 'done', cut: null, error: null, finishReason: 'stop', usage: null, cost: null, replyId: null, firstTextMs: null, totalMs: 900, cache: null } }));
    await f.host.run(f.chat, f.tool(), context.scope, { kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } }, { ...context.host, model });
    expect(model.mock.calls[0]![1][0]!.pictures).toHaveLength(12);
    expect(answer).toMatchObject({ ok: true, text: 'Twelve.' });
    expect(refused).toBe('101 pictures in one call: it takes at most 100');
  } finally { f.done(); }
}));
