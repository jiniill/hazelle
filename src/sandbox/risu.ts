import { deviceMethod } from '../tool-api/protocol';
import { isBinary } from '../tool-api/manifest';
import { LIMITS } from '../tool-api/limits';
import { fromBase64, toBase64 } from '../base64';
import type { pageLayer } from './layer';
import { RISU_ABSENT, RISU_DATABASE_GAPS, RISU_DECLINED, RISU_NODE_GAPS, RISU_REPLACERS, risuHas } from '../tool-api/risu-methods';
import { risuAsset } from '../tool-api/risu-assets';
import { risuRegex } from '../tool-api/risu-regex';
import { readRisuLore, risuLore } from '../tool-api/risu-lore';
import { asWritten, keep, keptOf, type Kept, type Written } from './risu-written';

// Risu v3 shapes stay in this adapter over `api`, never in tool-api/protocol.ts (research/risu-plugin-adapter-plan.md §3).
// Unmapped calls throw; declined methods read as undefined for typeof guards. Both report to 점검.

type Callback = () => unknown;
type MessageAction = (message: { chatId: string; index: number }) => unknown;
type Replacer = (content: never, type: string) => unknown;
type Intercepter = (body: unknown, type: string) => unknown;
type Handler = (content: string) => unknown;
type Listener = (arg: { char: unknown; chat: unknown; characterIndex: number; chatIndex: number; messageIndex: number }) => unknown;
type Scope = Record<string, unknown>;

// A text's number. Chat ids are hashed for stable plugin keys, but characters use real character-list indices:
// plugins assign characters[index], where hashes would create huge sparse arrays (Asset Maid, 2026-10).
const hashed = (text: string) => {
  let hash = 2166136261;
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 16777619);
  return hash >>> 1;
};

const loreEntry = (entry: Hazelle.LoreEntry) => ({ ...risuLore({ name: entry.name, keys: entry.keys, content: entry.text, constant: entry.always, secondaryKeys: entry.secondaryKeys, insertionOrder: entry.order, selective: entry.selective, useRegex: entry.regex }, ', '), disabled: !entry.on });

// The path Risu names an asset by. One this plugin saved is named by its bytes (Assets), under the .png Risu's
// saveAsset answers whatever the bytes are; any other of the character's, by its id.
const SAVED = /^[0-9a-f]{64}$/;
const savedPath = (name: string) => `assets/${name}.png`;
const savedName = (path: string) => {
  const name = path.startsWith('assets/') && path.endsWith('.png') ? path.slice('assets/'.length, -'.png'.length) : '';
  return SAVED.test(name) ? name : null;
};
const assetOf = ({ id, name, type, saved }: Hazelle.CardAsset) => {
  const [, , extension] = risuAsset(name, '', type);
  return risuAsset(name, saved === null ? `assets/${id}.${extension}` : savedPath(saved), type);
};
const ownLore = (lorebook: Hazelle.LoreEntry[], kind: Hazelle.LoreEntry['owner']['kind']) => lorebook.filter(({ owner }) => owner.kind === kind);
// A lorebook's own entries as the plugin reads them: one it wrote, as it wrote it (asWritten), by its name, which
// names no one entry where two hold it.
const loreRead = (entry: Hazelle.LoreEntry, kept?: Written) => asWritten(kept, loreEntry(entry), (written) => loreEntry({ ...entry, ...fromLore(written) }));
const loreOf = (entries: Hazelle.LoreEntry[], wrote: Map<string, Written>) =>
  entries.map((entry) => loreRead(entry, wrote.has(entry.name) && entries.filter(({ name }) => name === entry.name).length === 1 ? wrote.get(entry.name) : undefined));
// A message's time is its version's, which an edit stamps anew: it reads as written while the text is the one written.
const messageOf = (message: Hazelle.Message, kept?: Kept['message'][string]) => asWritten(kept?.as, { role: message.role, data: message.raw, time: message.time, chatId: message.id },
  (written) => ({ role: written.role === 'user' ? 'user' as const : 'char' as const, ...(kept!.of === hashed(message.raw) && { time: message.time }) }));
// The fields of a message a write takes or Hazelle makes itself; another on a message the write adds is told to 점검,
// since the added message has no id yet to keep it by.
const MESSAGE_KEYS = new Set(['role', 'data', 'time', 'chatId']);

const character = (card: Hazelle.Card, lorebook: Hazelle.LoreEntry[], wrote: Map<string, Written>) => ({
  chaId: card.id, type: 'character', name: card.name, ...(card.nickname !== null && { nickname: card.nickname }), desc: card.description, personality: card.personality,
  scenario: card.scenario, firstMessage: card.greeting ?? '', alternateGreetings: card.alternates, exampleMessage: card.exampleDialogue, systemPrompt: card.systemPrompt,
  replaceGlobalNote: card.postHistoryInstructions, additionalText: card.additionalText, additionalData: { creator: card.creator, character_version: card.version }, creatorNotes: card.creatorNotes, tags: card.tags,
  globalLore: loreOf(ownLore(lorebook, 'character'), wrote), customscript: card.scripts.map(risuRegex), additionalAssets: card.assets.map(assetOf),
});

// The keys of character a write takes, by the Card field each lands in; another that changed is told to 점검.
const CARD_FIELDS = { name: 'name', desc: 'description', personality: 'personality', scenario: 'scenario', firstMessage: 'greeting', creatorNotes: 'creatorNotes', tags: 'tags' } as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// localLore: the chat's own lorebook. scriptstate: its variables, under Risu's $ names.
const chatOf = (id: string, messages: Hazelle.Message[], lorebook: Hazelle.LoreEntry[], variables: [string, string][], wrote: ReturnType<typeof keptOf>) => ({
  id, message: messages.map((message) => messageOf(message, wrote.message.get(message.id))),
  localLore: loreOf(ownLore(lorebook, 'chat'), wrote.lore),
  scriptstate: Object.fromEntries(variables.map(([name, value]) => [`$${name}`, value])),
});
type RisuChat = ReturnType<typeof chatOf>;
type Listed = Pick<NonNullable<Awaited<ReturnType<Hazelle.Api['chats']>>>[number], 'id' | 'name'>;
// Risu's lore has no enabled flag; loreEntry's disabled is the only one a plugin meets.
// The fields past the first five are written only where the entry holds them: one a plugin made without them leaves
// the user's as they are.
function fromLore(entry: Record<string, unknown>): Hazelle.LoreWrite {
  const { name, keys, content, constant, secondaryKeys, selective, useRegex } = readRisuLore(entry, (value) => String(value ?? ''));
  return {
    name, keys, text: content, always: constant, on: entry.disabled !== true,
    ...(typeof entry.secondkey === 'string' && { secondaryKeys }), ...(typeof entry.selective === 'boolean' && { selective }), ...(typeof entry.useRegex === 'boolean' && { regex: useRegex }),
    ...(typeof entry.insertorder === 'number' && Number.isFinite(entry.insertorder) && { order: entry.insertorder }),
  };
}
const sameLore = (a: Hazelle.LoreWrite, b: Hazelle.LoreEntry) =>
  a.text === b.text && a.always === b.always && a.on === b.on && a.keys.join('\n') === b.keys.join('\n')
  && (a.secondaryKeys === undefined || a.secondaryKeys.join('\n') === b.secondaryKeys.join('\n')) && (a.selective ?? b.selective) === b.selective && (a.regex ?? b.regex) === b.regex && (a.order ?? b.order) === b.order;
// The keys of a chat a write takes.
const CHAT_KEYS = new Set(['id', 'message', 'localLore', 'scriptstate']);
// Risu's other fields of a chat (upstream Chat, read 2026-11-14), which Hazelle does not take: each told to 점검 when
// written. A key that is neither is the plugin's own, kept with the chat and its branches as Risu keeps it (CHAT_OWN).
const CHAT_UNTAKEN = new Set([
  'note', 'name', 'sdData', 'supaMemoryData', 'hypaV2Data', 'lastMemory', 'suggestMessages', 'isStreaming', 'activeStreamingDisplayOptimizationMode', 'modules',
  'bindedPersona', 'fmIndex', 'hypaV3Data', 'folderId', 'lastDate', 'bookmarks', 'bookmarkNames', 'useLocallySetGlobalVariables', 'GLGlobalVariables', 'onboardingDone',
]);
const CHAT_OWN = 'risu:chat';
// Where the plugin's writings (Kept) are stored: a chat's with the chat, as its own keys are, and a character's in the
// plugin's storage under this and the character's id.
const WROTE = 'risu:wrote';

const MODEL_ROLES = new Set(['system', 'user', 'assistant']);
// A Response with one of these statuses throws when given a body.
const NULL_BODY = new Set([204, 205, 304]);

