import type { Connection } from '../connectors/types';
import type { CachePrint } from './cache';
import type { Chat, Entry, Summary } from './chat';
import type { Folder } from './folders';
import type { Asset, Avatar, Character, Inlay, Lore, Module, Original, TextFile } from './library';
import type { Illustration } from './illustration';
import type { Likeness } from './likeness';
import type { Remark } from './mascot';
import type { Speech } from './speech';
import { ORDER_ID, type Order } from './order';
import type { Memory, Vectors } from './memory';
import type { Persona } from './persona';
import type { Profile } from './profile';
import type { Share } from './share';
import type { Prompt } from './prompt';
import { isRecord } from '../record';
import { SETTINGS_ID, type Settings } from './settings';
import type { Tool, ToolChatData, ToolData, ToolDraft, ToolFile } from './tool';
import type { ToolUse } from '../tool-api/manifest';
import type { Stream } from './stream';
import { isPurpose, type Ledger } from './usage';
import type { Presence } from './presence';

export type Values = {
  character: Character;
  module: Module;
  tool: Tool;
  tooldraft: ToolDraft;
  tooldata: ToolData;
  toolfile: ToolFile;
  toolchat: ToolChatData;
  folder: Folder;
  lore: Lore;
  avatar: Avatar;
  asset: Asset;
  original: Original;
  likeness: Likeness;
  share: Share;
  // A chat's own picture, attached in the composer or brought from Risu's inlay store: never one of its card's assets.
  inlay: Inlay;
  textfile: TextFile;
  chat: Chat;
  entry: Entry;
  summary: Summary;
  stream: Stream;
  memory: Memory;
  vectors: Vectors;
  cacheprint: CachePrint;
  illustration: Illustration;
  speech: Speech;
  remark: Remark;
  connection: Connection;
  settings: Settings;
  order: Order;
  ledger: Ledger;
  presence: Presence;
  prompt: Prompt;
  persona: Persona;
  profile: Profile;
};
export type Kind = keyof Values;
export type StoreRead = { kind: Kind; id: string } | { kind: Kind; list: true } | { kind: Kind; parent: string };

// parent is immutable, cleartext and bound into sealing; use owner for sealed ownership links.
// Singleton ids and appendOnly constrain writes; file metadata drives backup discovery.
export type Rule = { parent: Kind | readonly Kind[] | null; id?: string; appendOnly?: true; file?: true; owner?: { field: string; kind: Kind } };

// Distributes over a union value, so an owner field may live on one of its shapes (a chat folder's character).
type Link<K extends Kind> = Values[K] extends infer V ? (V extends unknown ? { [F in keyof V]-?: V[F] extends string | null ? F : never }[keyof V] : never) : never;

export const KINDS = {
  character: { parent: null },
  module: { parent: null },
  tool: { parent: 'module', file: true },
  tooldraft: { parent: null },
  tooldata: { parent: 'module' },
  toolfile: { parent: 'module', file: true },
  toolchat: { parent: 'chat', owner: { field: 'module', kind: 'module' } },
  folder: { parent: null, owner: { field: 'character', kind: 'character' } },
  lore: { parent: ['character', 'module', 'chat'] },
  avatar: { parent: 'character', file: true },
  asset: { parent: ['character', 'module'], file: true },
  original: { parent: ['character', 'module', 'prompt'], file: true },
  likeness: { parent: ['character', 'module', 'persona'] },
  share: { parent: ['character', 'module'] },
  chat: { parent: null, owner: { field: 'character', kind: 'character' } },
  entry: { parent: 'chat', appendOnly: true },
  summary: { parent: 'chat' },
  stream: { parent: 'chat' },
  memory: { parent: 'chat' },
  vectors: { parent: ['chat', 'character'] },
  cacheprint: { parent: 'chat' },
  illustration: { parent: 'chat', file: true },
  speech: { parent: 'chat', file: true },
  remark: { parent: 'chat' },
  inlay: { parent: 'chat', file: true },
  textfile: { parent: 'chat' },
  connection: { parent: null },
  settings: { parent: null, id: SETTINGS_ID },
  order: { parent: null, id: ORDER_ID },
  ledger: { parent: 'settings', appendOnly: true },
  presence: { parent: 'settings' },
  prompt: { parent: null },
  persona: { parent: null },
  profile: { parent: null },
} as const satisfies Record<Kind, Rule> & { [K in Kind]: { owner?: { field: Link<K> } } };

