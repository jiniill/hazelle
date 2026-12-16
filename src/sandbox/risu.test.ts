import { existsSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { RISU_MAPPED } from '../tool-api/risu-methods';
import type { pageLayer } from './layer';
import { installRisu, risuScript } from './risu';

type Handler = (...args: never[]) => unknown;
// What a message tells beside its text, the same for every message here.
const plain = () => ({ calls: [], edited: false, versions: 1, shown: 0, bookmark: null, badge: null });
const called = (): Hazelle.MessageCall => ({
  model: 'm1', name: 'Model One', input: null, cached: null, output: null, cost: null, ms: 900, connection: 'OpenRouter', firstMs: null, cacheWrite: null, reasoning: null, tries: null, discount: null, pdf: false,
  state: 'done', cut: null, finish: null, error: null, toolsRefused: false,
});
const translated = (text: string, sent: boolean) => ({ text, sent, language: sent ? 'English' : null, cut: false, outdated: false, of: 'shown' as const });

function fakeApi({ open = true } = {}) {
  const handlers = new Map<string, Handler>();
  const storage = new Map<string, Hazelle.Json | Hazelle.Binary>();
  const menus: { id: string; label: string }[][] = [];
  const missing: string[] = [];
  const edits: [number, string][] = [];
  const added: [Hazelle.Role, string][] = [];
  const cut: number[] = [];
  const data = new Map<string, Hazelle.Json>();
  const said: string[] = [];
  const tones: string[] = [];
  const lore: Omit<Hazelle.LoreEntry, 'owner'>[] = [];
  const variables: [string, string][] = [];
  const held = new Map([['door', 'shut']]);
  const removed: string[] = [];
  const messages: Hazelle.Message[] = [
    { index: 0, id: 'm0', version: 'v0', role: 'user', text: 'hello', raw: 'hello', time: 1, translation: translated('안녕', true), ...plain() },
    { index: 1, id: 'm1', version: 'v1', role: 'char', text: 'hi there', raw: '<b>hi there</b>', time: 2, translation: translated('반가워', false), ...plain() },
  ];
  const card: Hazelle.Card = {
    id: 'character-1', name: 'Mira', nickname: 'Mi', description: 'A sailor', personality: 'calm', scenario: 'harbor', greeting: null, alternates: ['Ahoy again.'], exampleDialogue: 'Mira: Aye.', additionalText: '', systemPrompt: '', postHistoryInstructions: '',
    creatorNotes: '', creator: 'Ren', version: '2', tags: ['sea'], variables: [], scripts: [{ name: 'wave', find: '~', replace: '🌊', stage: 'display', flags: null }], lua: [], toggles: [],
    assets: [{ id: 'asset-1', name: 'smile', type: 'image/webp', saved: null }, { id: 'asset-2', name: 'made.png', type: 'image/png', saved: 'b'.repeat(64) }],
    layout: [], togglePresets: [], backgroundHtml: null, backgrounds: [], avatar: null, utility: false, loreSettings: { scanDepth: null, tokenBudget: null, recursive: null, wholeWords: null },
    onboarding: null, translatorNote: '', origin: null, modules: [],
  };
  const lorebook: Hazelle.LoreEntry[] = [
    { name: 'Port', keys: ['port', 'dock'], text: 'The port.', always: false, on: true, secondaryKeys: [], selective: false, regex: false, caseSensitive: false, order: 100, priority: null, position: null, folder: null, owner: { kind: 'character', id: 'character-1' } },
    { name: 'Weather', keys: [], text: 'Rain.', always: true, on: true, secondaryKeys: [], selective: false, regex: false, caseSensitive: false, order: 100, priority: null, position: null, folder: null, owner: { kind: 'chat', id: 'chat-1' } },
    { name: 'Ships', keys: ['ship'], text: 'Many ships.', always: false, on: false, secondaryKeys: [], selective: false, regex: false, caseSensitive: false, order: 100, priority: null, position: null, folder: null, owner: { kind: 'module', id: 'module-1' } },
  ];
  const account: Hazelle.Account = {
    personas: [{ id: 'p0', name: 'Jin', alias: null, description: 'A reader', picture: null, current: true, modules: [] }, { id: 'p1', name: 'Rook', alias: null, description: 'A sailor too', picture: 'data:image/webp;base64,UklG', current: false, modules: [] }],
    characters: [{ id: 'character-1', name: 'Mira', alias: null, picture: null, persona: null }],
    shelf: { folders: [{ id: 'folder-1', name: 'Sea', folders: [{ id: 'folder-2', name: 'Deep', folders: [], characters: [] }], characters: ['character-1'] }], loose: [] },
    plugins: [
      { id: 'module-1', name: 'harbor', displayName: 'Harbor', version: '1.2', description: '', author: '', always: true, on: { prompts: [], characters: [], personas: [] }, risu: true, talks: ['test'] },
      { id: 'module-2', name: 'tally', displayName: 'Tally', version: '', description: '', author: '', always: false, on: { prompts: [], characters: [], personas: [] }, risu: false, talks: [] },
    ],
    loreSettings: { scanDepth: 5, tokenBudget: 4000, recursive: false, wholeWords: false },
    personaShelf: { folders: [], loose: ['p0', 'p1'] },
  };
  const setup: Hazelle.Setup = { illustrate: { auto: false, note: '', pov: false, comic: false, model: null, characters: null, ladder: [], spend: false, picture: { size: 'normal', steps: null, scale: null, rescale: null, sampler: null, seed: null }, sizes: { normal: { portrait: { width: 832, height: 1216 }, landscape: { width: 1216, height: 832 }, square: { width: 1024, height: 1024 } }, large: { portrait: { width: 1024, height: 1536 }, landscape: { width: 1536, height: 1024 }, square: { width: 1472, height: 1472 } } }, prompt: null }, persona: 'p1', limits: { context: 8000, reply: null }, models: {}, roles: { main: null, aux: null, translate: null, embed: null, decide: null, image: null, speech: null, own: {} }, modules: [{ id: 'module-1', name: 'Harbor', regex: [{ name: 'bold', find: '\\*(.+?)\\*', replace: '<b>$1</b>', stage: 'display', flags: null }], lua: [], toggles: [], layout: [], togglePresets: [], backgroundHtml: null, description: '', namespace: null, assets: [], on: ['always'], madeBy: null }],
    prompt: null, authorNote: '', features: { translate: true, illustrate: true, speech: false, memory: true, mascot: false, preread: false, agents: true, status: true }, webSearch: false,
    translate: { replies: false, input: false, reverse: false, original: false, beforeDisplay: false, replyLanguage: 'Korean', inputLanguage: 'English', note: '' },
    speech: { auto: false, parts: null, original: false, language: null, voice: null, narrator: null, speakers: [] }, character: null, memory: { on: true, budget: 25000, window: 24000, batch: 12000, own: false } };
  const settings: Hazelle.Settings = { image_base: 'none' };
  const model = vi.fn<Hazelle.Chat['model']>(async () => ({ ok: true, text: 'made', calls: [] }));
  const send = vi.fn<Hazelle.Chat['send']>(async () => ({ ok: true }));
  const editCard = vi.fn<Hazelle.Chat['editCard']>(async () => ({ ok: true }));
  const drawn = (at: Hazelle.At | null) => (at === null ? { html: '<i>welcome</i>', css: '.b { color: red; }', text: 'welcome', translation: null } : at.id === 'm1' ? { html: '<b>hi there</b>', css: '.b { color: red; }', text: 'hi there', translation: null } : null);
  const rendered = vi.fn<Hazelle.Chat['rendered']>(async (at) => drawn(at));
  const look = vi.fn<Hazelle.Frame['look']>(async () => null);
  const place = vi.fn<Hazelle.Frame['place']>(async () => [1, 2, 3, 4]);
  const room = vi.fn<Hazelle.Frame['room']>(async () => {});
  const chats = vi.fn<Hazelle.Api['chats']>(async () => null);
  const read = vi.fn<Hazelle.Api['read']>();
  const requests = vi.fn<Hazelle.Chat['requests']>(async () => null);
  // null: the plugin is not let make modules.
  const made: { list: Hazelle.MadeModule[] | null } = { list: null };
  const saveModule = vi.fn<Hazelle.Api['saveModule']>(async (file, pictures = []) => {
    const id = `made-${String(file.id)}`;
    const always = made.list!.some((each) => each.id === id && each.always);
    made.list = [...made.list!.filter((each) => each.id !== id), { id, always, file, assets: pictures.map(({ name, saved }) => ({ id: `asset-${name}`, name, type: 'image/png', saved })) }];
    return id;
  });
  const setModuleAlways = vi.fn<Hazelle.Api['setModuleAlways']>(async (id, on) => { made.list = made.list!.map((each) => (each.id === id ? { ...each, always: on } : each)); });
  const functions = vi.fn<Hazelle.Frame['functions']>(async () => {});
  const posted = vi.fn<Hazelle.Frame['tell']>(async () => {});
  const screen = vi.fn<Hazelle.Frame['rendered']>(async (_chat, at) => {
    const rows = at.map(drawn);
    return { css: rows.find((row) => row !== null)?.css ?? '', rows: rows.map((row) => row && { html: row.html, text: row.text, translation: row.translation }) };
  });
  const chat = {
    id: 'chat-1', character: { name: 'Mira', description: 'A sailor' }, persona: null, length: messages.length,
    messages: async () => messages, greeting: async () => null, card: async () => card, lorebook: async () => lorebook, setup: async () => setup,
    edit: (index: number, text: string) => { edits.push([index, text]); }, add: (role: Hazelle.Role, text: string) => { added.push([role, text]); }, remove: (index: number) => { cut.push(index); },
    data: { get: async (key: string) => data.get(key), set: (key: string, value: Hazelle.Json) => { data.set(key, value); } },
    writeLore: (entry: Omit<Hazelle.LoreEntry, 'owner'>) => { lore.push(entry); },
    variables: { set: (name: string, value: string) => { variables.push([name, value]); }, entries: async () => [...held], delete: (name: string) => { removed.push(name); } },
    model, send, editCard, requests, say: (text: string, tone = 'normal') => { said.push(text); tones.push(tone); },
    rendered,
  } as unknown as Hazelle.Chat;
  const store = {
    get: async (key: string) => storage.get(key), set: async (key: string, value: Hazelle.Json | Hazelle.Binary) => { storage.set(key, structuredClone(value)); },
    delete: async (key: string) => { storage.delete(key); }, keys: async () => [...storage.keys()], onChange: () => () => {},
  };
  const api = {
    api: 1, tool: { name: 'test', author: 'jin', displayName: 'Test', version: '1' }, context: 'frame',
    on: (event: string, handler: Handler) => { handlers.set(event, handler); },
    storage: store,
    settings: async () => settings, setSetting: async (key: string, value: string | number | boolean) => { settings[key] = value; }, account: async () => account, chats, read, modules: async () => made.list, saveModule, setModuleAlways, post: () => {}, page: null,
    frame: { storage: store, request: (from: Hazelle.Chat, url: string, init: Hazelle.FetchInit) => from.fetch(url, init), chat: async () => (open ? chat : null), show: vi.fn(), hide: vi.fn(), menu: (items: { id: string; label: string }[]) => { menus.push(items); }, missing: (name: string) => { missing.push(name); }, functions, tell: posted, heard: (listener: typeof layer.heard) => { layer.heard = listener; }, layer: vi.fn(), missed: vi.fn(), place, composer: async (id: string) => (id === 'chat-1' ? [1, 3, 3, 4] as Hazelle.LayerBox : null), pressed: (listener: typeof layer.press) => { layer.press = listener; }, layered: (listener: typeof layer.word) => { layer.word = listener; }, rendered: screen, redrawn: (listener: () => void) => { layer.redrawn = listener; }, look, room, roomed: (listener: typeof layer.told) => { layer.told = listener; } },
  } as unknown as Hazelle.Api;
  // The plugin's layer with no page under it: body alone is in it, a row alone in its chat's screen, and what is made
  // there is another stand-in.
  const layer = {
    word: (() => {}) as (on: boolean, theme: 'dark' | 'light') => void, press: (() => {}) as (press: Hazelle.LayerPress) => void, pressed: vi.fn(), redrawn: (() => {}) as () => void, heard: (() => {}) as (from: string, channel: string, data: Hazelle.Json) => void, lay: vi.fn(), close: vi.fn(), body: { nodeName: async () => 'DIV' }, row: { nodeName: async () => 'DIV' },
    told: (() => {}) as (rooms: { row: string | null; box: Hazelle.LayerBox }[]) => void, roomed: vi.fn(),
    show: vi.fn(), panel: vi.fn(), wear: vi.fn(), watcher: { observe: async () => {}, disconnect: async () => {} }, observer: vi.fn(() => layer.watcher),
    gap: null as Parameters<typeof pageLayer>[3] | null, placed: null as Parameters<typeof pageLayer>[4] | null, composer: null as Parameters<typeof pageLayer>[5] | null, ask: null as Parameters<typeof pageLayer>[6] | null,
    of: ((list: (items: unknown[]) => unknown, _report: unknown, _missed: unknown, gap: Parameters<typeof pageLayer>[3], placed: Parameters<typeof pageLayer>[4], composer: Parameters<typeof pageLayer>[5], ask: Parameters<typeof pageLayer>[6]) => {
      Object.assign(layer, { gap, placed, composer, ask });
      return {
        document: {
          querySelector: async (selector: string) => (selector === 'body' ? layer.body : null), querySelectorAll: async () => list([layer.body]), createElement: async () => standIn(),
          addEventListener: async () => 'listener', removeEventListener: async () => {},
        },
        screen: { show: layer.show, querySelector: () => layer.row, querySelectorAll: () => [layer.row] },
        observer: layer.observer, lay: layer.lay, panel: layer.panel, wear: layer.wear, pressed: layer.pressed, roomed: layer.roomed, close: layer.close,
      };
    }) as unknown as typeof pageLayer,
  };
  const fire = (event: string, ...args: unknown[]) => (handlers.get(event) as (...args: unknown[]) => unknown)(...args);
  return { api, chat, card, layer, handlers, storage, menus, functions, posted, missing, edits, added, said, tones, lore, variables, held, removed, cut, data, model, send, editCard, rendered, screen, look, place, room, chats, read, requests, made, saveModule, setModuleAlways, settings, fire };
}
const install = (fake: ReturnType<typeof fakeApi>, scope: Record<string, unknown> = {}) => {
  installRisu(fake.api, scope, fake.layer.of);
  return scope as Record<string, unknown> & { Risuai: Record<string, (...args: never[]) => Promise<unknown>> & Record<string, Record<string, (...args: never[]) => Promise<unknown>>> };
};

describe('the Risu adapter', () => {
  it('names the open chat by stable indices that getChatFromIndex answers with its messages as written, and nothing else', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const characterIndex = await Risuai.getCurrentCharacterIndex!() as number;
    const chatIndex = await Risuai.getCurrentChatIndex!() as number;
    expect((await Risuai.getDatabase!(['characters'] as never) as { characters: { chaId: string }[] }).characters[characterIndex]?.chaId).toBe('character-1');
    expect(await Risuai.getChatFromIndex!(characterIndex as never, chatIndex as never)).toEqual({
      id: 'chat-1', message: [{ role: 'user', data: 'hello', time: 1, chatId: 'm0' }, { role: 'char', data: '<b>hi there</b>', time: 2, chatId: 'm1' }],
      localLore: [{ comment: 'Weather', key: '', content: 'Rain.', alwaysActive: true, secondkey: '', insertorder: 100, selective: false, useRegex: false, mode: 'normal', disabled: false }], scriptstate: { $door: 'shut' },
    });
    expect(await Risuai.getChatFromIndex!(characterIndex as never, (chatIndex + 1) as never)).toBeNull();
    await Risuai.setChatToIndex!(characterIndex as never, chatIndex as never, { message: [{ role: 'user', data: 'edited' }, { role: 'char', data: '<b>hi there</b>' }, { role: 'user', data: 'more' }] } as never);
    expect(fake.edits).toEqual([[0, 'edited']]);
    expect(fake.added).toEqual([['user', 'more']]);
    expect(await Risuai.getCharacter!()).toMatchObject({ chaId: 'character-1', name: 'Mira', desc: 'A sailor', firstMessage: '', exampleMessage: 'Mira: Aye.', additionalData: { creator: 'Ren', character_version: '2' }, type: 'character', globalLore: [{ key: 'port, dock', content: 'The port.' }] });

    const closed = install(fakeApi({ open: false })).Risuai;
    expect(await closed.getCurrentChatIndex!()).toBe(-1);
    expect(await closed.getChatFromIndex!(-1 as never, -1 as never)).toBeNull();
    expect(await closed.getCharacter!()).toBeNull();
  });

  it('removes the messages a plugin was handed and left out, keeps one that landed since, and refuses a shorter list it has no record of', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const at = [await Risuai.getCurrentCharacterIndex!(), await Risuai.getCurrentChatIndex!()] as never[];
    const chat = await Risuai.getChatFromIndex!(...at) as { message: { role: string; data: string; chatId?: string }[] };
    await expect(Risuai.setChatToIndex!(...at, { ...chat, message: [{ role: 'char', data: '<b>hi there</b>' }] } as never)).rejects.toThrow('cannot remove messages it cannot tell apart');
    await expect(Risuai.setChatToIndex!(...at, { message: [] } as never)).rejects.toThrow('cannot remove messages it cannot tell apart');
    await Risuai.setChatToIndex!(...at, { ...chat, message: [chat.message[1]!, chat.message[0]!] } as never);
    expect([fake.cut, fake.edits, fake.added]).toEqual([[], [[0, '<b>hi there</b>'], [1, 'hello']], []]);
    fake.edits.length = 0;
    (await fake.chat.messages()).push({ index: 2, id: 'm2', version: 'v2', role: 'user', text: 'since', raw: 'since', time: 3, translation: null, ...plain() });
    chat.message.splice(0, 1);
    chat.message[0]!.data = 'kept';
    for (let again = 0; again < 2; again++) await Risuai.setChatToIndex!(...at, chat as never);
    expect([fake.cut, fake.edits.slice(0, 1), fake.added]).toEqual([[0], [[1, 'kept']], []]);
    const held = await Risuai.getCharacter!() as { chatPage: number; chats: { message: unknown[] }[] };
    (await fake.chat.messages()).push({ index: 3, id: 'm3', version: 'v3', role: 'char', text: 'later', raw: 'later', time: 4, translation: null, ...plain() });
    held.chats[held.chatPage]!.message = [];
    await Risuai.setCharacter!(held as never);
    expect(fake.cut).toEqual([0, 0, 1, 2]);
  });

  it('reads a message the plugin wrote with the time it was written with, until another text replaces it', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const at = [await Risuai.getCurrentCharacterIndex!(), await Risuai.getCurrentChatIndex!()] as never[];
    const chat = await Risuai.getChatFromIndex!(...at) as { message: { role: string; data: string; time: number; chatId: string }[] };
    chat.message[1]!.data = 'hi <img>';
    await Risuai.setChatToIndex!(...at, chat as never);
    const held = (await fake.chat.messages())[1]!;
    Object.assign(held, { version: 'v1b', raw: 'hi <img>', text: 'hi', time: 99 });
    expect((await Risuai.getChatFromIndex!(...at) as typeof chat).message).toEqual(chat.message);
    Object.assign(held, { version: 'v1c', raw: 'rerolled', text: 'rerolled', time: 100 });
    expect((await Risuai.getChatFromIndex!(...at) as typeof chat).message[1]).toEqual({ role: 'char', data: 'rerolled', time: 100, chatId: 'm1' });
  });

  it('keeps what a plugin wrote on a message and on the chat\'s lorebook with the chat, and tells 점검 of a field on a message it adds', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const at = [await Risuai.getCurrentCharacterIndex!(), await Risuai.getCurrentChatIndex!()] as never[];
    const chat = await Risuai.getChatFromIndex!(...at) as { message: Record<string, unknown>[]; localLore: Record<string, unknown>[] };
    const pinned = { ...chat.message[1]!, isComment: true };
    const weather = { ...chat.localLore[0]!, id: 'w-1', mode: 'constant' };
    await Risuai.setChatToIndex!(...at, { ...chat, message: [chat.message[0], pinned, { role: 'char', data: 'new', srPin: 1 }], localLore: [weather] } as never);
    expect([fake.edits, fake.lore, fake.added]).toEqual([[], [], [['char', 'new']]]);
    expect(fake.missing).toEqual(['setChatToIndex:message.srPin']);
    // Another frame of the plugin's reads them too: they are stored with the chat.
    const again = await install(fake).Risuai.getChatFromIndex!(...at) as typeof chat;
    expect([again.message[1], again.localLore[0]]).toEqual([pinned, weather]);
  });

  it('reads a character\'s lorebook entry as the plugin wrote it, with the fields Hazelle has no place for, and as Hazelle holds it once it changed', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    type Held = { globalLore: Record<string, unknown>[] };
    const held = await Risuai.getCharacter!() as unknown as Held;
    const last = async (risu = Risuai) => (await risu.getCharacter!() as unknown as Held).globalLore.at(-1)!;
    // Asset Maid: its data entry, found by its id when it reads back what it saved.
    const data = { id: 'asset-maid:data', key: 'a,b', secondkey: '', insertorder: 0, comment: '__DATA__', content: '@@dont_activate {}', mode: 'normal', alwaysActive: false, selective: false };
    await Risuai.setCharacter!({ ...held, globalLore: [...held.globalLore, data] } as never);
    const entry: Hazelle.LoreEntry = { name: '__DATA__', keys: ['a', 'b'], text: '@@dont_activate {}', always: false, on: true, secondaryKeys: [], selective: false, regex: false, caseSensitive: false, order: 0, priority: null, position: null, folder: null, owner: { kind: 'character', id: 'character-1' } };
    (await fake.chat.lorebook()).push(entry);
    expect(JSON.stringify(await last())).toBe(JSON.stringify(data));
    expect((await Risuai.getCurrentLorebookEntries!() as unknown as Held['globalLore']).filter(({ id }) => id !== undefined)).toEqual([data]);
    // Handed back as read it is no write, and a change to a field Hazelle has no place for asks the card nothing.
    await Risuai.setCharacter!(await Risuai.getCharacter!() as never);
    await Risuai.setCharacter!({ ...held, globalLore: [...held.globalLore, { ...data, id: 'moved' }] } as never);
    expect(fake.editCard).toHaveBeenCalledTimes(1);
    Object.assign(entry, { keys: ['c'], text: 'edited', on: false });
    expect(await last(install(fake).Risuai)).toEqual({ ...data, id: 'moved', key: 'c', content: 'edited', disabled: true });
  });

  it('keeps a plugin\'s own keys with the chat, hands them back, and drops one it removed from the chat it was handed', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const at = [await Risuai.getCurrentCharacterIndex!(), await Risuai.getCurrentChatIndex!()] as never[];
    const chat = await Risuai.getChatFromIndex!(...at) as Record<string, unknown>;
    await Risuai.setChatToIndex!(...at, { ...chat, wikiScope: 'w1', seen: { turn: 2 }, name: 'Run', broken: undefined } as never);
    expect(fake.data.get('risu:chat')).toEqual({ wikiScope: 'w1', seen: { turn: 2 } });
    expect(fake.missing).toEqual(['setChatToIndex:name', 'setChatToIndex:broken']);
    await Risuai.setChatToIndex!(...at, { message: (chat.message as unknown[]), note: 'x' } as never);
    const held = await Risuai.getCharacter!() as { chatPage: number; chats: Record<string, unknown>[] };
    expect(held.chats[held.chatPage]).toMatchObject({ id: 'chat-1', wikiScope: 'w1', seen: { turn: 2 } });
    delete held.chats[held.chatPage]!.seen;
    await Risuai.setCharacter!(held as never);
    expect(fake.data.get('risu:chat')).toEqual({ wikiScope: 'w1' });
  });

  it('writes back the localLore it changed and scriptstate\'s variables, and tells 점검 of what it cannot write', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const at = [await Risuai.getCurrentCharacterIndex!(), await Risuai.getCurrentChatIndex!()] as never[];
    const chat = await Risuai.getChatFromIndex!(...at) as { localLore: Record<string, unknown>[]; scriptstate: Record<string, unknown> };
    const save = { key: '', comment: 'save', content: '{"turn":1}', mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, useRegex: false };
    await Risuai.setChatToIndex!(...at, { ...chat, name: 'Run', scriptstate: { ...chat.scriptstate, $sh_Player_Name: 'Jin', $sh_Turn: 2, plain: 'x' }, localLore: [...chat.localLore, save] } as never);
    expect(fake.lore).toEqual([{ name: 'save', keys: [], text: '{"turn":1}', always: false, on: true, secondaryKeys: [], selective: false, regex: false, order: 100 }]);
    expect(fake.variables).toEqual([['sh_Player_Name', 'Jin'], ['sh_Turn', '2']]);
    expect(fake.missing).toEqual(['setChatToIndex:name', 'setChatToIndex:scriptstate.plain']);
    await Risuai.setChatToIndex!(...at, { ...chat, localLore: [], scriptstate: {} } as never);
    expect(fake.missing.slice(2)).toEqual(['setChatToIndex:scriptstate.remove', 'setChatToIndex:localLore.remove']);
    expect([fake.variables.length, fake.removed]).toEqual([2, []]);
  });

  it('writes the variables a plugin changed in its character\'s chat, leaving one the bot\'s scripts changed since it read them, and unsets one it removed', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const held = await Risuai.getCharacter!() as { chatPage: number; chats: { scriptstate: Record<string, unknown> }[] };
    fake.held.set('door', 'open');
    held.chats[held.chatPage]!.scriptstate.$bell = 'rung';
    await Risuai.setCharacter!(held as never);
    expect(fake.variables).toEqual([['bell', 'rung']]);
    delete held.chats[held.chatPage]!.scriptstate.$door;
    for (let at = 0; at < 2; at++) await Risuai.setCharacter!(held as never);
    expect(fake.variables).toEqual([['bell', 'rung']]);
    expect(fake.removed).toEqual(['door']);
    expect(fake.missing).toEqual([]);
    expect(fake.editCard).not.toHaveBeenCalled();
  });

  it('acts on a turn stage\'s chat while its handlers run, and on the frame\'s own once it ends', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const turn: [string, string][] = [];
    const stage = { ...fake.chat, messages: async () => (await fake.chat.messages()).slice(0, 1), variables: { set: (name: string, value: string) => { turn.push([name, value]); }, entries: async () => [['door', 'ajar']] } } as unknown as Hazelle.Chat;
    const write = async (value: string) => {
      const held = await Risuai.getCharacter!() as { chatPage: number; chats: { scriptstate: Record<string, unknown> }[] };
      const state = held.chats[held.chatPage]!.scriptstate;
      state.$seen = `${String(state.$door)} ${value}`;
      await Risuai.setCharacter!(held as never);
    };
    await Risuai.addRisuScriptHandler!('input' as never, (async (text: string) => { await write(text); return text; }) as never);
    expect(await fake.fire('sending', stage, 'hi')).toBe('hi');
    await write('after');
    expect(turn).toEqual([['seen', 'ajar hi']]);
    expect(fake.variables).toEqual([['seen', 'shut after']]);
    expect([fake.edits, fake.added]).toEqual([[], []]);
  });

  it('writes only the character\'s fields that changed, skips a refused write as Risu does, and tells a key it cannot write', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const held = await Risuai.getCharacter!() as Record<string, unknown>;
    await Risuai.setCharacter!(held as never);
    expect(fake.editCard).not.toHaveBeenCalled();
    await Risuai.setCharacter!({ ...held, desc: 'A captain', firstMessage: 'Ahoy', customscript: [], emotionImages: [] } as never);
    expect(fake.editCard).toHaveBeenCalledWith({ description: 'A captain', greeting: 'Ahoy' });
    expect(fake.missing).toEqual(['setCharacter:customscript', 'setCharacter:emotionImages']);
    fake.editCard.mockResolvedValueOnce({ ok: false, reason: 'not-allowed' });
    await expect(Risuai.setChar!({ ...held, name: 'Mia' } as never)).resolves.toBeUndefined();
    fake.editCard.mockResolvedValueOnce({ ok: false, reason: 'failed' });
    await expect(Risuai.setCharacterToIndex!(0 as never, { ...held, tags: ['sea', 'ship'] } as never)).rejects.toThrow("Risu API 'setCharacterToIndex' failed in Hazelle: failed");
    await expect(Risuai.setCharacterToIndex!(1 as never, held as never)).rejects.toThrow('reaches only the open chat\'s character');
  });

  it('reads the character\'s nickname, later greetings, scripts and assets, and adds to its lorebook and assets what a write adds or changes', async () => {
    const fake = fakeApi();
    const asset = vi.fn(async (id: string) => (id === 'asset-1' ? { type: 'image/webp', bytes: new Uint8Array([82, 73]) } : null));
    Object.assign(fake.chat, { asset });
    const { Risuai } = install(fake);
    const saved = `assets/${'b'.repeat(64)}.png`;
    const held = await Risuai.getCharacter!() as unknown as { globalLore: Record<string, unknown>[]; additionalAssets: string[][] };
    expect(held).toMatchObject({
      nickname: 'Mi', alternateGreetings: ['Ahoy again.'], customscript: [{ comment: 'wave', in: '~', out: '🌊', type: 'editdisplay' }],
      additionalAssets: [['smile', 'assets/asset-1.webp', 'webp'], ['made.png', saved, 'png']],
    });
    expect(await Risuai.readImage!('assets/asset-1.webp' as never)).toEqual(new Uint8Array([82, 73]));
    expect(await Risuai.readImage!('assets/gone.webp' as never)).toBeNull();
    // Omni Nexus: its data entry by comment, and a saved picture under a name, each read back after.
    const made = `assets/${'c'.repeat(64)}.png`;
    await Risuai.setCharacter!({
      ...held,
      globalLore: [...held.globalLore, { comment: 'omni.nexus.data.global', key: '', secondkey: '', alwaysActive: false, selective: false, mode: 'normal', insertorder: 0, content: '{"version":1}' }],
      additionalAssets: [...held.additionalAssets, ['new.webp', made, 'webp']],
    } as never);
    expect(fake.editCard).toHaveBeenLastCalledWith({
      lore: [{ name: 'omni.nexus.data.global', keys: [], text: '{"version":1}', always: false, on: true, secondaryKeys: [], selective: false, order: 0 }],
      assets: [{ name: 'new.webp', saved: 'c'.repeat(64) }],
    });
    expect(fake.missing).toEqual([]);
    // One left out stays, and a path saveAsset never answered joins nothing: each told to 점검.
    await Risuai.setCharacter!({ ...held, globalLore: [], additionalAssets: [held.additionalAssets[1], ['web', 'https://example.com/a.png', 'png']] } as never);
    expect(fake.editCard).toHaveBeenCalledTimes(1);
    expect(fake.missing).toEqual(['setCharacter:globalLore.remove', 'setCharacter:additionalAssets.remove', 'setCharacter:additionalAssets.path']);
  });

  it('adds to a character lorebook that repeats names without writing its other entries, keeps keys it did not touch, and refuses a name that names no one entry', async () => {
    const fake = fakeApi();
    const owner = { kind: 'character', id: 'character-1' } as const;
    const entry = { always: false, on: true, secondaryKeys: [], selective: false, regex: false, caseSensitive: false, order: 100, priority: null, position: null, folder: null, owner };
    Object.assign(fake.chat, { lorebook: async () => [{ ...entry, name: '', keys: ['a'], text: 'one' }, { ...entry, name: '', keys: ['b'], text: 'two' }, { ...entry, name: 'Regex', keys: ['/a,b/', ' padded'], text: 'three' }] });
    const { Risuai } = install(fake);
    const held = await Risuai.getCharacter!() as unknown as { globalLore: Record<string, unknown>[] };
    const write = (globalLore: Record<string, unknown>[]) => Risuai.setCharacter!({ ...held, globalLore } as never);
    await write([...structuredClone(held.globalLore), { comment: 'data', key: '', content: '{}', alwaysActive: false }]);
    expect(fake.editCard).toHaveBeenLastCalledWith({ lore: [{ name: 'data', keys: [], text: '{}', always: false, on: true }] });
    await write(held.globalLore.map((each, at) => (at === 2 ? { ...each, content: 'new' } : each)));
    expect(fake.editCard).toHaveBeenLastCalledWith({ lore: [{ name: 'Regex', keys: ['/a,b/', ' padded'], text: 'new', always: false, on: true, secondaryKeys: [], selective: false, regex: false, order: 100 }] });
    expect(fake.missing).toEqual([]);
    await write(held.globalLore.map((each, at) => (at === 0 ? { ...each, content: 'other' } : each)));
    await write([...held.globalLore, { ...held.globalLore[2], content: 'twin' }]);
    expect(fake.editCard).toHaveBeenCalledTimes(2);
    expect(fake.missing).toEqual(['setCharacter:globalLore.name']);
  });

  it('hands a plugin let read them a character\'s chats by id and name, the open one whole at its place, and another whole by that place', async () => {
    const fake = fakeApi();
    const facts = { at: null, preview: null, starred: false, folder: null, origin: null };
    fake.chats.mockResolvedValue([{ id: 'chat-0', name: 'Before', ...facts }, { id: 'chat-1', name: 'Harbor', ...facts }]);
    fake.read.mockResolvedValue({ ...fake.chat, id: 'chat-0', messages: async () => [{ index: 0, id: 'p0', version: 'v', role: 'user', text: 'old', raw: 'old', time: 1, translation: null, ...plain() }] });
    const { Risuai } = install(fake);
    const held = await Risuai.getCharacter!() as { chatPage: number; chats: { id: string; name: string; message?: unknown[] }[] };
    expect([held.chatPage, await Risuai.getCurrentChatIndex!()]).toEqual([1, 1]);
    expect(held.chats.map(({ id, name, message }) => [id, name, message?.length])).toEqual([['chat-0', 'Before', undefined], ['chat-1', 'Harbor', 2]]);
    expect(fake.missing).toEqual(['character.chats:whole']);
    expect(structuredClone(held).chats[0]).toEqual({ id: 'chat-0', name: 'Before' });
    await Risuai.setCharacter!(structuredClone(held) as never);
    const [listed] = (await Risuai.getDatabase!(['characters'] as never) as { characters: (typeof held & { desc: string })[] }).characters;
    expect([listed!.desc, listed!.chatPage, listed!.chats.map(({ id, name, message }) => [id, name, message?.length])]).toEqual(['A sailor', 1, [['chat-0', 'Before', undefined], ['chat-1', 'Harbor', 2]]]);
    expect(await Risuai.getChatFromIndex!(0 as never, 0 as never)).toMatchObject({ id: 'chat-0', name: 'Before', message: [{ role: 'user', data: 'old', chatId: 'p0' }] });
    expect(fake.read.mock.calls).toEqual([['chat-0']]);
    expect(await Risuai.getChatFromIndex!(0 as never, 2 as never)).toBeNull();
    await expect(Risuai.setChatToIndex!(0 as never, 0 as never, { message: [] } as never)).rejects.toThrow('reaches only the open chat');
    expect([fake.edits, fake.variables, fake.missing]).toEqual([[], [], ['character.chats:whole']]);
  });

  it('keeps the database\'s characters without chats, the open chat\'s too, told to 점검 when read, and hands the open chat\'s character that chat alone, which chatPage answers too', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const db = await Risuai.getDatabase!() as { characters: Record<string, unknown>[] };
    const held = await Risuai.getCharacter!() as { chatPage: number; chats: { id: string }[] };
    await Risuai.setDatabase!(structuredClone(db) as never);
    await Risuai.setCharacter!({ ...held } as never);
    await Risuai.setCharacter!(structuredClone(held) as never);
    expect(fake.editCard).not.toHaveBeenCalled();
    expect(fake.variables).toEqual([]);
    expect(held.chatPage).toBe(await Risuai.getCurrentChatIndex!());
    expect(Array.isArray(held.chats)).toBe(true);
    expect(held.chats.map(({ id }) => id)).toEqual(['chat-1']);
    expect(held.chats[held.chatPage]).toBe(held.chats[0]);
    expect((JSON.parse(JSON.stringify(held)) as typeof held).chats).toEqual(structuredClone(held).chats);
    const next = { id: 'chat-1' };
    held.chats[held.chatPage] = next;
    expect(held.chats).toHaveLength(1);
    expect(held.chats[0]).toBe(next);
    expect(fake.missing).toEqual([]);
    expect([db.characters[0]!.chatPage, Array.isArray(db.characters[0]!.chats)]).toEqual([held.chatPage, false]);
    expect(fake.missing).toEqual(['character.chats']);
  });

  it('offers the chat model the tools its MCP modules list, calls the module that listed one, and hands the model its text', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const notes = vi.fn(async (name: string, args: unknown) => [{ type: 'text', text: `${name} ${JSON.stringify(args)}` }, { type: 'image', data: 'UklG' }, { type: 'text', text: 'two found' }]);
    await expect(Risuai.registerMCP!({ identifier: 'notes' } as never, (async () => []) as never, notes as never)).rejects.toThrow("must start with 'plugin:'");
    await Risuai.registerMCP!({ identifier: 'plugin:notes' } as never, (async () => [{ name: 'find_note', description: 'Finds a note.', inputSchema: { type: 'object', properties: { phrase: { type: 'string' } } } }, { name: 'count_notes' }]) as never, notes as never);
    expect(fake.functions.mock.calls.at(-1)).toEqual([[{ name: 'find_note', description: 'Finds a note.', parameters: { type: 'object', properties: { phrase: { type: 'string' } } } }, { name: 'count_notes', description: 'count_notes' }]]);
    expect(await fake.fire('tool', fake.chat, 'find_note', { phrase: 'tide' })).toBe('find_note {"phrase":"tide"}\ntwo found');
    expect(fake.missing).toEqual(['registerMCP:content']);
    await Risuai.registerMCP!({ identifier: 'plugin:dice' } as never, (async () => [{ name: 'roll', description: 'Rolls.' }]) as never, (async () => [{ type: 'image', data: 'UklG' }]) as never);
    await expect(fake.fire('tool', fake.chat, 'roll', {})).rejects.toThrow('answered no text');
    fake.functions.mockRejectedValueOnce(new Error('refused'));
    await expect(Risuai.registerMCP!({ identifier: 'plugin:bad' } as never, (async () => [{ name: 'no good' }]) as never, notes as never)).rejects.toThrow('refused');
    await Risuai.unregisterMCP!('plugin:bad' as never);
    await Risuai.unregisterMCP!('plugin:notes' as never);
    expect(fake.functions.mock.calls.at(-1)).toEqual([[{ name: 'roll', description: 'Rolls.' }]]);
    expect(fake.functions).toHaveBeenCalledTimes(4);
    await expect(fake.fire('tool', fake.chat, 'find_note', {})).rejects.toThrow('No MCP module');
  });

  it('hears a channel\'s words at its last listener with their sender, sends its own as JSON, and tells 점검 of one the user has not let out', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const first = vi.fn();
    const heard = vi.fn();
    await Risuai.addPluginChannelListener!('tools' as never, first as never);
    await Risuai.addPluginChannelListener!('tools' as never, heard as never);
    fake.layer.heard('libra', 'tools', { id: 1 });
    fake.layer.heard('libra', 'other', { id: 2 });
    await vi.waitFor(() => expect(heard.mock.calls).toEqual([[{ id: 1 }, { sender: 'libra', channel: 'tools' }]]));
    expect(first).not.toHaveBeenCalled();
    await Risuai.postPluginChannelMessage!('libra' as never, 'tools' as never, { id: 3, params: undefined, at: new Date(0) } as never);
    await Risuai.postPluginChannelMessage!('libra' as never, 'tools' as never);
    expect(fake.posted.mock.calls).toEqual([['libra', 'tools', { id: 3, at: '1970-01-01T00:00:00.000Z' }], ['libra', 'tools', null]]);
    fake.posted.mockRejectedValueOnce(new Error('not-allowed'));
    await expect(Risuai.postPluginChannelMessage!('libra' as never, 'tools' as never, 1 as never)).resolves.toBeUndefined();
    expect(fake.missing).toEqual(['postPluginChannelMessage:closed']);
    fake.posted.mockRejectedValueOnce(new Error('stopped'));
    await expect(Risuai.postPluginChannelMessage!('libra' as never, 'tools' as never, 1 as never)).rejects.toThrow('stopped');
  });

  it('lays a chat panel as a box of its own layer, by its id, takes it away with its part, and wears the app\'s colours where the layer shows', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    expect(await Risuai.setChatPanel!('<b>strip</b>' as never, { id: 'strip', className: 'bar' } as never)).toEqual({ id: 'strip' });
    expect(await Risuai.setChatPanel!('<i>status</i>' as never)).toEqual({ id: 'test:default' });
    await Risuai.setChatPanel!('' as never);
    await Risuai.unregisterUIPart!('strip' as never);
    expect(fake.layer.panel.mock.calls).toEqual([['strip', '<b>strip</b>', 'bar'], ['test:default', '<i>status</i>', undefined], ['test:default', null, undefined], ['strip', null]]);
    await expect(Risuai.setChatPanel!(3 as never)).rejects.toThrow('content must be a string or null');
    const colors = { surface: '#111' } as Hazelle.Colors;
    fake.look.mockResolvedValue({ theme: 'dark', colors });
    fake.layer.word(true, 'dark');
    await vi.waitFor(() => expect(fake.layer.wear.mock.calls).toEqual([[colors]]));
    expect(fake.missing).toEqual([]);
  });

  it('asks the app where the open chat\'s screen is drawn and hands its layer a press on that screen', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    await Risuai.getRootDocument!();
    const chip = { tag: 'span', data: [['data-kind', 'voice']] as [string, string][], nth: 0, of: 1 };
    expect([await fake.layer.placed!(), await fake.layer.placed!('m1', chip)]).toEqual([[1, 2, 3, 4], [1, 2, 3, 4]]);
    expect(fake.place.mock.calls).toEqual([['chat-1', undefined, undefined], ['chat-1', 'm1', chip]]);
    expect(await fake.layer.composer!()).toEqual([1, 3, 3, 4]);
    const press = { type: 'click' as const, clientX: 10, clientY: 20, button: 0, buttons: 0, altKey: false, ctrlKey: false, shiftKey: false, metaKey: false };
    fake.layer.press(press);
    expect(fake.layer.pressed.mock.calls).toEqual([[press]]);
  });

  it('asks the open chat for the room its layer measured under a row, which fails with no chat open, and lays the rooms where the app says they are', async () => {
    const fake = fakeApi();
    await install(fake).Risuai.getRootDocument!();
    await fake.layer.ask!('m1', 64);
    expect(fake.room.mock.calls).toEqual([['chat-1', 'm1', 64]]);
    const rooms = [{ row: 'm1', box: [0, 10, 100, 74] as Hazelle.LayerBox }];
    fake.layer.told(rooms);
    expect(fake.layer.roomed.mock.calls).toEqual([[rooms]]);
    const closed = fakeApi({ open: false });
    await install(closed).Risuai.getRootDocument!();
    await expect(closed.layer.ask!(null, 10)).rejects.toThrow('No chat is open');
    expect(closed.room).not.toHaveBeenCalled();
  });

  it('takes back the database as getDatabase read it, and fails a key that changed, told to 점검', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const db = await Risuai.getDatabase!() as Record<string, unknown>;
    await Risuai.setDatabase!(db as never);
    await Risuai.setDatabaseLite!({ ...db, plugins: [{ name: 'other' }] } as never);
    await expect(Risuai.setDatabase!({ ...db, username: 'Ann', temperature: 70, characterOrder: [] } as never)).rejects.toThrow("Risu API 'setDatabase' cannot write username, characterOrder, temperature in Hazelle");
    expect(fake.missing).toEqual(['setDatabase:username', 'setDatabase:characterOrder', 'setDatabase:temperature']);
  });

  it('writes of the database the modules a plugin let make them made, and which of them are on for every chat, and fails a change to another, told to 점검', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    type Db = { modules: Record<string, unknown>[]; enabledModules: string[] };
    const closed = await Risuai.getDatabase!(['modules', 'enabledModules'] as never) as Db;
    const file = { id: 'omni-tags', namespace: 'omni-tags', name: 'Tags', lorebook: [], regex: [] };
    const mine = { ...file, assets: [['shot', `assets/${'b'.repeat(64)}.png`, 'png'], ['far', 'https://far.example/shot.png', 'png']] };
    await expect(Risuai.setDatabase!({ modules: [...closed.modules, mine] } as never)).rejects.toThrow("Risu API 'setDatabase' cannot write modules in Hazelle");
    expect(fake.missing.splice(0)).toEqual(['setDatabase:modules']);

    fake.made.list = [];
    const db = await Risuai.getDatabase!(['modules', 'enabledModules'] as never) as Db;
    expect([db.modules.map(({ id }) => id), db.enabledModules]).toEqual([['module-1'], ['module-1']]);
    await Risuai.setDatabase!({ modules: [...db.modules, mine], enabledModules: [...db.enabledModules, 'omni-tags'] } as never);
    expect(fake.saveModule.mock.calls).toEqual([[file, [{ name: 'shot', saved: 'b'.repeat(64) }]]]);
    expect(fake.setModuleAlways.mock.calls).toEqual([['made-omni-tags', true]]);
    expect(fake.missing.splice(0)).toEqual(['setDatabase:modules.assets.path']);

    const held = await Risuai.getDatabase!(['modules', 'enabledModules'] as never) as Db;
    expect(held.enabledModules).toEqual(['module-1', 'omni-tags']);
    expect(held.modules[1]).toEqual({ ...file, assets: [mine.assets[0]] });
    await Risuai.setDatabase!(held as never);
    await Risuai.setDatabase!({ modules: [held.modules[0], { ...held.modules[1], name: 'Shots' }], enabledModules: held.enabledModules } as never);
    expect(fake.saveModule.mock.calls.slice(1)).toEqual([[{ ...file, name: 'Shots' }, [{ name: 'shot', saved: 'b'.repeat(64) }]]]);
    await Risuai.setDatabase!({ enabledModules: ['module-1'] } as never);
    expect(fake.setModuleAlways.mock.calls.slice(1)).toEqual([['made-omni-tags', false]]);

    const [other, own] = (await Risuai.getDatabase!(['modules'] as never) as Db).modules;
    await expect(Risuai.setDatabase!({ modules: [{ ...other, name: 'Taken' }, own] } as never)).rejects.toThrow('cannot write modules.other');
    await expect(Risuai.setDatabase!({ modules: [other] } as never)).rejects.toThrow('cannot write modules.remove');
    await expect(Risuai.setDatabase!({ enabledModules: [] } as never)).rejects.toThrow('cannot write enabledModules.other');
    expect(fake.missing).toEqual(['setDatabase:modules.other', 'setDatabase:modules.remove', 'setDatabase:enabledModules.other']);
    expect(fake.saveModule).toHaveBeenCalledTimes(2);
  });

  it('sends as the user through the chat, answering false when models are refused as Risu does its permission', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    expect(await Risuai.sendChat!('' as never)).toBe(true);
    expect(fake.send).toHaveBeenCalledWith('');
    fake.send.mockResolvedValueOnce({ ok: false, reason: 'not-allowed' });
    expect(await Risuai.sendChat!('go' as never)).toBe(false);
    fake.send.mockResolvedValueOnce({ ok: false, reason: 'busy' });
    await expect(Risuai.sendChat!('go' as never)).rejects.toThrow('A chat is already in progress');
  });

  it('relabels a button registered again under its id and runs the latest callback when pressed', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const first = vi.fn();
    const second = vi.fn();
    await Risuai.registerButton!({ name: '낚시하기', id: 'cast' } as never, first as never);
    await Risuai.registerButton!({ name: '낚시하기 (새 업적 1)', id: 'cast' } as never, second as never);
    expect(fake.menus.at(-1)).toEqual([{ id: 'cast', label: '낚시하기 (새 업적 1)' }]);
    fake.fire('menu', fake.chat, 'cast');
    await vi.waitFor(() => expect(second).toHaveBeenCalledTimes(1));
    expect(first).not.toHaveBeenCalled();
    await Risuai.unregisterUIPart!('cast' as never);
    expect(fake.menus.at(-1)).toEqual([]);
  });

  it('lists a button a plugin offers in two Risu places once, and the other once the first is gone', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const panel = vi.fn();
    await Risuai.registerButton!({ name: 'SimCore', location: 'chat', id: 'chat' } as never, panel as never);
    await Risuai.registerButton!({ name: 'SimCore', location: 'hamburger', id: 'side' } as never, panel as never);
    expect(fake.menus.at(-1)).toEqual([{ id: 'chat', label: 'SimCore' }]);
    fake.fire('menu', fake.chat, 'chat');
    await vi.waitFor(() => expect(panel).toHaveBeenCalledTimes(1));
    await Risuai.unregisterUIPart!('chat' as never);
    expect(fake.menus.at(-1)).toEqual([{ id: 'side', label: 'SimCore' }]);
  });

  it('refuses a button with no name, as Risu does, and keeps the plugin\'s other buttons listed', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    await expect(Risuai.registerButton!('Dashboard' as never, vi.fn() as never)).rejects.toThrow('name must be a non-empty string');
    await Risuai.registerButton!({ name: '도감', id: 'book' } as never, vi.fn() as never);
    expect(fake.menus).toEqual([[{ id: 'book', label: '도감' }]]);
  });

  it('runs a plugin whose top level awaits, as Risu does', async () => {
    const fake = fakeApi();
    const scope = install(fake);
    await runInNewContext(risuScript("await risuai.registerButton({ name: '용사', location: 'chat', id: 'hero' }, () => {}); // last line"), scope);
    expect(fake.menus.at(-1)).toEqual([{ id: 'hero', label: '용사' }]);
  });

  it('maps exactly the shared list; any other name throws by name and is told to 점검 once', async () => {
    const fake = fakeApi();
    const scope = install(fake);
    const { Risuai } = scope;
    for (const name of RISU_MAPPED) expect(Risuai[name], name).toBeDefined();
    await expect(Risuai.saveSecretHeader!()).rejects.toThrow("Risu API 'saveSecretHeader' is not available in Hazelle");
    await expect(Risuai.saveSecretHeader!()).rejects.toThrow();
    expect(typeof Risuai.addProvider).toBe('undefined');
    await expect(Risuai.addRisuReplacer!('beforeTranslate' as never, (() => []) as never)).rejects.toThrow("'addRisuReplacer:beforeTranslate'");
    expect((Risuai as Record<string, unknown>).then).toBeUndefined();
    expect(fake.missing).toEqual(['saveSecretHeader', 'addProvider', 'addRisuReplacer:beforeTranslate']);
    expect(await Risuai.getRuntimeInfo!()).toEqual({ apiVersion: '3.0', platform: 'hazelle', saveMethod: 'account' });
    expect([Risuai.apiVersion, Risuai.apiVersionCompatibleWith]).toEqual(['3.0', ['3.0']]);
    await expect(Risuai.checkCharOrder!()).resolves.toBeUndefined();
  });

  it('fails a name Risu itself lacks in Risu\'s own words, told to 점검', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    await expect(Risuai.saveFile!()).rejects.toThrow(/^API method saveFile not found$/);
    expect(fake.missing).toEqual(['saveFile']);
  });

  it('says Risu\'s notices in the chat, an error in its tone, and asks its question with the browser\'s own dialog', async () => {
    const fake = fakeApi();
    const asked: string[] = [];
    const { Risuai } = install(fake, { confirm: (message: string) => { asked.push(message); return true; } });
    await Risuai.alert!('saved' as never);
    await Risuai.alertError!('broke' as never);
    await vi.waitFor(() => expect(fake.said).toEqual(['saved', 'broke']));
    expect(fake.tones).toEqual(['normal', 'error']);
    expect(await Risuai.alertConfirm!('delete it?' as never)).toBe(true);
    expect(asked).toEqual(['delete it?']);
  });

  it('says why a name with nothing in Hazelle fails, and why staticModel does', async () => {
    const { Risuai } = install(fakeApi());
    await expect(Risuai.addTTSPreprocessor!((() => {}) as never)).rejects.toThrow("Risu API 'addTTSPreprocessor' is not available in Hazelle: Hazelle's 음성 gives a plugin no step in a reading");
    expect(await Risuai.runLLMModel!({ messages: [], mode: 'model', staticModel: 'gemini-2.5-pro' } as never)).toEqual({ type: 'fail', result: 'staticModel names a RisuAI model; Hazelle sends to the chat\'s own models only' });
  });

  it('looks into its own layer first, then the chat\'s screen, shown with the open chat\'s rows as drawn and the greeting at -1', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const root = await Risuai.getRootDocument!() as unknown as { querySelector(selector: string): Promise<unknown>; querySelectorAll(selector: string): Promise<never> };
    expect(await root.querySelector('body')).toBe(fake.layer.body);
    expect(fake.screen).not.toHaveBeenCalled();
    expect(await root.querySelector('.risu-chat')).toBe(fake.layer.row);
    expect(fake.screen.mock.calls).toEqual([['chat-1', [null, { index: 0, id: 'm0', version: 'v0' }, { index: 1, id: 'm1', version: 'v1' }]]]);
    expect(fake.layer.show.mock.calls).toEqual([[[{ index: -1, id: '', html: '<i>welcome</i>', text: 'welcome' }, { index: 1, id: 'm1', html: '<b>hi there</b>', text: 'hi there' }], '.b { color: red; }']]);
    expect(await Risuai.unwarpSafeArray!(await root.querySelectorAll('div'))).toEqual([fake.layer.row, fake.layer.body]);
    expect(fake.screen).toHaveBeenCalledTimes(1);
    expect(fake.missing).toEqual([]);
  });

  it('shows the chat\'s screen anew at the next look once the app says it drew, at once for a plugin that watches, and asks again while no chat is open', async () => {
    vi.useFakeTimers();
    try {
      const fake = fakeApi();
      const { Risuai } = install(fake);
      const root = await Risuai.getRootDocument!() as unknown as { querySelector(selector: string): Promise<unknown> };
      await root.querySelector('.risu-chat');
      fake.layer.redrawn();
      await vi.advanceTimersByTimeAsync(1000);
      expect(fake.screen).toHaveBeenCalledTimes(1);
      await root.querySelector('.risu-chat');
      await root.querySelector('.risu-chat');
      expect(fake.screen).toHaveBeenCalledTimes(2);
      const seen = vi.fn();
      expect(await Risuai.createMutationObserver!(seen as never)).toBe(fake.layer.watcher);
      expect(fake.layer.observer).toHaveBeenCalledWith(seen);
      fake.layer.redrawn();
      fake.layer.redrawn();
      await vi.advanceTimersByTimeAsync(1000);
      expect(fake.screen).toHaveBeenCalledTimes(3);
      const closed = fakeApi({ open: false });
      const none = await install(closed).Risuai.getRootDocument!() as unknown as { querySelector(selector: string): Promise<unknown> };
      await none.querySelector('.risu-chat');
      await none.querySelector('.risu-chat');
      expect([closed.layer.show.mock.calls, closed.screen.mock.calls]).toEqual([[[[], ''], [[], '']], []]);
    } finally { vi.useRealTimers(); }
  });

  it('tells 점검 of a member of Risu\'s that a node of the chat\'s screen lacks, by whether it would place, write or listen, and nothing of a name Risu lacks too', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const root = await Risuai.getRootDocument!() as unknown as { addEventListener?: unknown; body?: unknown };
    expect([root.addEventListener === undefined, root.body]).toEqual([false, undefined]);
    fake.layer.gap!('release');
    expect(fake.missing).toEqual([]);
    for (const member of ['getBoundingClientRect', 'setStyle', 'prepend', 'appendChild', 'addEventListener']) fake.layer.gap!(member);
    expect(fake.missing).toEqual(['getRootDocument:place', 'getRootDocument:write', 'getRootDocument:listen']);
  });

  it('answers getColorScheme the app\'s colours where the plugin is shown by Risu\'s names, and fails while no screen shows it', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    await expect(Risuai.getColorScheme!()).rejects.toThrow('no screen shows this plugin');
    fake.look.mockResolvedValue({ theme: 'light' as const, colors: { page: '#fff', surface: '#eee', line: '#ddd', text: '#111', muted: '#666', accent: '#06c', onAccent: '#fff', current: '#def', warn: '#c00' } });
    expect(await Risuai.getColorScheme!()).toEqual({ name: 'custom', scheme: { bgcolor: '#fff', darkbg: '#eee', borderc: '#ddd', selected: '#def', draculared: '#c00', textcolor: '#111', textcolor2: '#666', darkBorderc: '#ddd', darkbutton: '#eee', type: 'light' } });
    expect(fake.missing).toEqual([]);
  });

  it('runs cleanup registered through VEIL’s registerPluginUnload and onUnload when the frame stops', async () => {
    const fake = fakeApi();
    const scope: Record<string, unknown> = {};
    const stop = installRisu(fake.api, scope, fake.layer.of);
    const { Risuai } = scope as ReturnType<typeof install>;
    const cleanup = vi.fn();
    await Risuai.registerPluginUnload!(cleanup as never);
    await Risuai.onUnload!(cleanup as never);
    expect(cleanup).not.toHaveBeenCalled();
    stop();
    await Promise.resolve();
    expect(cleanup).toHaveBeenCalledTimes(2);
    expect(fake.missing).toEqual([]);
  });

  it('makes its layer when the app first lays it or it first reaches for its page, and closes it as it stops', async () => {
    const idle = fakeApi();
    installRisu(idle.api, {}, idle.layer.of)();
    idle.layer.word(false, 'dark');
    expect([idle.layer.lay.mock.calls, idle.layer.close.mock.calls]).toEqual([[], []]);
    const fake = fakeApi();
    const stop = installRisu(fake.api, {}, fake.layer.of);
    fake.layer.word(true, 'light');
    fake.layer.word(false, 'dark');
    expect(fake.layer.lay.mock.calls).toEqual([[true, 'light'], [false, 'dark']]);
    stop();
    expect(fake.layer.close).toHaveBeenCalledTimes(1);
  });

  it('saves an asset at Risu\'s path and reads it back with or without the assets/ prefix, refusing other folders', async () => {
    const fake = fakeApi();
    const kept = new Map<string, Uint8Array>();
    const abc = 'a'.repeat(64);
    Object.assign(fake.api, { assets: { save: async (bytes: Uint8Array) => { kept.set(abc, bytes); return abc; }, read: async (name: string) => kept.get(name) ?? null } });
    Object.assign(fake.chat, { asset: async () => null });
    const { Risuai } = install(fake);
    const bytes = new Uint8Array([137, 80, 78, 71]);
    expect(await Risuai.saveAsset!(bytes as never)).toBe(`assets/${abc}.png`);
    expect(await Risuai.readImage!(`assets/${abc}.png` as never)).toBe(bytes);
    expect(await Risuai.readImage!(`${abc}.png` as never)).toBe(bytes);
    expect(await Risuai.readImage!(`assets/${'d'.repeat(64)}.png` as never)).toBeNull();
    expect(await Risuai.readImage!(abc as never)).toBeNull();
    await expect(Risuai.readImage!(`assets/../${abc}.png` as never)).rejects.toThrow('readImage path');
    await expect(Risuai.readImage!(`..\\${abc}.png` as never)).rejects.toThrow('readImage path');
  });

  it('answers the translation cache from the open chat\'s translations, a message sent translated from the user\'s own words', async () => {
    const { Risuai } = install(fakeApi());
    expect(await Risuai.getTranslationCache!('hi there' as never)).toBe('반가워');
    expect(await Risuai.getTranslationCache!('hello' as never)).toBeNull();
    expect(await Risuai.searchTranslationCache!('' as never)).toEqual([{ key: '안녕', value: 'hello' }, { key: 'hi there', value: '반가워' }]);
    expect(await Risuai.searchTranslationCache!('there' as never)).toEqual([{ key: 'hi there', value: '반가워' }]);
  });

  it('reads a text\'s CBS after the chat, and fails an option that asks for another reading', async () => {
    const fake = fakeApi();
    const cbs = vi.fn(async (text: string) => text.replace('{{user}}', 'Rook'));
    Object.assign(fake.chat, { cbs });
    const { Risuai } = install(fake);
    expect(await Risuai.parseRisuChat!('Hello, {{user}}' as never, { messageIndex: -1, rmVar: true } as never)).toBe('Hello, Rook');
    await expect(Risuai.parseRisuChat!('x' as never, { messageIndex: 0, processRegex: true } as never)).rejects.toThrow("Risu API 'parseRisuChat' cannot read with messageIndex, processRegex in Hazelle");
    expect(fake.missing).toEqual(['parseRisuChat:messageIndex', 'parseRisuChat:processRegex']);
    expect(cbs).toHaveBeenCalledTimes(1);
  });

  it('reads an inlay the chat holds as Risu\'s data URL, and none it does not as null', async () => {
    const fake = fakeApi();
    Object.assign(fake.chat, { inlay: async (name: string) => (name === 'pic-1' ? { type: 'image/webp', bytes: new Uint8Array([82, 73, 70, 70]) } : null) });
    const { Risuai } = install(fake);
    expect(await Risuai.readInlay!('pic-1' as never)).toEqual({ data: 'data:image/webp;base64,UklGRg==', ext: 'webp', name: 'pic-1', type: 'image' });
    expect(await Risuai.readInlay!('other' as never)).toBeNull();
  });

  it('chains afterRequest replacers over the reply and answers runLLMModel in Risu shape', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    await Risuai.addRisuReplacer!('afterRequest' as never, ((content: string, type: string) => `${content} [${type}]`) as never);
    await Risuai.addRisuReplacer!('afterRequest' as never, (async (content: string) => content.toUpperCase()) as never);
    expect(await fake.fire('replying', fake.chat, 'reply')).toBe('REPLY [MODEL]');
    expect(await Risuai.runLLMModel!({ messages: [{ role: 'user', content: 'hi' }], mode: 'otherAx' } as never)).toEqual({ type: 'success', result: 'made' });
    expect(fake.model).toHaveBeenCalledWith('aux', [{ role: 'user', content: 'hi' }]);
    fake.model.mockResolvedValueOnce({ ok: false, reason: 'not-allowed' });
    expect(await Risuai.runLLMModel!({ messages: [], mode: 'model' } as never)).toEqual({ type: 'fail', result: 'not-allowed' });
    expect(fake.model).toHaveBeenLastCalledWith('main', []);
  });

  it('registers a body intercepter at once by an id, and runs them in the order registered on the reply request\'s body as Risu\'s fetch hands it, a falsy answer keeping it', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const seen: unknown[] = [];
    const first = await Risuai.registerBodyIntercepter!(((body: { model: string; cached?: boolean }, type: string) => {
      seen.push(body, type);
      return typeof body === 'string' ? JSON.stringify({ ...JSON.parse(body), cached: true }) : { ...body, cached: true };
    }) as never) as { id: string };
    expect(first).toEqual({ id: expect.any(String) });
    expect(fake.handlers.has('wiring')).toBe(true);
    await Risuai.registerBodyIntercepter!(((body: unknown, type: string) => { seen.push(body, type); }) as never);
    const body = { model: 'm', messages: [] };
    expect(await fake.fire('wiring', fake.chat, body, { format: 'chat-completions', stream: false })).toEqual({ ...body, cached: true });
    expect(seen).toEqual([body, 'openai_basic', { ...body, cached: true }, 'openai_basic']);
    seen.length = 0;
    expect(await fake.fire('wiring', fake.chat, body, { format: 'anthropic-messages', stream: true })).toEqual({ ...body, cached: true });
    expect(seen).toEqual([JSON.stringify(body), 'anthropic_streaming', JSON.stringify({ ...body, cached: true }), 'anthropic_streaming']);
    seen.length = 0;
    await fake.fire('wiring', fake.chat, body, { format: 'gemini', stream: false });
    expect(seen[0]).toBe(JSON.stringify(body));
    expect(seen[1]).toBe('gemini_base');
    await Risuai.unregisterBodyIntercepter!(first.id as never);
    seen.length = 0;
    expect(await fake.fire('wiring', fake.chat, body, { format: 'responses', stream: true })).toEqual(body);
    expect(seen).toEqual([JSON.stringify(body), 'openai_response_api_streaming']);
  });

  it('preserves top-level buffers, byte views and blobs in local storage with no shared backing bytes', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const store = await Risuai.getLocalPluginStorage!() as { setItem(key: string, value: unknown): Promise<void>; getItem(key: string): Promise<unknown> };
    const bytes = new Uint8Array([10, 20, 30]);
    await store.setItem('model', bytes.buffer);
    await store.setItem('view', bytes.subarray(1));
    await store.setItem('file', new Blob([bytes], { type: 'audio/wav' }));
    bytes.fill(0);
    expect(new Uint8Array(await store.getItem('model') as ArrayBuffer)).toEqual(new Uint8Array([10, 20, 30]));
    const view = await store.getItem('view') as Uint8Array;
    expect(view.buffer.byteLength).toBe(2);
    expect([...view]).toEqual([20, 30]);
    const file = await store.getItem('file') as Blob;
    expect(file.type).toBe('audio/wav');
    expect([...await file.bytes()]).toEqual([10, 20, 30]);
    await expect(store.setItem('unknown', new DataView(bytes.buffer))).rejects.toThrow(TypeError);
  });

  it('keeps pluginStorage, the local plugin storage and safeLocalStorage apart in the one tool storage', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    await Risuai.pluginStorage!.setItem!('k' as never, 'plugin' as never);
    await (await (Risuai.getLocalPluginStorage!() as Promise<Record<string, (...args: never[]) => Promise<unknown>>>)).setItem!('k' as never, 'local' as never);
    await Risuai.safeLocalStorage!.setItem!('k' as never, 'safe' as never);
    expect(await Risuai.pluginStorage!.getItem!('k' as never)).toBe('plugin');
    expect(await Risuai.safeLocalStorage!.getItem!('k' as never)).toBe('safe');
    expect(await Risuai.pluginStorage!.getItem!('missing' as never)).toBeNull();
    expect(await Risuai.pluginStorage!.keys!()).toEqual(['k']);
    expect(fake.storage.size).toBe(3);
    await Risuai.pluginStorage!.setItem!('draft' as never, { name: 'Leon', notes: undefined } as never);
    expect(await Risuai.pluginStorage!.getItem!('draft' as never)).toStrictEqual({ name: 'Leon' });
  });

  it('hands beforeRequest the request in Risu shape after the process handlers, and maps its answer back', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    expect(fake.handlers.has('requesting')).toBe(false);
    await Risuai.addRisuScriptHandler!('process' as never, ((text: string) => `${text}!`) as never);
    const seen: unknown[] = [];
    await Risuai.addRisuReplacer!('beforeRequest' as never, ((messages: { role: string; content: string }[], type: string) => {
      seen.push(structuredClone(messages), type);
      return [...messages, { role: 'system', content: 'note' }];
    }) as never);
    const request: Hazelle.RequestMessage[] = [{ role: 'system', content: 'rules', cache: true }, { role: 'user', content: 'hello', message: 'm0' }];
    expect(await fake.fire('requesting', fake.chat, request)).toEqual([{ role: 'system', content: 'rules', cache: true }, { role: 'user', content: 'hello!', message: 'm0' }, { role: 'system', content: 'note' }]);
    expect(seen).toEqual([[{ role: 'system', content: 'rules', cachePoint: true }, { role: 'user', content: 'hello!', memo: 'm0' }], 'model']);
  });

  it('hands beforeRequest a bot script\'s model call too, a call for the 보조 모델 as Risu\'s otherAx and with no process handler', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    await Risuai.addRisuScriptHandler!('process' as never, ((text: string) => `${text}!`) as never);
    expect(fake.handlers.has('calling')).toBe(false);
    const types: string[] = [];
    // Life: its replacer takes the marker its module's Lua put before an axLLM prompt.
    await Risuai.addRisuReplacer!('beforeRequest' as never, ((messages: { role: string; content: string }[], type: string) => {
      types.push(type);
      return messages.map((message) => ({ ...message, content: message.content.replace('[LP_AX]\n', '') }));
    }) as never);
    expect(await fake.fire('calling', fake.chat, [{ role: 'user', content: '[LP_AX]\nsum' }], 'aux')).toEqual([{ role: 'user', content: 'sum' }]);
    expect(await fake.fire('calling', fake.chat, [{ role: 'user', content: 'sum' }], 'main')).toEqual([{ role: 'user', content: 'sum' }]);
    expect(types).toEqual(['otherAx', 'model']);
  });

  it('fails a beforeRequest answer Hazelle cannot send and tells a field it cannot carry', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const replacer = vi.fn((messages: object[]): object[] => messages.map((message) => ({ ...message, name: 'Mira' })));
    await Risuai.addRisuReplacer!('beforeRequest' as never, replacer as never);
    expect(await fake.fire('requesting', fake.chat, [{ role: 'user', content: 'hi' }])).toEqual([{ role: 'user', content: 'hi' }]);
    expect(fake.missing).toEqual(['addRisuReplacer:beforeRequest.name']);
    replacer.mockReturnValueOnce([{ role: 'function', content: 'x' }]);
    await expect(fake.fire('requesting', fake.chat, [{ role: 'user', content: 'hi' }])).rejects.toThrow('role function');
  });

  it('runs each script handler mode on its own stage, output after afterRequest', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    await Risuai.addRisuScriptHandler!('display' as never, ((text: string) => text.toUpperCase()) as never);
    await Risuai.addRisuScriptHandler!('input' as never, ((text: string) => `[${text}]`) as never);
    await Risuai.addRisuScriptHandler!('output' as never, ((text: string) => `${text} (out)`) as never);
    await Risuai.addRisuReplacer!('afterRequest' as never, ((text: string) => `${text} (after)`) as never);
    expect(await fake.fire('showing', fake.chat, [{ at: null, text: 'hi' }, { at: { index: 0, id: 'm0', version: 'v0' }, text: 'there' }])).toEqual(['HI', 'THERE']);
    expect(await fake.fire('sending', fake.chat, 'go')).toBe('[go]');
    expect(await fake.fire('replying', fake.chat, 'done')).toBe('done (after) (out)');
    await Risuai.addRisuScriptHandler!('display' as never, (() => null) as never);
    expect(await fake.fire('showing', fake.chat, [{ at: null, text: 'kept' }])).toEqual(['KEPT']);
  });

  it('builds the database keys asked for, leaves out one Risu never answers, and tells one Risu answers that it does not build', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    expect(await Risuai.getDatabase!(['personas', 'selectedPersona', 'presetRegex', 'globalChatVariables', 'temperature'] as never)).toEqual({
      personas: [{ id: 'p0', name: 'Jin', personaPrompt: 'A reader', icon: '' }, { id: 'p1', name: 'Rook', personaPrompt: 'A sailor too', icon: 'data:image/webp;base64,UklG' }], selectedPersona: 1,
    });
    expect(fake.missing).toEqual(['getDatabase:temperature']);
    expect(await Risuai.getDatabase!()).toEqual({
      username: 'Rook', personaPrompt: 'A sailor too', personas: expect.any(Array), selectedPersona: 1, characters: [expect.objectContaining({ chaId: 'character-1', type: 'character', name: 'Mira', firstMessage: expect.any(String) })],
      characterOrder: expect.any(Array), plugins: expect.any(Array), maxContext: 8000, enabledModules: ['module-1'], moduleIntergration: '',
      modules: [{
        id: 'module-1', name: 'Harbor', lorebook: [{ comment: 'Ships', key: 'ship', content: 'Many ships.', alwaysActive: false, secondkey: '', insertorder: 100, selective: false, useRegex: false, mode: 'normal', disabled: true }],
        regex: [{ comment: 'bold', in: '\\*(.+?)\\*', out: '<b>$1</b>', type: 'editdisplay', ableFlag: false, flag: '' }],
      }],
    });
    const closed = install(fakeApi({ open: false })).Risuai;
    expect(await closed.getDatabase!(['selectedPersona', 'maxContext', 'modules', 'moduleIntergration'] as never)).toEqual({ selectedPersona: 0 });
  });

  it('builds characterOrder from the library\'s own order, a folder another holds following it as one of its own', async () => {
    const { Risuai } = install(fakeApi());
    expect(await Risuai.getDatabase!(['characterOrder'] as never)).toEqual({ characterOrder: [{ id: 'folder-1', name: 'Sea', data: ['character-1'] }, { id: 'folder-2', name: 'Deep', data: [] }] });
  });

  it('lists the installed plugins, on where they run in the open chat, and withholds their code and settings, told once each when read', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    const { plugins } = await Risuai.getDatabase!(['plugins'] as never) as { plugins: Record<string, unknown>[] };
    expect(plugins).toEqual([
      { name: 'harbor', displayName: 'Harbor', versionOfPlugin: '1.2', version: '3.0', enabled: true, allowedIPC: ['test'] },
      { name: 'tally', displayName: 'Tally', enabled: false, allowedIPC: [] },
    ]);
    expect(fake.missing).toEqual([]);
    expect([plugins[0]!.script, plugins[1]!.script, plugins[0]!.realArg, plugins[1]!.arguments]).toEqual([undefined, undefined, undefined, undefined]);
    expect(fake.missing).toEqual(['getDatabase:plugins.script', 'getDatabase:plugins.realArg', 'getDatabase:plugins.arguments']);
  });

  it('answers the open chat\'s model calls as Risu\'s fetch logs, newest first and cut to origin and path, null while not let and none with no chat', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    expect(await Risuai.getFetchLogs!()).toBeNull();
    fake.requests.mockResolvedValue([
      { at: 10, purpose: 'reply', url: 'https://openrouter.ai/api/v1/chat/completions?key=REDACTED', body: '{"model":"m1"}', response: 'data: hi', status: null, message: null, call: called(), sent: null },
      { at: 20, purpose: 'translation', url: 'https://generativelanguage.googleapis.com/v1beta/models/g1:streamGenerateContent', body: '{}', response: null, status: 429, message: null, call: called(), sent: null },
    ]);
    expect(await Risuai.getFetchLogs!()).toEqual([
      { url: 'https://generativelanguage.googleapis.com/v1beta/models/g1:streamGenerateContent', body: '{}', status: 429, timestamp: 20 },
      { url: 'https://openrouter.ai/api/v1/chat/completions', body: '{"model":"m1"}', response: 'data: hi', timestamp: 10 },
    ]);
    expect(await install(fakeApi({ open: false })).Risuai.getFetchLogs!()).toEqual([]);
    expect(fake.missing).toEqual([]);
  });

  it('reads the open chat\'s lorebook entries in Risu shape and its character by the current index only', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    expect(await Risuai.getCurrentLorebookEntries!()).toEqual([
      { comment: 'Port', key: 'port, dock', content: 'The port.', alwaysActive: false, secondkey: '', insertorder: 100, selective: false, useRegex: false, mode: 'normal', disabled: false },
      { comment: 'Weather', key: '', content: 'Rain.', alwaysActive: true, secondkey: '', insertorder: 100, selective: false, useRegex: false, mode: 'normal', disabled: false },
      { comment: 'Ships', key: 'ship', content: 'Many ships.', alwaysActive: false, secondkey: '', insertorder: 100, selective: false, useRegex: false, mode: 'normal', disabled: true },
    ]);
    const current = await Risuai.getCurrentCharacterIndex!() as number;
    expect(await Risuai.getCharacterFromIndex!(current as never)).toMatchObject({ chaId: 'character-1', globalLore: [{ comment: 'Port' }] });
    expect(await Risuai.getCharacterFromIndex!((current + 1) as never)).toBeNull();
  });

  it('writes an argument through the tool settings', async () => {
    const fake = fakeApi();
    const { Risuai } = install(fake);
    await Risuai.setArgument!('image_base' as never, 'https://example.com' as never);
    expect(await Risuai.getArgument!('image_base' as never)).toBe('https://example.com');
  });

  it('answers nativeFetch with a Response RisuPot and DiaryLog read, and turns a refusal into a failed fetch', async () => {
    const fake = fakeApi();
    const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
    const fetch = vi.fn<Hazelle.Chat['fetch']>()
      .mockResolvedValueOnce({ ok: true, status: 401, headers: [['content-type', 'application/json']], body: bytes('{"error":{"message":"expired"}}') })
      .mockResolvedValueOnce({ ok: true, status: 200, headers: [['content-type', 'image/png']], body: new Uint8Array([137, 80]).buffer })
      .mockResolvedValueOnce({ ok: true, status: 204, headers: [], body: new ArrayBuffer(0) })
      .mockResolvedValueOnce({ ok: false, reason: 'refused', code: 'not-public' });
    Object.assign(fake.chat, { fetch });
    const { Risuai } = install(fake);
    const nativeFetch = Risuai.nativeFetch as unknown as (url: string, init?: RequestInit) => Promise<Response>;
    const signal = new AbortController().signal;
    // RisuPot: ok and status on a refusal, then the body as text for its detail, as JSON once read.
    const refused = await nativeFetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer k' }, body: '{"a":1}', signal, redirect: 'error' });
    expect(fetch).toHaveBeenCalledWith('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer k' }, body: '{"a":1}', signal });
    expect([refused.ok, refused.status]).toEqual([false, 401]);
    expect(JSON.parse(await refused.text())).toEqual({ error: { message: 'expired' } });
    // DiaryLog: a picture's bytes and its type.
    const picture = await nativeFetch('https://img.youtube.com/vi/x/0.jpg', { method: 'GET' });
    expect([picture.ok, picture.headers.get('content-type'), [...new Uint8Array(await picture.arrayBuffer())]]).toEqual([true, 'image/png', [137, 80]]);
    expect((await nativeFetch('https://api.example.com/empty')).status).toBe(204);
    await expect(nativeFetch('https://10.0.0.1/')).rejects.toThrow(new TypeError('Failed to fetch: refused (not-public)'));
    await expect(nativeFetch('https://api.example.com/', { method: 'TRACE', body: 'x' })).rejects.toThrow(new TypeError('Failed to fetch: unsupported method TRACE'));
    await expect(nativeFetch('https://api.example.com/', { method: 'GET', body: 'x' })).rejects.toThrow(TypeError);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('keeps fetch of local files in the browser and carries ordinary HTTP requests through the frame host', async () => {
    const fake = fakeApi();
    const chatFetch = vi.fn<Hazelle.Chat['fetch']>(async () => ({ ok: true, status: 200, headers: [], body: new Uint8Array([42]).buffer }));
    Object.assign(fake.chat, { fetch: chatFetch });
    const browser = vi.fn<typeof fetch>(async () => new Response('local'));
    const scope = install(fake, { fetch: browser });
    const send = scope.fetch as typeof fetch;
    for (const source of ['data:text/plain,hi', new Request('blob:null/abc')]) expect(await (await send(source)).text()).toBe('local');
    expect(chatFetch).not.toHaveBeenCalled();
    const url = 'https://cdn.example.org/data';
    expect(await (await send(new URL(url))).text()).toBe('*');
    expect(chatFetch).toHaveBeenCalledWith(url, { method: 'GET', headers: {}, signal: expect.any(AbortSignal), follow: true });
    await send(new Request(url, { method: 'POST', body: 'hi', headers: { 'content-type': 'text/plain' } }));
    expect(chatFetch).toHaveBeenLastCalledWith(url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: new Uint8Array([104, 105]), signal: expect.any(AbortSignal) });
    await send(url, { redirect: 'error' });
    expect(chatFetch).toHaveBeenLastCalledWith(url, { method: 'GET', headers: {}, signal: expect.any(AbortSignal) });
    await expect(send(url, { credentials: 'include' })).rejects.toThrow(TypeError);
    await expect(send(url, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    await expect(send(url, { method: 'OPTIONS' })).rejects.toThrow(TypeError);
    await expect(send('/api/')).rejects.toThrow(TypeError);
    expect(chatFetch).toHaveBeenCalledTimes(3);
    expect(browser).toHaveBeenCalledTimes(2);
  });

  it('sends a nativeFetch body that is no text as the bytes fetch would send, under the type it would name', async () => {
    const fake = fakeApi();
    const fetch = vi.fn<Hazelle.Chat['fetch']>(async () => ({ ok: true, status: 200, headers: [], body: new ArrayBuffer(0) }));
    Object.assign(fake.chat, { fetch });
    const { Risuai } = install(fake);
    const nativeFetch = Risuai.nativeFetch as unknown as (url: string, init?: RequestInit) => Promise<Response>;
    await nativeFetch('https://api.example.com/item', { method: 'post', body: new Uint8Array([1, 2, 3]) });
    expect(fetch).toHaveBeenLastCalledWith('https://api.example.com/item', { method: 'POST', headers: {}, body: new Uint8Array([1, 2, 3]) });
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array([9])], { type: 'image/png' }), 'a.png');
    await nativeFetch('https://api.example.com/upload', { method: 'POST', headers: { Authorization: 'Bearer k' }, body: form });
    const [, sent] = fetch.mock.lastCall!;
    expect(sent!.headers).toMatchObject({ authorization: 'Bearer k', 'content-type': expect.stringMatching(/^multipart\/form-data; boundary=/) as string });
    expect(new TextDecoder().decode(sent!.body as Uint8Array)).toContain('filename="a.png"');
  });
});