// Risu's script handler modes on Hazelle's stages, each after the bot's Lua as Risu runs them (processScriptFull):
// display per message shown, output on the reply, input on the message sent, process on each chat message of the request.
const STAGES = { display: 'showing', output: 'replying', input: 'sending', process: 'requesting' } as const;
type Mode = keyof typeof STAGES;
// Risu's word for a request's wire, as its fetch hands it to a body intercepter: unstreamed, then streamed. A later round
// of a tool exchange and a batch go by the same words here. Risu's own fetch hands a streamed body, and Gemini's every
// body, as JSON text, and any other as an object.
const INTERCEPTED: Record<Hazelle.Wire['format'], [string, string]> = {
  'chat-completions': ['openai_basic', 'openai_streaming'],
  responses: ['openai_response_api', 'openai_response_api_streaming'],
  'anthropic-messages': ['anthropic_http', 'anthropic_streaming'],
  gemini: ['gemini_base', 'gemini_base_stream'],
};

// setup: null with no chat open, which leaves out the keys built from it; the selected persona is then the account's.
type Reads = { account(): Promise<Hazelle.Account>; setup(): Promise<Hazelle.Setup | null>; lorebook(): Promise<Hazelle.LoreEntry[]>; characters(): Promise<unknown[]>; made: Hazelle.Api['modules'] };
// A module of the plugin's own making as Risu holds one: its file, with each picture's path.
const madeFile = ({ file, assets }: Hazelle.MadeModule) => ({ ...file, assets: assets.map(assetOf) });
const isMade = (made: Hazelle.MadeModule[] | null, id: string) => made?.some((each) => each.id === id) === true;
// Those of them on for every chat, by the id its file gives each.
const alwaysOf = (made: Hazelle.MadeModule[]): unknown[] => made.flatMap(({ always, file }) => (always ? [file.id] : []));
// The keys of Risu's database a plugin let make modules may write.
const MODULE_KEYS = new Set(['modules', 'enabledModules']);
const persona = async (read: Reads) => {
  const { personas } = await read.account();
  const setup = await read.setup();
  const id = setup ? setup.persona : personas.find(({ current }) => current)?.id;
  return personas.find((each) => each.id === id);
};
const API_VERSION = '3.0';
// Risu's folders are one level deep, so a folder another holds follows it as one of its own. Risu's colour and picture
// of a folder are left out: Hazelle's folder has neither.
const folderOrder = ({ id, name, folders, characters }: Hazelle.ShelfFolder): unknown[] => [{ id, name, data: characters }, ...folders.flatMap(folderOrder)];
// Of Risu's plugin, what holds its code and settings, which Hazelle tells no plugin (Account plugins), the plugin's own
// entry too, whose settings are getArgument's: each reads undefined, told when read, and is not enumerable, so no copy
// handed back carries it (as chatless).
const PLUGIN_WITHHELD = ['script', 'arguments', 'realArg'];
// The keys of Risu's database getDatabase builds; any other is left out, so a plugin's guard on it holds, and told to
// 점검 where Risu answers it (RISU_DATABASE_GAPS).
const DATABASE: Record<string, (read: Reads, tell: (name: string) => void) => Promise<unknown>> = {
  username: async (read) => (await persona(read))?.name,
  personaPrompt: async (read) => (await persona(read))?.description,
  personas: async (read) => (await read.account()).personas.map(({ id, name, description, picture }) => ({ id, name, personaPrompt: description, icon: picture ?? '' })),
  selectedPersona: async (read) => {
    const selected = await persona(read);
    return selected && (await read.account()).personas.indexOf(selected);
  },
  characters: (read) => read.characters(),
  // As the library lists them in its own order, each character by its chaId.
  characterOrder: async (read) => {
    const { shelf } = await read.account();
    return [...shelf.folders.flatMap(folderOrder), ...shelf.loose];
  },
  // version: the API Risu runs one by, which is 3.0 for every one the adapter runs. enabled: it runs in the open chat,
  // and with none open, it is on for every chat.
  plugins: async (read, tell) => {
    const [{ plugins }, setup] = await Promise.all([read.account(), read.setup()]);
    return plugins.map(({ id, name, displayName, version, always, risu, talks }) => Object.defineProperties({
      name, displayName, ...(version && { versionOfPlugin: version }), ...(risu && { version: API_VERSION }), enabled: setup ? setup.modules.some((module) => module.id === id) : always, allowedIPC: talks,
    }, Object.fromEntries(PLUGIN_WITHHELD.map((key) => [key, { get: () => { tell(`getDatabase:plugins.${key}`); return undefined; } }]))));
  },
  maxContext: async (read) => (await read.setup())?.limits.context ?? undefined,
  maxResponse: async (read) => (await read.setup())?.limits.reply ?? undefined,
  // The modules on in the chat, and whole, by the id its file gave each, every one the plugin made (//@uses modules).
  modules: async (read) => {
    const setup = await read.setup();
    const made = await read.made();
    const lorebook = setup ? await read.lorebook() : [];
    const on = setup?.modules.filter(({ id }) => !isMade(made, id))
      .map(({ id, name, regex }) => ({ id, name, lorebook: lorebook.filter(({ owner }) => owner.kind === 'module' && owner.id === id).map(loreEntry), regex: regex.map(risuRegex) }));
    return made ? [...(on ?? []), ...made.map(madeFile)] : on;
  },
  // One the plugin made is among them while it is on for every chat, which is what a write of the list turns on or off.
  enabledModules: async (read) => {
    const made = await read.made();
    const on = (await read.setup())?.modules.flatMap(({ id }) => (isMade(made, id) ? [] : [id]));
    return made ? [...(on ?? []), ...alwaysOf(made)] : on;
  },
  // Every module on in the chat is in enabledModules, a conversation prompt's own included, which leaves Risu's list of
  // modules a preset turns on besides them empty.
  moduleIntergration: async (read) => ((await read.setup()) ? '' : undefined),
  // Risu's getDatabase never answers it (allowedDbKeys); a preset's regex is a module here, in modules.
  presetRegex: async () => undefined,
};
const once = <T>(read: () => Promise<T>) => {
  let held: Promise<T> | undefined;
  return () => held ??= read();
};

// Risu's SafeClassArray (Risuai.d.ts): at and length answer asynchronously, and unwarpSafeArray hands out the items.
const ITEMS = Symbol('items');
const safeArray = <T>(items: T[]) => ({ [ITEMS]: items, at: async (index: number) => items.at(index), length: async () => items.length, push: async (item: T) => { items.push(item); } });

// How long a watched chat screen waits to be shown anew, so a run of redraws is one.
const REDRAWN_EVERY = 100;

// Run as an async function body for top-level await and private declarations (Risu apiV3/factory.ts).
// Keep the trailing newline so a closing line comment cannot swallow the brace.
export const risuScript = (code: string) => `(async () => {${code}\n})()`;