export const FILE_KINDS = (Object.keys(KINDS) as Kind[]).filter((kind) => 'file' in KINDS[kind]);

export function parentKinds(kind: Kind): readonly Kind[] {
  const { parent }: Rule = KINDS[kind];
  return parent === null ? [] : typeof parent === 'string' ? [parent] : parent;
}

export type Singleton = { [K in Kind]: (typeof KINDS)[K] extends { id: string } ? K : never }[Kind];
export type AppendOnly = { [K in Kind]: (typeof KINDS)[K] extends { appendOnly: true } ? K : never }[Kind];

type Check = (value: unknown) => boolean;
const str: Check = (value) => typeof value === 'string';
const num: Check = (value) => typeof value === 'number';
const bool: Check = (value) => typeof value === 'boolean';
const speaker: Check = (value) => value === 'user' || value === 'assistant';
const orNull = (check: Check): Check => (value) => value === null || check(value);
const listOf = (check: Check): Check => (value) => Array.isArray(value) && value.every(check);
const shape = (fields: Record<string, Check>): Check => (value) => isRecord(value) && Object.entries(fields).every(([key, check]) => check(value[key]));
const all = (check: Check, ...fields: string[]) => Object.fromEntries(fields.map((field) => [field, check]));

const finite: Check = (value) => typeof value === 'number' && Number.isFinite(value);
const nonnegative: Check = (value) => finite(value) && (value as number) >= 0;
const measurement: Check = (value) => isRecord(value) && (value.kind === 'unavailable'
  ? ['historical', 'preparation', 'tokenizer'].includes(String(value.reason))
  : value.kind === 'measured' && shape({ key: str, at: finite, fingerprint: str, o200k: nonnegative, messages: nonnegative, blocks: nonnegative, pictures: nonnegative })(value));
const calibration = shape({
  measurement,
  fit: orNull(shape({ source: str, evidence: nonnegative, bound: orNull(str), multiplier: orNull(nonnegative), allowance: orNull(nonnegative), inputLimit: orNull(nonnegative), epsilon: finite })),
  retries: listOf(shape({ measurement, actual: orNull(nonnegative), maximum: orNull(nonnegative), allowance: nonnegative, at: finite })),
  eligible: bool,
  refusal: (value) => value === undefined || shape({ actual: orNull(nonnegative), maximum: orNull(nonnegative) })(value),
});

const text = { at: num, text: str, receipt: orNull(isRecord) };
const ENTRIES = {
  message: shape({ role: str, ...text }),
  version: shape({ message: str, replaces: orNull(str), edit: bool, ...text }),
  select: shape({ message: str, version: str, at: num, visibility: (value) => value === undefined || value === 'restore' || shape({ hide: str })(value) }),
  delete: shape({ message: str, at: num }),
  restore: shape({ message: str, at: num }),
  cost: shape({ replyId: str, cost: orNull(isRecord), at: num }),
  translation: shape({ version: str, ...text }),
  vars: shape({ version: str, set: listOf(Array.isArray), at: num }),
  call: shape({ version: str, receipt: isRecord, at: num }),
  follow: shape({ message: str, follows: str, at: num }),
  agentMemory: shape({ version: str, agent: str, memory: str, at: num }),
  status: (value) => shape({ version: str, changes: listOf(shape({ definition: str, kind: str })), at: num })(value) && isRecord(value) && (value.byHand === true || shape({ of: listOf(str), receipt: orNull(isRecord) })(value)),
} satisfies Record<Entry['type'], Check>;

// Typed by the tool contract's own list, which the model may not import as a value (eslint/boundaries.js).
const TOOL_USES: Record<ToolUse, true> = { model: true, embed: true, decide: true, draw: true, speak: true, memory: true, illustrate: true, network: true, chats: true, requests: true, body: true, modules: true, plugins: true, inlay: true, translation: true };
const picture = shape({ name: str, type: str, size: num, file: shape({ id: str, key: str }) });
const toggle = shape({ key: str, label: str, kind: str });
const mark = shape({ label: str });
const unread = shape({ text: str });
const toggleLine: Check = (value) =>
  isRecord(value) && (value.kind === 'groupEnd' || (value.kind === 'divider' || value.kind === 'caption' || value.kind === 'group' ? mark : value.kind === 'unread' ? unread : toggle)(value));