// The acceptance plugins (research/risu-plugin-adapter-plan.md §7 phases A and B) live in the private docs repo, beside
// this checkout; without it these tests skip.
const PORTS = new URL('../../docs/research/ports/', import.meta.url);
const port = (path: string) => new URL(path, PORTS);
const available = existsSync(port('risuai-side-phone/Side_Phone.js')) && existsSync(port('risu-fishing/risu_fishing.js'));
const availableB = existsSync(port('risupot/risupot_v2_0_2.js')) && existsSync(port('diarylog/DiaryLog.min.js'));

// Enough of a page for a plugin's load path: every property, call and construction answers another stand-in.
function standIn(): unknown {
  const target = function () {};
  const proxy: unknown = new Proxy(target, {
    get: (_target, key) => (key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : proxy),
    set: () => true,
    apply: () => proxy,
    construct: () => proxy as object,
  });
  return proxy;
}

const load = async (path: string) => {
  const fake = fakeApi();
  const scope: Record<string, unknown> = {
    document: standIn(), window: standIn(), navigator: standIn(), Image: standIn(), console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, crypto, confirm: () => false, prompt: () => null,
    TextEncoder, TextDecoder, URL, URLSearchParams, AbortController, AbortSignal, queueMicrotask, structuredClone, performance, location: standIn(), localStorage: standIn(),
  };
  installRisu(fake.api, scope, fake.layer.of);
  await runInNewContext(risuScript(readFileSync(port(path), 'utf8')), scope, { timeout: 20_000 });
  return fake;
};