// Installs Risuai, risuai and the dialog shims into scope; answers the frame's stop, which runs onUnload callbacks.
export function installRisu(api: Hazelle.Api, scope: Scope, layerOf: typeof pageLayer): () => void {
  const frame = api.frame!;
  const told = new Set<string>();
  const tell = (name: string) => { if (told.has(name)) return; told.add(name); frame.missing(name); };
  // The plugin's own layer over the chat (design §6.10), made when the app first lays it or the plugin first reaches
  // for its page.
  let layer: ReturnType<typeof pageLayer> | null = null;
  // A member of Risu's SafeElement that a node of the chat's screen lacks, or refuses, would place the app's page, write
  // it or listen on it: told to 점검 by which, so a plugin that stops there is not silent. A name Risu lacks too is not.
  const gap = (member: string) => {
    const what = RISU_NODE_GAPS.get(member);
    if (what) tell(what);
  };
  const layered = () => layer ??= layerOf(safeArray, frame.layer, frame.missed, gap, async (row, node) => {
    const chat = await current();
    return chat ? frame.place(chat.id, row, node) : null;
  }, async () => {
    const chat = await current();
    return chat ? frame.composer(chat.id) : null;
  }, async (row, height) => {
    const chat = await current();
    if (!chat) throw new Error('No chat is open');
    await frame.room(chat.id, row, height);
  });
  frame.layered((on, theme) => {
    if (!on && !layer) return;
    layered().lay(on, theme);
    if (on) void frame.look().then((look) => look && layered().wear(look.colors));
  });
  frame.pressed((press) => layer?.pressed(press));
  frame.roomed((rooms) => layer?.roomed(rooms));
  // A name Risu itself lacks fails in Risu's own words (its apiV3/factory.ts), which a plugin written for a fork's
  // extra call reads to fall back (Asset Maid's saveFile).
  const refuse = (name: string): never => {
    tell(name);
    if (!risuHas(name)) throw new Error(`API method ${name} not found`);
    throw new Error(`Risu API '${name}' is not available in Hazelle${RISU_ABSENT.has(name) ? `: ${RISU_ABSENT.get(name)}` : ''}`);
  };
  // Risu's character holds every chat of it. Hazelle lists them to a plugin the user let read them (//@uses chats), each
  // by its id and name: the rest of one is getChatFromIndex's, and reading it in the list is told to 점검. To any other
  // plugin chats reads undefined, told when read, and is not enumerable, so no copy handed back carries it: a partial
  // list would let a plugin that prunes by it (RisuPot's orphan cleanup) delete what it does not see, so only the open
  // chat's character holds a chat, that one (characterOf).
  const chatless = <T extends object>(value: T) => Object.defineProperty(value, 'chats', { get: () => { tell('character.chats'); return undefined; } });
  const listed = ({ id, name }: Listed) => Object.defineProperties({ id, name }, Object.fromEntries([...CHAT_KEYS].filter((key) => key !== 'id').map((key) => [key, { get: () => { tell('character.chats:whole'); return undefined; } }])));
  // The chat of a turn stage while its handlers run, by chat id since one frame serves every chat: Risu's calls then
  // read the turn, with what the bot's scripts wrote in it, and what they write lands with it. A translation can
  // overlap a turn. Remove each finished handler even when another handler started after it.
  const staged = new Map<string, Hazelle.Chat[]>();
  const during = async <T>(chat: Hazelle.Chat, run: () => Promise<T>) => {
    const active = staged.get(chat.id) ?? [];
    active.push(chat);
    staged.set(chat.id, active);
    try { return await run(); } finally {
      active.splice(active.indexOf(chat), 1);
      if (!active.length) staged.delete(chat.id);
    }
  };
  // saved: the frame's own chat, where the story is written at once as Risu writes it; a turn's chat refuses it.
  const both = async () => {
    const saved = await frame.chat();
    return saved && { saved, chat: staged.get(saved.id)?.at(-1) ?? saved };
  };
  const current = async () => (await both())?.chat ?? null;
  const buttons = new Map<string, { label: string; run: Callback }>();
  const messageActions = new Map<string, { label: string; run: MessageAction }>();
  // Where each chatId handed out was, as read: a picture often lands after the user moved to another chat, whose messages
  // the frame's chat then reads instead.
  const places = new Map<string, { chat: Hazelle.Chat; at: Hazelle.At }>();
  const place = (chat: Hazelle.Chat, { index, id, version }: Hazelle.At) => places.set(id, { chat, at: { index, id, version } });
  // What each scriptstate handed out held, by name, and each chat and its message list, by message id: a write is
  // compared with what the plugin read, so a variable the bot's scripts changed since is not written back, and only a
  // message the plugin was handed can be one it removed.
  const handed = new WeakMap<object, Map<string, string>>();
  const chatWrote = async (chat: Hazelle.Chat | Hazelle.ChatRead) => keptOf(await chat.data.get<Kept>(WROTE));
  const cardKey = (card: Hazelle.Card) => `${WROTE}:${card.id}`;
  const cardWrote = async (card: Hazelle.Card) => keptOf(await api.storage.get(cardKey(card)) as Kept | undefined);
  // name: as the list names the chat, where the plugin is let read the list.
  const read = async (chat: Hazelle.Chat | Hazelle.ChatRead, lorebook?: Hazelle.LoreEntry[], name?: string) => {
    const [messages, own, wrote, lore, variables] = await Promise.all([chat.messages(), chat.data.get<Record<string, Hazelle.Json>>(CHAT_OWN), chatWrote(chat), lorebook ?? chat.lorebook(), chat.variables.entries()]);
    if ('edit' in chat) for (const message of messages) place(chat, message);
    const risu = { ...own, ...chatOf(chat.id, messages, lore, variables, wrote), ...(name !== undefined && { name }) };
    handed.set(risu.scriptstate, new Map(Object.entries(risu.scriptstate)));
    const texts = new Map(messages.map(({ id, raw }) => [id, raw]));
    for (const holder of [risu, risu.message]) handed.set(holder, texts);
    return risu;
  };
  // Merge Risu button places into one deduplicated menu; splitting would strand side-menu-only actions.
  const listedButtons = () => {
    const labels = new Set<string>();
    return [...buttons].flatMap(([id, { label }]) => labels.has(label) ? [] : (labels.add(label), [{ id, label }]));
  };
  const listedActions = () => [...messageActions].map(([id, { label }]) => ({ id, label }));
  // Risu's MCP modules of this plugin, by identifier: the tools they list are the plugin's tools for the chat model
  // (Hazelle.Frame functions), read anew when one is registered or taken away, each called at the module that listed it.
  type Mcp = { list(): Promise<{ name: string; description?: string; inputSchema?: { [key: string]: Hazelle.Json } }[]>; call(name: string, args: unknown): Promise<{ type: string; text?: string }[]> };
  const mcps = new Map<string, Mcp>();
  let offered = new Map<string, Mcp>();
  const offer = async () => {
    const next = new Map<string, Mcp>();
    const items = [];
    for (const mcp of mcps.values()) {
      // MCP lets a tool go undescribed; the model is then told its name alone.
      for (const { name, description, inputSchema } of await mcp.list()) {
        items.push({ name, description: description?.trim() ? description : name, ...(inputSchema && { parameters: inputSchema }) });
        next.set(name, mcp);
      }
    }
    await frame.functions(items);
    offered = next;
  };
  // Risu's plugin channels: a channel holds one listener, the last added.
  const channels = new Map<string, (message: Hazelle.Json, from: { sender: string; channel: string }) => unknown>();
  frame.heard((sender, channel, message) => press(() => channels.get(channel)?.(message, { sender, channel })));
  const settings = new Map<string, Callback>();
  const replacers = { beforeRequest: new Set<Replacer>(), afterRequest: new Set<Replacer>() };
  const intercepters = new Map<string, Intercepter>();
  const handlers: Record<Mode, Set<Handler>> = { display: new Set(), output: new Set(), input: new Set(), process: new Set() };
  const listeners = new Set<Listener>();
  const unloads: Callback[] = [];
  const onUnload = async (callback: Callback) => { unloads.push(callback); };
  // The chat's screen in the root document (layer.ts): the open chat's messages as Risu's rows, the greeting first,
  // shown anew at the next look into it once the app says the rows read last were drawn anew, and at once for a plugin
  // that watches.
  let redraws = 0;
  let shown = -1;
  let showing: Promise<void> | null = null;
  let watching = false;
  let due: ReturnType<typeof setTimeout> | null = null;
  const show = async () => {
    const at = redraws;
    const chat = await current();
    const messages = chat ? await chat.messages() : [];
    const { css, rows: [greeting, ...drawn] } = chat ? await frame.rendered(chat.id, [null, ...messages.map(({ index, id, version }) => ({ index, id, version }))]) : { css: '', rows: [null] };
    const row = ({ html, text }: Omit<Hazelle.Rendered, 'css'>) => ({ html, text });
    layered().screen.show([...(greeting ? [{ index: -1, id: '', ...row(greeting) }] : []), ...messages.flatMap(({ index, id }, each) => (drawn[each] ? [{ index, id, ...row(drawn[each]) }] : []))], css);
    // With no chat open nothing was read that the app would tell of, so the next look asks again.
    shown = chat ? at : -1;
  };
  const screen = async () => {
    if (shown !== redraws) await (showing ??= show().finally(() => { showing = null; }));
    return layered().screen;
  };
  frame.redrawn(() => {
    redraws += 1;
    if (watching) due ??= setTimeout(() => { due = null; void screen().catch((error: unknown) => console.error(error)); }, REDRAWN_EVERY);
  });
  // Risu does not await a button or setting; holding the tool's lane for a whole screen would stall its other events.
  const press = (run: Callback | undefined) => { if (run) void Promise.resolve().then(run).catch((error: unknown) => console.error(error)); };

  const characterAt = async (id: string) => (await api.account()).characters.findIndex((each) => each.id === id);
  // A chat's number among its character's, as Risu's: its place in the list the plugin is let read, and with no list a
  // hash of its id, which stays.
  const numbered = (list: Listed[] | null, id: string) => (list ? list.findIndex((each) => each.id === id) : hashed(id));
  const opened = async () => {
    const open = await both();
    const card = open && await open.chat.card();
    const [list, characterIndex] = card ? await Promise.all([api.chats(card.id), characterAt(card.id)]) : [null, -1];
    return open && { ...open, card, list, characterIndex, chatIndex: numbered(list, open.chat.id) };
  };
  type Opened = NonNullable<Awaited<ReturnType<typeof opened>>>;
  // Risu's character of a chat, with its chats as the plugin is let read them: the list, this chat whole at its place,
  // which chatPage is. With no list chats holds this chat alone, which chatPage answers and takes too: it is
  // getCurrentChatIndex's number as in Risu, a hash far past the list's end, and a list that long would hang a plugin
  // that walks it.
  const characterOf = async (chat: Hazelle.Chat, card: Hazelle.Card, list: Listed[] | null) => {
    const lorebook = await chat.lorebook();
    const chatPage = numbered(list, chat.id);
    const whole = await read(chat, lorebook, list?.[chatPage]?.name);
    const chats: (typeof whole | Listed)[] = list ? list.map((each, at) => (at === chatPage ? whole : listed(each))) : [whole];
    if (!list) Object.setPrototypeOf(chats, Object.create(Array.prototype, { [chatPage]: { get: () => chats[0], set: (next: RisuChat) => { chats[0] = next; } } }) as object);
    return { ...character(card, lorebook, (await cardWrote(card)).lore), chatPage, chats };
  };
  const at = async (characterIndex: number, chatIndex: number) => {
    const open = await opened();
    return open && open.characterIndex === characterIndex && open.chatIndex === chatIndex ? open : null;
  };
  // Risu's database holds every character whole. Here the open chat's is as getCharacter answers it, so a plugin that
  // finds it there by its index reads the same (Asset Maid), and any other its id and name with its chats as listed.
  // To a plugin not let read them, chats is undefined on every one of them, the open chat's too (chatless).
  const databaseCharacters = async () => {
    const open = await opened();
    return Promise.all((await api.account()).characters.map(async ({ id, name }) => {
      if (open?.card?.id === id) return open.list ? characterOf(open.chat, open.card, open.list) : chatless({ ...character(open.card, await open.chat.lorebook(), (await cardWrote(open.card)).lore), chatPage: open.chatIndex });
      const chats = await api.chats(id);
      return chats ? { chaId: id, type: 'character', name, chats: chats.map(listed) } : chatless({ chaId: id, type: 'character', name });
    }));
  };
  // A Risu chat written back onto the open one. Omitted localLore entries stay (the native upsert replaces by name),
  // told to 점검. A variable left out of the scriptstate handed out is unset; left out of another object, a copy or
  // one the plugin made, it may be one the bot's scripts wrote since, so it stays, told. A message or an entry written
  // otherwise than it read is kept as written (risu-written.ts), for as long as the chat holds it.
  const writeChat = async (name: string, path: string, { chat, saved, list, chatIndex }: Opened, value: { message: ({ role: string; data: string; chatId?: string } & Record<string, unknown>)[]; localLore?: Record<string, unknown>[]; scriptstate?: Record<string, unknown> }) => {
    const messages = await saved.messages();
    // A message is removed only when the plugin was handed it and left its chatId out, those it kept leading the list in
    // their order: one that landed since it read the chat is none of its to remove, and a list with no such record, a
    // copy or one the plugin made, is read in place, where a shorter one is refused.
    const texts = handed.get(value) ?? handed.get(value.message);
    const ids = new Set(value.message.map(({ chatId }) => chatId));
    const gone = new Set([...texts?.keys() ?? []].filter((id) => !ids.has(id)));
    const kept = [...texts?.keys() ?? []].filter((id) => ids.has(id));
    if (gone.size ? !kept.every((id, at) => value.message[at]!.chatId === id) : !texts && value.message.length < messages.length) throw new Error(`Risu API '${name}' cannot remove messages it cannot tell apart in Hazelle`);
    // The plugin's own keys: those of the chat it was handed are all it holds; another object's join what is held.
    const own: Record<string, Hazelle.Json> = {};
    for (const [key, held] of Object.entries(value)) {
      if (CHAT_KEYS.has(key) || (list && key === 'name' && (held as unknown) === list[chatIndex]?.name)) continue;
      const json = CHAT_UNTAKEN.has(key) || held === undefined ? undefined : JSON.stringify(held);
      if (json === undefined) tell(`${name}:${path}${key}`);
      else own[key] = JSON.parse(json) as Hazelle.Json;
    }
    const stored = await chat.data.get<Record<string, Hazelle.Json>>(CHAT_OWN) ?? {};
    const next = handed.has(value) ? own : { ...stored, ...own };
    if (JSON.stringify(next) !== JSON.stringify(stored)) chat.data.set(CHAT_OWN, next);
    for (const id of gone) texts!.delete(id);
    for (const message of messages) if (gone.has(message.id)) saved.remove(message.index);
    const places = messages.filter(({ id }) => !gone.has(id));
    const wrote = await chatWrote(chat);
    value.message.forEach((message, at) => {
      const held = places[at];
      if (!held) {
        saved.add(message.role === 'user' ? 'user' : 'char', message.data);
        for (const key of Object.keys(message)) if (!MESSAGE_KEYS.has(key)) tell(`${name}:${path}message.${key}`);
        return;
      }
      if (message.data !== held.raw) saved.edit(held.index, message.data);
      if (!same(message, messageOf(held, wrote.message.get(held.id)))) wrote.message.set(held.id, { of: hashed(message.data), as: keep(message, 'data') });
    });
    const live = new Set(places.map(({ id }) => id));
    for (const id of wrote.message.keys()) if (!live.has(id)) wrote.message.delete(id);
    if (value.scriptstate) {
      const read = handed.get(value.scriptstate);
      const before = read ?? new Map((await chat.variables.entries()).map(([key, held]) => [`$${key}`, held]));
      for (const [key, held] of Object.entries(value.scriptstate)) {
        if (!key.startsWith('$') || held === undefined) { tell(`${name}:${path}scriptstate.${key}`); continue; }
        const text = typeof held === 'string' ? held : JSON.stringify(held);
        if (text === before.get(key)) continue;
        chat.variables.set(key.slice(1), text);
        before.set(key, text);
      }
      const gone = [...before.keys()].filter((key) => !Object.hasOwn(value.scriptstate!, key));
      if (!read && gone.length) tell(`${name}:${path}scriptstate.remove`);
      for (const key of read ? gone : []) {
        chat.variables.delete(key.slice(1));
        read!.delete(key);
      }
    }
    if (value.localLore) {
      const lore = new Map(ownLore(await chat.lorebook(), 'chat').map((entry) => [entry.name, entry]));
      const names = new Set<string>();
      for (const written of value.localLore) {
        const entry = fromLore(written);
        const held = lore.get(entry.name);
        names.add(entry.name);
        if (!held || !sameLore(entry, held)) chat.writeLore(entry);
        if (!held || !same(written, loreRead(held, wrote.lore.get(entry.name)))) wrote.lore.set(entry.name, keep(written, 'content'));
      }
      if ([...lore.keys()].some((name) => !names.has(name))) tell(`${name}:${path}localLore.remove`);
      for (const name of wrote.lore.keys()) if (!lore.has(name) && !names.has(name)) wrote.lore.delete(name);
    }
    wrote.save((kept) => chat.data.set(WROTE, kept));
  };
  // The entries of a character's written lorebook that are new or changed. One written back as it was read is no
  // write, so the entries a card names alike or leaves unnamed stay as they are; of the rest, a name the lorebook or
  // the write holds twice names no one entry and is told to 점검, as is an entry the write left out, which stays. Keys
  // the plugin did not touch stay as the user wrote them, where Risu's one string would split them anew. before: the
  // entry of its name it is written over.
  const cardLore = (told: string, held: Hazelle.LoreEntry[], written: Record<string, unknown>[], wrote: Map<string, Written>) => {
    const reads = loreOf(held, wrote);
    const left = held.map((entry, at) => ({ entry, read: reads[at]! }));
    const changed = written.filter((entry) => {
      const at = left.findIndex(({ read }) => same(read, entry));
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    }).map((entry) => ({ entry, next: fromLore(entry) }));
    const named = (name: string) => held.filter((entry) => entry.name === name).length;
    const writes = changed.flatMap(({ entry, next }) => {
      const before = left.find((each) => each.entry.name === next.name);
      if (changed.filter((each) => each.next.name === next.name).length > 1 || named(next.name) > (before ? 1 : 0)) { tell(`${told}.name`); return []; }
      return [{ entry, before: before?.entry, next: before && before.read.key === entry.key ? { ...next, keys: before.entry.keys } : next }];
    });
    if (left.some(({ entry }) => !changed.some(({ next }) => next.name === entry.name))) tell(`${told}.remove`);
    return writes;
  };
  const storage = (prefix: string) => {
    const keys = async () => (await frame.storage.keys()).filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
    return {
      getItem: async (key: string) => (await frame.storage.get(prefix + key)) ?? null,
      // Risu keeps whatever object it is handed, undefined fields included (selection-hero's drafts); the native store
      // takes JSON, so they drop out as a save would drop them.
      setItem: async (key: string, value: unknown) => {
        if (isBinary(value)) {
          // Structured clone would otherwise send the entire backing buffer of a view.
          const bytes = value instanceof Uint8Array && value.byteLength !== value.buffer.byteLength ? value.slice() : value;
          return frame.storage.set(prefix + key, bytes);
        }
        if (ArrayBuffer.isView(value)) throw new TypeError('Use a Uint8Array to store binary data');
        return frame.storage.set(prefix + key, JSON.parse(JSON.stringify(value)) as Hazelle.Json);
      },
      removeItem: (key: string) => frame.storage.delete(prefix + key),
      keys,
      clear: async () => { for (const key of await keys()) await frame.storage.delete(prefix + key); },
      key: async (at: number) => (await keys())[at] ?? null,
      length: async () => (await keys()).length,
    };
  };
  // nativeFetch over the tool's fetch, which the relay carries: a refusal rejects as a failed fetch does, and the answer
  // is a Response made here, with a stream pulled as the plugin reads it. A body that is no text (a form, a blob, bytes) goes
  // as the bytes fetch itself would send, under the content type it would name.
  const localFetch = typeof scope.fetch === 'function' ? (scope.fetch as typeof fetch).bind(scope) : null;
  const fetchOf = async (url: string | URL, init: RequestInit = {}) => {
    if (localFetch && /^(?:blob|data):/i.test(String(url))) return localFetch(url, init);
    init.signal?.throwIfAborted();
    const method = (init.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST' && !deviceMethod(method)) throw new TypeError(`Failed to fetch: unsupported method ${method}`);
    if (init.body != null && method === 'GET') throw new TypeError('Failed to fetch: a GET carries no body');
    const headers = new Headers(init.headers);
    let body: string | Uint8Array | undefined;
    if (typeof init.body === 'string' || init.body instanceof Uint8Array) body = init.body;
    else if (init.body instanceof ArrayBuffer) body = new Uint8Array(init.body);
    else if (init.body != null) {
      const sent = new Request('https://body.invalid', { method: 'POST', body: init.body });
      body = new Uint8Array(await sent.arrayBuffer());
      const type = sent.headers.get('content-type');
      if (type && !headers.has('content-type')) headers.set('content-type', type);
    }
    const chat = await current();
    if (!chat) throw new TypeError('Failed to fetch: no chat is open');
    const follow = method === 'GET' && (init.redirect === undefined || init.redirect === 'follow');
    const answer = await frame.request(chat, String(url), { method, ...(follow && { follow }), headers: Object.fromEntries(headers), ...(body !== undefined && { body }), ...(init.signal && { signal: init.signal }) });
    if (!answer.ok) throw new TypeError(`Failed to fetch: ${answer.reason}${answer.code ? ` (${answer.code})` : ''}`);
    return new Response(NULL_BODY.has(answer.status) ? null : answer.body, { status: answer.status, headers: answer.headers });
  };
  // Let the browser handle local files with its own origin and URL checks. Normalize remote fetches (including
  // Request objects) before putting them through the same host as nativeFetch. No direct network fallback.
  if (localFetch) scope.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (/^(?:blob|data):/i.test(url)) return localFetch(input, init);
    if (!/^https?:\/\//i.test(url)) throw new TypeError('Failed to fetch: expected an absolute HTTP or HTTPS address');
    const request = new Request(input, init);
    if (request.credentials === 'include' || request.mode === 'same-origin') throw new TypeError('Failed to fetch: credentials are unavailable');
    request.signal.throwIfAborted();
    return fetchOf(request.url, { method: request.method, headers: request.headers, signal: request.signal, redirect: request.redirect, body: request.body && await request.arrayBuffer() });
  };
  // The three Risu stores are one synced tool storage here, each under its own prefix so their keys never meet.
  const local = storage('local:');
  const getArgument = async (key: string) => {
    const settings = await api.settings();
    return Object.hasOwn(settings, key) ? settings[key] : undefined;
  };
  const setArgument = (key: string, value: string | number) => api.setSetting(key, value);
  // Risu's translation cache, from each text translated to its translation, over the open chat's translations only, where
  // Risu's spans every chat.
  const translated = async () => {
    const chat = await current();
    return chat ? (await chat.messages()).flatMap(({ text, raw, translation }) => (translation ? [translation.sent ? { key: translation.text, value: raw } : { key: text, value: translation.text }] : [])) : [];
  };
  // Risu's database as getDatabase builds it, of the keys asked that it builds.
  const reading = async (): Promise<Reads> => {
    const chat = await current();
    return { account: once(() => api.account()), setup: once(async () => chat && chat.setup()), lorebook: once(async () => chat ? chat.lorebook() : []), characters: once(databaseCharacters), made: once(() => api.modules()) };
  };
  const database = async (keys: string[], reads: Reads) => {
    const built: Record<string, unknown> = {};
    for (const key of keys.filter((each) => Object.hasOwn(DATABASE, each))) {
      const value = await DATABASE[key]!(reads, tell);
      if (value !== undefined) built[key] = value;
    }
    return built;
  };
  const getCharacter = async () => { const open = await opened(); return open && open.card && characterOf(open.chat, open.card, open.list); };
  // Only the keys that changed from what getCharacter reads are written, as Risu's dbWrite asks before a write: under the
  // card's one answer, a refusal skipping it. Its chat is written as setChatToIndex writes one. Of its lorebook and its
  // assets a write adds and changes only: an asset joins by the path saveAsset answered, and one left out stays. An
  // entry is kept as written once the card took it, and the card is asked only for what changes it.
  const setCharacter = (name: string) => async (characterIndex: number | null, value: Record<string, unknown>) => {
    const open = await opened();
    const card = open?.card;
    if (!card) throw new Error(`Risu API '${name}' found no character in the open chat`);
    if (characterIndex !== null && characterIndex !== open.characterIndex) throw new Error(`Risu API '${name}' reaches only the open chat's character in Hazelle`);
    const lorebook = await open.chat.lorebook();
    const wrote = await cardWrote(card);
    const read = character(card, lorebook, wrote.lore);
    const held: Record<string, unknown> = { ...read, chatPage: open.chatIndex };
    const { chats, ...fields } = value as { chats?: Parameters<typeof writeChat>[3][] };
    const edit: Record<string, unknown> = {};
    for (const [key, written] of Object.entries(fields)) {
      if (same(written, held[key])) continue;
      if (Object.hasOwn(CARD_FIELDS, key)) edit[CARD_FIELDS[key as keyof typeof CARD_FIELDS]] = written;
      else if (key === 'globalLore' && Array.isArray(written)) {
        const taken = cardLore(`${name}:globalLore`, ownLore(lorebook, 'character'), written as Record<string, unknown>[], wrote.lore);
        const lore = taken.flatMap(({ before, next }) => (before && sameLore(next, before) ? [] : [next]));
        if (lore.length) edit.lore = lore;
        for (const { entry, next } of taken) wrote.lore.set(next.name, keep(entry, 'content'));
      } else if (key === 'additionalAssets' && Array.isArray(written)) {
        const among = (list: unknown[], [asset, path]: unknown[]) => list.some((each) => Array.isArray(each) && each[0] === asset && each[1] === path);
        if (read.additionalAssets.some((asset) => !among(written, asset))) tell(`${name}:additionalAssets.remove`);
        const assets = written.filter((asset): asset is unknown[] => Array.isArray(asset) && !among(read.additionalAssets, asset)).flatMap(([asset, path]) => {
          const saved = savedName(String(path));
          if (saved === null) tell(`${name}:additionalAssets.path`);
          return saved === null ? [] : [{ name: String(asset), saved }];
        });
        if (assets.length) edit.assets = assets;
      } else tell(`${name}:${key}`);
    }
    const answer = Object.keys(edit).length ? await open.chat.editCard(edit) : { ok: true as const };
    if (!answer.ok && answer.reason !== 'not-allowed') throw new Error(`Risu API '${name}' failed in Hazelle: ${answer.reason}`);
    if (answer.ok) await wrote.save((kept) => api.storage.set(cardKey(card), kept));
    const written = chats?.[open.list ? open.chatIndex : 0];
    if (written) await writeChat(name, 'chats.', open, written);
  };
  // Of Risu's database only the modules the plugin made are written, and which of them are on for every chat
  // (//@uses modules): one handed back as getDatabase read it is left as it is, and another key that changed fails the
  // write, each told to 점검. A module is the plugin's own by the id its file gives it, one no module read holds or
  // that of one it made; a picture of it joins by the path saveAsset answered.
  const setDatabase = (name: string) => async (value: Record<string, unknown>) => {
    const reads = await reading();
    const read = await database(Object.keys(value), reads);
    const changed = Object.keys(value).filter((key) => !same(value[key], read[key]));
    const made = changed.some((key) => MODULE_KEYS.has(key)) ? await reads.made() : null;
    const refused = (keys: string[]): never => {
      for (const key of keys) tell(`${name}:${key}`);
      throw new Error(`Risu API '${name}' cannot write ${keys.join(', ')} in Hazelle`);
    };
    const closed = changed.filter((key) => !made || !MODULE_KEYS.has(key));
    if (closed.length) refused(closed);
    if (!made) return;
    const own = new Set<unknown>(made.map(({ file }) => file.id));
    const held = (read.modules ?? []) as { id: unknown }[];
    const modules = (changed.includes('modules') ? value.modules as Record<string, unknown>[] : []).filter((module) => !held.some((each) => same(each, module)));
    if (modules.some(({ id }) => !own.has(id) && held.some((each) => each.id === id))) refused(['modules.other']);
    if (changed.includes('modules') && held.some(({ id }) => !(value.modules as { id: unknown }[]).some((each) => each.id === id))) refused(['modules.remove']);
    for (const { id } of modules) own.add(id);
    const always = alwaysOf(made);
    const [before, listed] = ('enabledModules' in value ? [read.enabledModules, value.enabledModules] : [always, always]) as [unknown[], unknown[]];
    if ([...listed.filter((id) => !before.includes(id)), ...before.filter((id) => !listed.includes(id))].some((id) => !own.has(id))) refused(['enabledModules.other']);
    const ids = new Map<unknown, string>(made.map(({ id, file }) => [file.id, id]));
    for (const { assets, ...file } of modules) {
      const pictures = (Array.isArray(assets) ? assets : []).flatMap((asset: unknown) => {
        const [picture, path] = Array.isArray(asset) ? asset : [];
        const saved = savedName(String(path));
        if (saved === null) tell(`${name}:modules.assets.path`);
        return saved === null ? [] : [{ name: String(picture), saved }];
      });
      ids.set(file.id, await api.saveModule(file as { [key: string]: Hazelle.Json }, pictures));
    }
    for (const [risu, id] of ids) if (listed.includes(risu) !== always.includes(risu)) await api.setModuleAlways(id, listed.includes(risu));
  };
  // Risu's own boxes: a notice is the chat's, and a question the browser's own dialog, which needs no chat open.
  const say = (tone: 'normal' | 'error') => (message?: unknown) => { void current().then((chat) => chat ? chat.say(String(message), tone) : console.log(message)); };
  const mapped: Scope = {
    apiVersion: API_VERSION,
    alert: async (message: string) => say('normal')(message),
    alertError: async (message: string) => say('error')(message),
    alertConfirm: async (message: string) => (scope.confirm as (message: string) => boolean)(String(message)),
    apiVersionCompatibleWith: [API_VERSION],
    getRuntimeInfo: async () => ({ apiVersion: API_VERSION, platform: 'hazelle', saveMethod: 'account' }),
    // Risu's repair of its character order, which here is the app's own and never out of step with the characters.
    checkCharOrder: async () => {},
    showContainer: async () => frame.show(),
    hideContainer: async () => frame.hide(),
    registerButton: async (arg: { name: string; id?: string }, callback: Callback) => {
      // As Risu throws: a button with no name (the label passed in the object's place) is one the app's menu refuses,
      // and every other button of the plugin with it.
      if (typeof arg?.name !== 'string' || !arg.name.trim()) throw new Error('name must be a non-empty string');
      const id = arg.id ?? crypto.randomUUID();
      buttons.set(id, { label: arg.name, run: callback });
      frame.menu(listedButtons());
      return { id };
    },
    registerSetting: async (_name: string, callback: Callback, _icon?: string, _iconType?: string, id = crypto.randomUUID()) => {
      settings.set(id, callback);
      return { id };
    },
    // Risu docks a panel of the plugin's HTML over the composer; here it is a box of the plugin's own layer (layer.ts).
    setChatPanel: async (content: string | null, options: { id?: string; className?: string } = {}) => {
      if (content !== null && typeof content !== 'string') throw new Error('content must be a string or null');
      const id = options.id || `${api.tool.name}:default`;
      layered().panel(id, content || null, options.className);
      return { id };
    },
    unregisterUIPart: async (id: string) => {
      settings.delete(id);
      if (buttons.delete(id)) frame.menu(listedButtons());
      layer?.panel(id, null);
    },
    addPluginChannelListener: async (channel: string, callback: (message: Hazelle.Json, from: { sender: string; channel: string }) => unknown) => { channels.set(channel, callback); },
    // Risu drops a word it does not deliver and says so on the console alone; one the user has not let out is told to 점검.
    postPluginChannelMessage: async (plugin: string, channel: string, message: unknown) => {
      await frame.tell(plugin, channel, message === undefined ? null : JSON.parse(JSON.stringify(message)) as Hazelle.Json).catch((error: unknown) => {
        if (!(error instanceof Error) || error.message !== 'not-allowed') throw error;
        tell('postPluginChannelMessage:closed');
      });
    },
    registerMCP: async ({ identifier }: { identifier: string }, getToolList: Mcp['list'], callTool: Mcp['call']) => {
      if (!String(identifier).startsWith('plugin:')) throw new Error("MCP module identifier must start with 'plugin:'.");
      const previous = mcps.get(identifier);
      mcps.set(identifier, { list: getToolList, call: callTool });
      try {
        await offer();
      } catch (error) {
        if (previous) mcps.set(identifier, previous);
        else mcps.delete(identifier);
        throw error;
      }
      listen('tool');
    },
    unregisterMCP: async (identifier: string) => { if (mcps.delete(identifier)) await offer(); },
    onUnload,
    registerPluginUnload: onUnload,
    log: async (message: string) => console.log(message),
    pluginStorage: storage('plugin:'),
    getLocalPluginStorage: async () => local,
    safeLocalStorage: storage('safe:'),
    getArgument,
    getArg: getArgument,
    setArgument,
    setArg: setArgument,
    unwarpSafeArray: async (array: ReturnType<typeof safeArray>) => array[ITEMS],
    // The plugin's own layer, which is what it finds as the page and where a box of its own goes, with the chat's screen
    // in it as a copy. The rest of the app's page is found nowhere (design §6.10). Its layer is looked into first: a
    // look that ends there asks the app for nothing.
    getRootDocument: async () => {
      const own = layered().document;
      const one = async (selector: string) => await own.querySelector(selector) ?? (await screen()).querySelector(selector);
      const every = async (selector: string) => safeArray([...(await screen()).querySelectorAll(selector), ...(await own.querySelectorAll(selector) as ReturnType<typeof safeArray>)[ITEMS]]);
      return { ...own, querySelector: one, querySelectorAll: every, getElementById: (id: string) => one(`#${CSS.escape(id)}`), getElementsByClassName: (name: string) => every(`.${CSS.escape(name)}`) };
    },
    // The app's colours where the plugin is shown, by Risu's names for them; its name is Risu's word for a scheme that is
    // none of its own.
    getColorScheme: async () => {
      const look = await frame.look();
      if (!look) throw new Error('Risu API \'getColorScheme\' has no answer in Hazelle while no screen shows this plugin');
      const { theme, colors } = look;
      return { name: 'custom', scheme: { bgcolor: colors.page, darkbg: colors.surface, borderc: colors.line, selected: colors.current, draculared: colors.warn, textcolor: colors.text, textcolor2: colors.muted, darkBorderc: colors.line, darkbutton: colors.surface, type: theme } };
    },
    // A watcher keeps the chat's screen shown as the app draws it, so what it watches there changes when the chat does.
    createMutationObserver: async (callback: (records: unknown) => void) => {
      watching = true;
      void screen().catch((error: unknown) => console.error(error));
      return layered().observer(callback);
    },
    getDatabase: async (keys: string[] | 'all' = 'all') => {
      for (const key of keys === 'all' ? [] : keys) if (RISU_DATABASE_GAPS.has(key)) tell(`getDatabase:${key}`);
      return database(keys === 'all' ? Object.keys(DATABASE) : keys, await reading());
    },
    setDatabase: setDatabase('setDatabase'),
    // Risu's Lite leaves the plugin list as it is, whatever it is handed.
    setDatabaseLite: async (value: Record<string, unknown>) => setDatabase('setDatabaseLite')(Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'plugins'))),
    getCurrentLorebookEntries: async () => {
      const chat = await current();
      if (!chat) return [];
      const [lorebook, card, wrote] = await Promise.all([chat.lorebook(), chat.card(), chatWrote(chat)]);
      const reads = new Map<Hazelle.LoreEntry, unknown>();
      for (const [kind, lore] of [['chat', wrote.lore], ['character', card && (await cardWrote(card)).lore]] as const) {
        const own = ownLore(lorebook, kind);
        if (lore) loreOf(own, lore).forEach((read, at) => reads.set(own[at]!, read));
      }
      return lorebook.map((entry) => reads.get(entry) ?? loreEntry(entry));
    },
    requestPluginPermission: async (name: string) => name === 'inlay' ? frame.inlayPermission() : true,
    // Risu's log of its requests, the newest first, each url cut to its origin and path: here the model calls the app
    // made in the open chat (Chat requests). null while the user has not let the plugin read them, as Risu answers a
    // refused permission. response and status are left out where the app kept none.
    getFetchLogs: async () => {
      const chat = await current();
      const made = chat ? await chat.requests() : [];
      return made && made.toReversed().map(({ at, url, body, response, status }) => {
        const { origin, pathname } = new URL(url);
        return { url: origin + pathname, body, ...(response !== null && { response }), ...(status !== null && { status }), timestamp: at };
      });
    },
    getCharacter,
    getChar: getCharacter,
    setCharacter: async (value: Record<string, unknown>) => setCharacter('setCharacter')(null, value),
    setChar: async (value: Record<string, unknown>) => setCharacter('setChar')(null, value),
    setCharacterToIndex: setCharacter('setCharacterToIndex'),
    getCharacterFromIndex: async (characterIndex: number) => {
      const open = await opened();
      return open && open.card && open.characterIndex === characterIndex ? characterOf(open.chat, open.card, open.list) : null;
    },
    getCurrentCharacterIndex: async () => (await opened())?.characterIndex ?? -1,
    getCurrentChatIndex: async () => (await opened())?.chatIndex ?? -1,
    getChatFromIndex: async (characterIndex: number, chatIndex: number) => {
      const open = await at(characterIndex, chatIndex);
      if (open) return read(open.chat, undefined, open.list?.[chatIndex]?.name);
      const character = (await api.account()).characters[characterIndex];
      const past = character && (await api.chats(character.id))?.[chatIndex];
      return past ? read(await api.read(past.id), undefined, past.name) : null;
    },
    setChatToIndex: async (characterIndex: number, chatIndex: number, value: Parameters<typeof writeChat>[3]) => {
      const open = await at(characterIndex, chatIndex);
      if (!open) throw new Error('Risu API \'setChatToIndex\' reaches only the open chat in Hazelle');
      await writeChat('setChatToIndex', '', open, value);
    },
    // Risu answers false when its permission is refused and throws for any other refusal.
    sendChat: async (message: string) => {
      const chat = await current();
      if (!chat) throw new Error('No active chat found');
      const answer = await chat.send(String(message));
      if (answer.ok) return true;
      if (answer.reason === 'not-allowed') return false;
      throw new Error(answer.reason === 'busy' ? 'A chat is already in progress' : `Risu API 'sendChat' failed in Hazelle: ${answer.reason}`);
    },
    runLLMModel: async ({ messages, mode, staticModel }: { messages: { role: string; content: unknown }[]; mode: string; staticModel?: string }) => {
      // A RisuAI model id, which nothing here may match to a connection by its name.
      if (staticModel !== undefined) return { type: 'fail', result: 'staticModel names a RisuAI model; Hazelle sends to the chat\'s own models only' };
      if (!messages.every((message) => MODEL_ROLES.has(message.role) && typeof message.content === 'string')) return { type: 'fail', result: 'only system, user and assistant text messages are sent' };
      const chat = await current();
      if (!chat) return { type: 'fail', result: 'no chat is open' };
      const answer = await chat.model(mode === 'model' ? 'main' : 'aux', messages as Hazelle.ModelMessage[]);
      return answer.ok ? { type: 'success', result: answer.text } : { type: 'fail', result: answer.reason };
    },
    addRisuReplacer: async (type: string, replacer: Replacer) => {
      if (!RISU_REPLACERS.has(type)) refuse(`addRisuReplacer:${type}`);
      replacers[type as keyof typeof replacers].add(replacer);
      listen('translating');
      listen('translated');
      for (const stage of type === 'beforeRequest' ? ['requesting', 'calling'] as const : ['replying'] as const) listen(stage);
    },
    removeRisuReplacer: async (type: string, replacer: Replacer) => { replacers[type as keyof typeof replacers]?.delete(replacer); },
    // Run in the order registered on the body of each round of the chat's own reply request (wiring). Risu answers null
    // to a refused permission; this answers the id either way, never waiting on the user: the answer (//@uses body) can
    // come later, and the stage reaches this tool only while it is yes.
    registerBodyIntercepter: async (callback: Intercepter) => {
      const id = crypto.randomUUID();
      intercepters.set(id, callback);
      listen('wiring');
      return { id };
    },
    unregisterBodyIntercepter: async (id: string) => { intercepters.delete(id); },
    addRisuScriptHandler: async (mode: string, handler: Handler) => {
      if (!Object.hasOwn(STAGES, mode)) refuse(`addRisuScriptHandler:${mode}`);
      handlers[mode as Mode].add(handler);
      listen(STAGES[mode as Mode]);
    },
    removeRisuScriptHandler: async (mode: string, handler: Handler) => { handlers[mode as Mode]?.delete(handler); },
    addRisuChatListener: async (_mode: 'output', listener: Listener) => { listeners.add(listener); },
    removeRisuChatListener: async (_mode: 'output', listener: Listener) => { listeners.delete(listener); },
    // A path names an asset this plugin saved or one of the open chat's character's (assetOf); other folders are
    // rejected, and a name that is neither answers null.
    saveAsset: async (data: Uint8Array) => savedPath(await api.assets.save(data)),
    readImage: async (path: string) => {
      const name = path.startsWith('assets/') ? path.slice('assets/'.length) : path;
      if (name.includes('/') || name.includes('\\')) throw new Error('readImage path cannot contain \'/\' or \'\\\', except the assets/ prefix');
      const saved = savedName(`assets/${name}`);
      if (saved !== null) return api.assets.read(saved);
      const dot = name.lastIndexOf('.');
      return (await (await current())?.asset(dot < 0 ? name : name.slice(0, dot)))?.bytes ?? null;
    },
    getTranslationCache: async (key: string) => (await translated()).find((entry) => entry.key === key)?.value ?? null,
    searchTranslationCache: async (partial: string) => (await translated()).filter(({ key }) => key.includes(partial)),
    // Read after the chat's last message, its setvar setting nothing as Risu's runVar left off does: an option that asks
    // for another reading fails it.
    parseRisuChat: async (text: string, { messageIndex = -1, runVar, processRegex, role, cbsConditions }: { messageIndex?: number; runVar?: boolean; processRegex?: boolean; role?: string; cbsConditions?: object } = {}) => {
      const unread = Object.entries({ messageIndex: messageIndex !== -1, runVar: runVar === true, processRegex: processRegex === true, role: role !== undefined, cbsConditions: cbsConditions !== undefined }).flatMap(([key, asked]) => (asked ? [key] : []));
      for (const key of unread) tell(`parseRisuChat:${key}`);
      if (unread.length) throw new Error(`Risu API 'parseRisuChat' cannot read with ${unread.join(', ')} in Hazelle`);
      const chat = await current();
      if (!chat) throw new Error('No active chat found');
      return chat.cbs(String(text ?? ''));
    },
    createInlay: async (data: Uint8Array | string, options?: { name?: string }) => {
      const chat = await current();
      if (!chat) return null;
      let bytes: Uint8Array;
      if (typeof data === 'string') {
        const prefix = /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,/i.exec(data)?.[0];
        if (!prefix) throw new TypeError('Expected a base64 image data URI');
        if (data.length - prefix.length > Math.ceil(LIMITS.binaryValueBytes.value / 3) * 4) throw new Error('too-large');
        bytes = fromBase64(data.slice(prefix.length));
      } else {
        if (!(data instanceof Uint8Array)) throw new TypeError('Expected Uint8Array or an image data URI');
        if (data.byteLength > LIMITS.binaryValueBytes.value) throw new Error('too-large');
        bytes = data.buffer.byteLength === data.byteLength ? data : data.slice();
      }
      return frame.createInlay(chat, bytes, options?.name ?? null);
    },
    // Risu's inlay asset; type is the MIME type's own word (image, video, audio), as Risu's are.
    readInlay: async (id: string) => {
      const chat = await current();
      const inlay = chat && await chat.inlay(String(id));
      if (!inlay) return null;
      const [type, ext] = inlay.type.split('/');
      return { data: `data:${inlay.type};base64,${toBase64(inlay.bytes)}`, ext, name: inlay.label ?? id, type };
    },
    nativeFetch: fetchOf,
    // globalFetch defaults JSON requests to POST; rawResponse returns bytes.
    // Preserve Risu failure envelope even for malformed JSON: { ok: false, data: message, status: 400 }.
    risuFetch: async (url: string, arg: { body?: unknown; headers?: Record<string, string>; method?: 'GET' | 'POST' | Hazelle.DeviceMethod; rawResponse?: boolean; abortSignal?: AbortSignal } = {}) => {
      try {
        const response = await fetchOf(url, { method: arg.method ?? 'POST', headers: { ...(arg.method !== 'GET' && { 'Content-Type': 'application/json' }), ...arg.headers }, body: JSON.stringify(arg.body), signal: arg.abortSignal ?? null });
        const data: unknown = arg.rawResponse ? new Uint8Array(await response.arrayBuffer()) : await response.json();
        return { ok: response.ok, data, headers: Object.fromEntries(response.headers), status: response.status };
      } catch (error) {
        return { ok: false, data: String(error), headers: {}, status: 400 };
      }
    },
  };
  const risu = new Proxy(mapped, {
    get: (target, name) => {
      if (typeof name === 'symbol' || name === 'then') return undefined;
      if (Object.hasOwn(target, name)) return target[name];
      if (!RISU_DECLINED.has(name)) return async () => refuse(name);
      tell(name);
      return undefined;
    },
  });

  // Risu's handlers answer null or undefined to leave the text as it is.
  const edited = async (mode: Mode, text: string) => {
    let content = text;
    for (const handler of [...handlers[mode]]) {
      const next = await handler(content);
      if (next === null || next === undefined) continue;
      if (typeof next !== 'string') throw new Error(`Risu ${mode} script handler answered no text`);
      content = next;
    }
    return content;
  };
  // The chat's own request and reply are Risu's 'model'; a script's call for the 보조 모델 is its 'otherAx', the mode
  // Lua's axLLM asks with unless told another.
  const replaceAfter = async (text: string, mode: 'model' | 'translate') => {
    let content = text;
    for (const replacer of [...replacers.afterRequest]) {
      const next = await replacer(content as never, mode);
      if (typeof next === 'string') content = next;
    }
    return content;
  };
  const stages: { [E in (typeof STAGES)[Mode] | 'calling' | 'translating' | 'translated' | 'wiring' | 'tool']: Hazelle.Events[E] } = {
    // What an MCP tool answers goes back to the model as its text; a part that is none (a picture, a resource) is told
    // to 점검, and an answer with no text at all fails the call.
    tool: (chat, name, args) => during(chat, async () => {
      const mcp = offered.get(name);
      if (!mcp) throw new Error(`No MCP module of this plugin lists the tool ${name}`);
      const parts = await mcp.call(name, args);
      const texts = parts.flatMap(({ type, text }) => (type === 'text' && typeof text === 'string' ? [text] : []));
      if (texts.length < parts.length) tell('registerMCP:content');
      if (!texts.length) throw new Error('The MCP tool answered no text');
      return texts.join('\n');
    }),
    replying: (chat, text) => during(chat, async () => edited('output', await replaceAfter(text, 'model'))),
    translating: (chat, messages) => during(chat, async () => {
      let risu: unknown = messages.map(({ role, content, cache }) => ({ role, content, ...(cache && { cachePoint: true }) }));
      for (const replacer of [...replacers.beforeRequest]) risu = await replacer(risu as never, 'translate');
      return fromRisu(risu, new Set());
    }),
    translated: (chat, text) => during(chat, () => replaceAfter(text, 'translate')),
    sending: (chat, text) => during(chat, () => edited('input', text)),
    requesting: (chat, messages) => during(chat, async () => {
      const processed: Hazelle.RequestMessage[] = [];
      for (const message of messages) processed.push(message.message === undefined ? message : { ...message, content: await edited('process', message.content) });
      if (!replacers.beforeRequest.size) return processed;
      let risu: unknown = processed.map(({ role, content, message, cache }) => ({ role, content, ...(message !== undefined && { memo: message }), ...(cache && { cachePoint: true }) }));
      for (const replacer of [...replacers.beforeRequest]) risu = await replacer(risu as never, 'model');
      return fromRisu(risu, new Set(messages.flatMap(({ message }) => message ?? [])));
    }),
    calling: (chat, messages, role) => during(chat, async () => {
      let risu: unknown = messages;
      for (const replacer of [...replacers.beforeRequest]) risu = await replacer(risu as never, role === 'main' ? 'model' : 'otherAx');
      return fromRisu(risu, new Set()).map(({ role, content }) => ({ role, content }));
    }),
    // Each intercepter as Risu's fetch runs it: a falsy answer keeps the body. A throw fails the stage, which sends the
    // body as it came, as a replacer's does.
    wiring: (chat, body, { format, stream }) => during(chat, async () => {
      const text = stream || format === 'gemini';
      let sent: unknown = text ? JSON.stringify(body) : body;
      for (const callback of [...intercepters.values()]) sent = (await callback(sent, INTERCEPTED[format][stream ? 1 : 0])) || sent;
      return (typeof sent === 'string' ? JSON.parse(sent) : sent) as { [key: string]: Hazelle.Json };
    }),
    showing: async (_chat, shown) => {
      const texts: string[] = [];
      for (const { text } of shown) texts.push(await edited('display', text));
      return texts;
    },
  };
  // What a replacer answers is sent only as Hazelle can send it: a message it cannot fails the stage, which sends the
  // request as it came; a field it cannot carry is told to 점검.
  const fromRisu = (answer: unknown, ids: Set<string>): Hazelle.RequestMessage[] => {
    if (!Array.isArray(answer)) throw new Error('Risu beforeRequest replacer answered no message list');
    return answer.map((message: unknown) => {
      const { role, content, memo, cachePoint, ...rest } = (message ?? {}) as Record<string, unknown>;
      if (typeof role !== 'string' || !MODEL_ROLES.has(role) || typeof content !== 'string') throw new Error(`Risu beforeRequest replacer answered a message Hazelle cannot send (role ${String(role)})`);
      for (const [key, value] of Object.entries(rest)) if (value !== undefined) tell(`addRisuReplacer:beforeRequest.${key}`);
      return { role: role as Hazelle.RequestMessage['role'], content, ...(typeof memo === 'string' && ids.has(memo) && { message: memo }), ...(cachePoint === true && { cache: true as const }) };
    });
  };
  // A stage is listened to once a hook needs it, so a chat waits on no plugin that has none (the host learns of a
  // listener added after load).
  const listening = new Set<keyof typeof stages>();
  const listen = (stage: keyof typeof stages) => {
    if (listening.has(stage)) return;
    listening.add(stage);
    api.on(stage, stages[stage] as never);
  };

  api.on('menu', (_chat, item) => press(buttons.get(item)?.run));
  api.on('action', (chat, item, message) => {
    const action = messageActions.get(item);
    if (!action) return;
    place(chat, message);
    press(() => action.run({ chatId: message.id, index: message.index }));
  });
  api.on('open', () => press(settings.values().next().value));
  api.on('reply', async (chat, reply) => {
    if (!listeners.size) return;
    const card = await chat.card();
    const char = card && await characterOf(chat, card, await api.chats(card.id));
    const arg = { char, chat: char ? char.chats[char.chatPage]! : await read(chat), characterIndex: card ? await characterAt(card.id) : -1, chatIndex: char ? char.chatPage : hashed(chat.id), messageIndex: reply.index };
    for (const listener of [...listeners]) await listener(arg);
  });

  scope.Risuai = risu;
  scope.risuai = risu;
  // PluginSlots v1 is a porting shim, not Risu's API; map directly to Hazelle, never through Risuai
  // (research/risu-plugin-adapter-plan.md §9). Messages use the chatId returned by Risu-shaped chat reads.
  scope.PluginSlots = {
    version: 1,
    // On the version read when its chatId was handed out, which the picture was made for.
    attachPicture: async (chatId: string, bytes: Uint8Array, options: { caption?: string } = {}) => {
      const at = places.get(chatId);
      if (!at) throw new Error(`PluginSlots.attachPicture: no chat read here has message ${chatId}`);
      await at.chat.picture(at.at, bytes, options);
    },
    registerMessageAction: async ({ id, label }: { id: string; label: string }, callback: MessageAction) => {
      const previous = messageActions.get(id);
      messageActions.set(id, { label, run: callback });
      try {
        await frame.actions(listedActions());
      } catch (error) {
        if (previous) messageActions.set(id, previous);
        else messageActions.delete(id);
        throw error;
      }
    },
    removeMessageAction: async (id: string) => { if (messageActions.delete(id)) await frame.actions(listedActions()); },
  };
  // alert maps to a toast, never a blocking overlay. confirm/prompt must use allow-modals browser dialogs:
  // their synchronous answers cannot cross the host port.
  scope.alert = say('normal');
  return () => {
    for (const unload of unloads) press(unload);
    if (due !== null) clearTimeout(due);
    layer?.close();
  };
}