const named = { id: str, name: str };
const statusFields = listOf(shape({ ...named, kind: str }));
const status: Check = (value) =>
  value === undefined ||
  shape({ ...named, writer: (writer) => writer === 'after' || writer === 'with', fields: statusFields, groups: listOf(shape({ ...named, fields: statusFields, members: listOf(shape(named)) })), logs: listOf(shape({ ...named, fields: statusFields })), views: (views) => views === undefined || listOf(shape({ ...named, frame: str, mood: str, blocks: listOf(shape({ kind: str })) }))(views) })(value);
const prompt = shape({ name: str, blocks: listOf(shape({ id: str, kind: str })), toggles: listOf(toggleLine) });
const optStr: Check = (value) => value === undefined || str(value);
const voice: Check = shape(all(str, 'connection', 'id', 'name'));
const voicePick: Check = (value) => value === undefined || voice(value);
const conversation = shape({ task: (value) => value === undefined, authorNote: str, models: isRecord, folder: optStr, variables: (value) => value === undefined || listOf(Array.isArray)(value), status });
const task = shape({ task: (value) => value === 'translate' || value === 'memory' || value === 'illustrate' || value === 'mascot' || value === 'preread' || value === 'agent' || value === 'status', model: (value) => value === undefined || isRecord(value) });