describe.runIf(available)('the acceptance plugins, unmodified', () => {
  it('loads Side Phone and registers its button and its afterRequest replacer, which leaves the reply as it is', async () => {
    const fake = await load('risuai-side-phone/Side_Phone.js');
    await vi.waitFor(() => expect(fake.menus.at(-1)).toEqual([{ id: 'btn-secret-phone', label: '사이드폰' }]));
    expect(await fake.fire('replying', fake.chat, 'the reply')).toBe('the reply');
    expect(fake.missing).toEqual([]);
  });

  it('loads Fishing and registers its buttons, its setting and its hooks', async () => {
    const fake = await load('risu-fishing/risu_fishing.js');
    await vi.waitFor(() => expect(fake.menus.at(-1)).toEqual([{ id: 'risu-fishing-cast', label: '낚시하기' }, { id: 'risu-fishing-dex', label: '낚시 도감' }]));
    expect(await fake.fire('replying', fake.chat, 'the reply')).toBe('the reply');
    await fake.fire('reply', fake.chat, { index: 1, id: 'm1', version: 'v1' });
    await vi.waitFor(() => expect(fake.storage.has('plugin:state_v1')).toBe(true), { timeout: 2000 });
    expect(fake.missing).toEqual([]);
  });
});

describe.runIf(availableB)('the phase B acceptance plugins, unmodified', () => {
  it('loads RisuPot, whose beforeRequest replacer adds its notes and keeps the chat message it was given', async () => {
    const fake = await load('risupot/risupot_v2_0_2.js');
    await vi.waitFor(() => expect(fake.handlers.has('requesting')).toBe(true), { timeout: 5000 });
    expect(fake.menus.at(-1)).toEqual([{ id: 'risupot-open', label: '리수폿 설정' }]);
    const request: Hazelle.RequestMessage[] = [{ role: 'system', content: 'rules' }, { role: 'user', content: 'hello', message: 'm0' }];
    const sent = await fake.fire('requesting', fake.chat, request) as Hazelle.RequestMessage[];
    expect(sent[0]).toEqual(request[0]);
    expect(sent.at(-1)).toEqual(request[1]);
    expect(sent.slice(1, -1).every(({ role, content }) => role === 'system' && content.includes('RISUPOT'))).toBe(true);
    // What it puts on the page goes to its own layer; its scope id is kept with the chat.
    expect(fake.missing).toEqual([]);
    expect(fake.data.get('risu:chat')).toEqual({ risupotWikiScopeId: expect.any(String) });
  }, 30_000);

  // Opening its screen needs a real document, which only a browser run gives.
  it('loads DiaryLog and registers its entry', async () => {
    const fake = await load('diarylog/DiaryLog.min.js');
    await vi.waitFor(() => expect(fake.menus.at(-1)).toEqual([{ id: expect.any(String), label: 'DiaryLog' }]), { timeout: 5000 });
    expect(fake.missing).toEqual([]);
  }, 30_000);
});