const BASE64 = /^(?=.)(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const SHAPES = {
  character: shape({
    card: shape({
      ...all(str, 'name', 'description', 'personality', 'scenario', 'exampleDialogue', 'additionalText', 'systemPrompt', 'postHistoryInstructions'),
      ...all(str, 'creatorNotes', 'creator', 'version'),
      toggles: listOf(toggleLine),
      status,
      nickname: orNull(str),
      greetings: listOf(str),
      tags: listOf(str),
      variables: listOf(Array.isArray),
      bias: listOf(Array.isArray),
      regex: listOf(shape({ id: str })),
      triggers: listOf(shape({ id: str, kind: str, name: str })),
      utility: bool,
      loreSettings: isRecord,
    }),
    folder: orNull(str),
    loreFolders: listOf(shape({ id: str, name: str })),
    voices: (value) => value === undefined || shape({ voice: voicePick, narrator: voicePick, roles: (roles) => roles === undefined || listOf(shape({ name: str, voice }))(roles) })(value),
  }),
  module: shape({ name: str, description: str, namespace: orNull(str), folder: optStr, regex: listOf(shape({ id: str })), triggers: listOf(shape({ id: str, kind: str, name: str })), toggles: listOf(toggleLine), status, loreFolders: listOf(shape({ id: str, name: str })) }),
  tool: shape({ manifest: shape({ api: (value) => value === 1, ...all(str, 'name', 'author', 'displayName', 'version', 'description'), uses: listOf((value) => typeof value === 'string' && Object.hasOwn(TOOL_USES, value)), page: orNull(shape({ label: str })), menu: listOf(shape({ id: str, label: str })), settings: listOf(shape({ key: str, type: str, label: str })) }), file: shape({ id: str, key: str }), size: num, settings: isRecord, source: (value) => value === undefined || shape({ share: str, key: str, version: num, file: str })(value), reader: (value) => value === undefined || num(value) }),
  tooldraft: shape({ identity: shape(all(str, 'name', 'author', 'displayName', 'version', 'description')), body: str, module: orNull(str), applied: orNull(str), asks: listOf(shape({ ask: str, note: str, model: shape(all(str, 'connection', 'model')), cost: orNull(isRecord), at: num })), at: num }),
  tooldata: shape({ key: str, value: (value) => value !== undefined }),
  toolfile: shape({ key: str, size: nonnegative, file: shape({ id: str, key: str }), format: (value) => value === 'json' || value === 'buffer' || value === 'bytes' || shape({ blob: str })(value) }),
  toolchat: shape({ module: str, key: orNull(str), value: (value) => value !== undefined }),
  folder: (value) => shape({ name: str })(value) && isRecord(value) && (value.of === 'chat' ? orNull(str)(value.character) : value.of === undefined || value.of === 'prompt' || value.of === 'module' || value.of === 'persona'),
  lore: shape({
    ...all(bool, 'enabled', 'constant', 'selective', 'useRegex', 'caseSensitive'),
    name: str,
    keys: listOf(str),
    secondaryKeys: listOf(str),
    content: str,
    insertionOrder: num,
    priority: orNull(num),
    position: orNull(str),
    folder: orNull(str),
  }),
  avatar: shape({ type: str, size: num, thumb: str, file: shape({ id: str, key: str }) }),
  asset: (value) => picture(value) && isRecord(value) && (value.use === undefined || value.use === 'background'),
  original: shape({ ...all(str, 'name', 'path'), size: num, file: shape({ id: str, key: str }) }),
  likeness: shape({ portraits: listOf(shape({ ...all(str, 'name', 'look', 'artist', 'source'), aliases: listOf(str), outfits: listOf(shape(all(str, 'name', 'tags'))) })), at: num, receipt: orNull(isRecord) }),
  share: shape({ share: str, key: str }),
  inlay: (value) => picture(value) && isRecord(value) && optStr(value.label) && (value.attached === undefined || value.attached === true),
  textfile: shape(all(str, 'name', 'title', 'text')),
  chat: shape({ title: orNull(str), character: orNull(str), models: isRecord, cast: (value) => value === undefined || listOf(str)(value), bookmarks: (value) => value === undefined || listOf(shape({ message: str }))(value), loreFolders: (value) => value === undefined || listOf(shape({ id: str, name: str }))(value), movedPictures: (value) => value === undefined || value === true, sendsPrompt: (value) => value === undefined || value === true, starred: (value) => value === undefined || value === true, webSearch: (value) => value === undefined || value === true, rooms: (value) => value === undefined || (isRecord(value) && Object.values(value).every((shown) => shown === 'folded' || shown === 'hidden')), folder: optStr }),
  entry: (value) => isRecord(value) && typeof value.type === 'string' && Object.hasOwn(ENTRIES, value.type) && ENTRIES[value.type as Entry['type']](value),
  summary: shape({
    version: num, head: num, chatRev: num, dependencies: listOf(isRecord), rendered: shape({ now: num, timeZone: str }),
    character: orNull(str), title: str, preview: str, count: num, at: orNull(num), order: num, recent: listOf(isRecord),
    opening: (value) => value === undefined || orNull(shape({ previous: str, previousRole: speaker, lastRole: speaker }))(value),
    stuck: (value) => value === undefined || shape({ dependencies: listOf(isRecord) })(value),
  }),
  // A batch's marker holds no key: no server object holds its call.
  stream: (value) => shape({ calibration, call: shape({ ...all(str, 'connection', 'source', 'model', 'modelName'), entry: optStr }), at: num, result: str, for: shape({ kind: str }) })(value) && (shape({ key: isRecord })(value) || shape({ batch: str, streaming: (on) => on === undefined || on === true })(value)),
  vectors: shape({ model: str, items: (value) => isRecord(value) && Object.values(value).every(shape({
    at: nonnegative,
    scale: (value) => finite(value) && (value as number) > 0 && (value as number) <= 1,
    data: (value) => typeof value === 'string' && BASE64.test(value),
  })) }),
  cacheprint: shape({ ...all(str, 'call', 'connection', 'model'), account: orNull(str), messages: listOf(shape({ role: str, hash: str, tokens: num, from: isRecord })) }),
  memory: shape({ records: listOf(shape({ id: str, sources: listOf(isRecord), print: str, what: str, state: listOf(isRecord), opens: listOf(str), closes: listOf(str) })), chapters: listOf(shape({ id: str, sources: listOf(isRecord), print: str, what: str, records: listOf(shape({ id: str, at: num })) })), state: listOf(shape(all(str, 'about', 'field', 'value'))), threads: listOf(shape({ id: str, text: str })) }),
  illustration: (value) => shape({ ...all(str, 'message', 'version', 'type'), file: shape({ id: str, key: str }), size: num, at: num })(value) && (isRecord(value) && 'tool' in value
    ? shape({ ...all(num, 'paragraph', 'width', 'height'), tool: shape(all(str, 'module', 'name')), caption: optStr, slot: optStr })(value)
    : shape({
      scene: shape({ paragraph: num, shape: str, setting: str, framing: str, characters: listOf(shape({ ...all(str, 'name', 'look', 'outfit', 'action'), x: num, y: num })) }),
      receipt: orNull(isRecord),
      model: shape(all(str, 'connection', 'model')),
      sent: shape({ prompt: str, negative: str, characters: listOf(shape({ prompt: str, negative: str, center: shape(all(num, 'x', 'y')) })), ...all(num, 'width', 'height', 'seed') }),
    })(value)),
  speech: shape({ ...all(str, 'message', 'version', 'type'), of: (value) => value === 'text' || value === 'translation', into: (value) => value === undefined || str(value), file: shape({ id: str, key: str }), size: num, at: num }),
  remark: shape({ ...all(str, 'message', 'version', 'mascot', 'expression', 'line'), receipt: isRecord, model: shape(all(str, 'connection', 'model')), at: num }),
  connection: shape({
    type: str,
    label: str,
    baseUrl: orNull(str),
    protocol: orNull(str),
    accounts: listOf(shape({ id: str, secret: str })),
    turns: orNull(shape({ day: num, groups: listOf(shape({ id: str, name: str, accounts: listOf(str) })), anchor: shape({ group: str, cycle: num }) })),
    starred: listOf(shape({ id: str, name: str, entry: optStr, label: optStr, pictures: (value) => value === undefined || value === true, host: optStr })),
    retries: (value) => value === undefined || num(value),
    location: optStr,
    longContext: (value) => value === undefined || value === true,
  }),
  settings: shape({ models: isRecord }),
  order: shape({ ids: listOf(str) }),
  ledger: (value) => isRecord(value) && ((value.type === 'call' || value.type === 'input-refusal')
    ? shape({ at: num, call: shape({ ...all(str, 'id', 'connection', 'model', 'modelName', 'source'), calibration }), chat: orNull(str), character: orNull(str), purpose: orNull(isPurpose) })(value)
    : value.type === 'cost' ? shape({ call: str, cost: orNull(isRecord), at: num })(value)
    : value.type === 'purpose' ? shape({ call: str, purpose: isPurpose, at: num })(value)
    : value.type === 'cache' ? shape({ call: str, at: num, forecast: shape({ read: num, of: num, broken: orNull(isRecord) }), prompt: orNull(str) })(value)
    : value.type === 'cause' && shape({ call: str, at: num, causes: listOf(shape({ kind: str, name: orNull(str) })) })(value)),
  presence: shape({ start: Number.isInteger, runs: (value) => listOf(Number.isInteger)(value) && (value as number[]).length % 2 === 0 }),
  prompt: (value) => prompt(value) && (conversation(value) || task(value)),
  persona: shape({ name: str, description: str, picture: orNull(str), folder: optStr }),
  profile: shape({ name: str, settings: isRecord }),
} satisfies Record<Kind, Check>;

export const isValue = <K extends Kind>(kind: K, value: unknown): value is Values[K] => SHAPES[kind](value);

// pending orders unanswered tab-local writes; rev remains the replaced confirmed revision (0 for creates).
export type Stored<K extends Kind> = { id: string; kind: K; parent: string | null; rev: number; value: Values[K]; pending?: number };

// Lists show these kinds by name, not store write order: edits must not move items in their lists, and the first of a
// list (the first 음성 모델 or 이미지 모델) is the same one wherever it is read.
const NAMED: { [K in Kind]?: (value: Values[K]) => string } = {
  connection: (value) => value.label,
  module: (value) => value.name,
  persona: (value) => value.name,
  profile: (value) => value.name,
  prompt: (value) => value.name,
};

export function byName<K extends Kind>(kind: K, list: readonly Stored<K>[]): Stored<K>[] {
  const name = NAMED[kind] as ((value: Values[K]) => string) | undefined;
  return name ? [...list].sort((a, b) => name(a.value).localeCompare(name(b.value), 'ko') || a.id.localeCompare(b.id)) : [...list];
}
