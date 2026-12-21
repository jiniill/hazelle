import type { AssetUse } from '../assets';
import type { PresetFailure, PresetResult } from './preset';
import type { BlockCondition, BlockEffect } from './blocks';
import type { Character } from '../../model/library';
import type { Likeness } from '../../model/likeness';
import type { ToggleLine, TogglePreset, ToggleValues } from '../../model/prompt';
import type { StatusDefinition } from '../../model/status';
import type { Onboarding } from './onboarding';

export type Card = {
  name: string;
  nickname: string | null;
  description: string;
  personality: string;
  scenario: string;
  // first_mes, then alternate_greetings, at their positions: index i is the greeting `@@is_greeting i+1`
  // and `{{firstmsgindex}}` point at, so an empty greeting is kept rather than shifting the ones after it.
  greetings: string[];
  exampleDialogue: string;
  // Risu's additionalText: paragraphs, split at blank lines, that a send finds by embedding and sends after the
  // description (runtime/chat/additional).
  additionalText: string;
  systemPrompt: string;
  postHistoryInstructions: string;
  creatorNotes: string;
  creator: string;
  version: string;
  tags: string[];
  variables: [string, string][];
  utility: boolean;
  bias: [string, number][];
  // Each setting stands alone, as in CCv3; null leaves it to the global default.
  loreSettings: { scanDepth: number | null; tokenBudget: number | null; recursive: boolean | null; fullWordMatching: boolean | null };
  // 시작 전 설문, absent when the card has none.
  onboarding?: Onboarding;
} & Pack;

// Its lorebook and assets are stored objects of their own, under whichever holds it. A chat reads its packs as one list,
// never a card's or a module's apart.
export type Pack = {
  regex: RegexScript[];
  // The triggers that do something, in Risu's order, which is the order a run walks them in (runtime/scripts/selection).
  triggers: Trigger[];
  // Risu's backgroundHTML, absent when there is none: its <style> joins the chat's CSS, the rest is drawn behind the chat (design §6.4).
  background?: string;
  toggles: ToggleLine[];
  togglePresets?: TogglePreset[];
  // What it declares the state of its chats to hold (design §6.1), absent when it declares none.
  status?: StatusDefinition;
};

// id: opaque, and unique within its pack only (import/convert stampIds). off keeps a script in its place but stops it.
export type Listed = { id: string; off?: true };

// name is Risu's comment, on its type. A Lua trigger is one whose first effect is Lua, held apart as its code: it runs
// at every event whatever its on, its conditions and later effects at start, input, output and calls only. Blocks
// execute canonical operations only. Keep unsupported conditions/effects as opaque source so future support needs no
// reimport.
type Steps = { name: string; on: string; conditions: BlockCondition[]; effects: BlockEffect[] };
export type Trigger = Listed & Steps & ({ kind: 'lua'; code: string } | { kind: 'blocks' });
// A Lua trigger's steps when it holds nothing but its code. Risu's editor starts one at 'start'.
export const PLAIN_LUA: Omit<Steps, 'name'> = { on: 'start', conditions: [], effects: [] };

// translation: Risu's edittrans, over a message's translation (runtime/tasks/translate).
export type RegexScript = Listed & Hazelle.Script;
// The stage of a script whose stage is unknown: a new one's, and one switched off in Risu, which keeps none.
export const NEW_STAGE: RegexScript['stage'] = 'display';

export type LoreEntry = {
  name: string;
  keys: string[];
  secondaryKeys: string[];
  content: string;
  enabled: boolean;
  constant: boolean;
  selective: boolean;
  useRegex: boolean;
  caseSensitive: boolean;
  insertionOrder: number;
  priority: number | null;
  position: 'before_char' | 'after_char' | null;
  // Index into Imported.loreFolders. Folders only group entries on screen; they never change activation.
  folder: number | null;
};

export type Imported = {
  card: Card;
  lore: LoreEntry[];
  loreFolders: string[];
  avatar: { bytes: Uint8Array<ArrayBuffer>; type: string } | null;
  // The bot's own pictures, read one at a time when they are stored; read answers null for one the file lacks.
  assets: { name: string; read: () => Promise<Uint8Array<ArrayBuffer> | null>; use?: AssetUse }[];
  report: ImportReport;
  // What a Hazelle charx carries beyond Risu's fields (engine/import/hazelle); null for any other file. A moved Risu
  // character's own 번역가의 노트, which no card carries, rides here too (engine/import/risu-character).
  own: HazelleOwn | null;
  // The modules a Hazelle charx was exported with, on for the character.
  bundled: BundledModule[];
};

// What of a character, beyond its card, a Hazelle export carries. Translations go without their receipts, which are
// the exporting account's usage, and so do 삽화 profiles.
export type CharacterOwn = Pick<Character, 'translatorNote' | 'keepThoughts' | 'statusScripts' | 'cardTranslations' | 'openingTranslations'>;
export type Profiles = Omit<Likeness, 'receipt'>;
export type HazelleOwn = { character: CharacterOwn; likeness: Profiles | null };
export type BundledModule = ImportedModule & { likeness: Profiles | null };

// A character as the charx writer takes it (engine/import/card writeCharx), and a module as the .risum writer does
// (engine/import/hazelle moduleSource): pictures by their type, the bytes fetched later in the same order.
type Typed = { name: string; type: string; use?: AssetUse };
// risu: the id the module goes by in files, its Risu id or else its id here.
export type TypedModule = Omit<BundledModule, 'assets' | 'unsupported' | 'risu'> & { risu: string; assets: Typed[] };
export type Bot = {
  card: Card;
  lore: LoreEntry[];
  loreFolders: string[];
  avatar: string | null;
  assets: Typed[];
  own: HazelleOwn;
  bundled: TypedModule[];
};

// What of a SillyTavern regex script, a card's or a preset's, this app does not run as SillyTavern does, counted once
// per script (engine/import/convert sillyTavernRegex).
export const SILLYTAVERN_REGEX_KINDS = ['regex-placement', 'regex-role', 'regex-depth', 'regex-trim', 'regex-escape'] as const;
export type SillyTavernRegexKind = (typeof SILLYTAVERN_REGEX_KINDS)[number];

// The asset kinds say why a listed asset was not kept. 'refused-picture' and 'refused-video' are counted where assets
// are stored (runtime/library/characters saveAssets), the rest by the parsers.
export const UNSUPPORTED_KINDS = [
  'extra-icon',
  'emotion',
  'voice',
  'other-asset',
  'missing-asset',
  'unsupported-file',
  'refused-picture',
  'refused-video',
  'prebuilt-asset-command',
  'large-portrait',
  'view-screen',
  'depth-prompt',
  'disable-ui-prompt',
  'cbs-tag',
  'regex-stage',
  ...SILLYTAVERN_REGEX_KINDS,
  'module',
  'toggle-line',
  'mcp',
  'cjs',
  'hazelle',
] as const;
export type UnsupportedKind = (typeof UNSUPPORTED_KINDS)[number];

export type ImportReport = {
  format: 'png' | 'charx' | 'json';
  spec: 'v1' | 'v2' | 'v3';
  unsupported: Unsupported;
};
export type Unsupported = { kind: UnsupportedKind; count: number }[];

// Summed by kind, in UNSUPPORTED_KINDS order, zero counts left out.
export function mergeUnsupported(...lists: Unsupported[]): Unsupported {
  const totals = new Map<UnsupportedKind, number>();
  for (const { kind, count } of lists.flat()) totals.set(kind, (totals.get(kind) ?? 0) + count);
  return UNSUPPORTED_KINDS.flatMap((kind) => (totals.get(kind) ? [{ kind, count: totals.get(kind)! }] : []));
}
export const unsupportedCount = (unsupported: Unsupported) => unsupported.reduce((sum, { count }) => sum + count, 0);

// line: the declaration a tool file was refused for, as written.
// needs-password, wrong-password: an rcc card sealed under its maker's password.
export type ImportFailure = { kind: 'unknown-format' | 'needs-password' | 'wrong-password' | 'unreadable'; detail?: string; line?: string };

export type ImportedModule = {
  name: string;
  description: string;
  namespace: string | null;
  // The id a module file names it by, which a Risu backup's characters and settings name it by too: Risu's, or for one
  // made in this app, its id in the account that exported it with a character.
  risu: string | null;
  pack: Pack;
  lore: LoreEntry[];
  loreFolders: string[];
  assets: Imported['assets'];
  unsupported: ImportReport['unsupported'];
};

// A Risu persona PNG: its picture is the PNG itself.
export type ImportedPersona = Pick<RisuPersona, 'name' | 'alias' | 'description' | 'picture'>;
export type ImportResult = { ok: true; card: Imported } | { ok: true; module: ImportedModule } | { ok: true; persona: ImportedPersona } | { ok: false; failure: ImportFailure };

export type Picture = { bytes: Uint8Array<ArrayBuffer>; type: string };

// reasoning: what Risu kept inside the text as <Thoughts> blocks, taken out of it, or SillyTavern's own.
export type Said = { text: string; at: number; reasoning?: string };
// Said: its first version. versions: those after it, and which of all is shown (SillyTavern's swipes); Risu keeps one.
// bookmark: Risu's on the message, with its name if it had one.
export type RisuMessage = Said & { role: 'user' | 'assistant'; versions?: { later: Said[]; selected: number }; bookmark?: { name?: string } };
// One of Risu's memory summaries, with the last message it covers (an index into its chat's messages).
export type RisuSummary = { text: string; through: number };
export type RisuChat = {
  title: string;
  // 작가의 노트; null when Risu's is empty.
  note: string | null;
  persona: string | null;
  // Index into the card's greetings, which may lie past them: the card is known only where the chat is written.
  greeting: number;
  // Risu's chat variables (scriptstate without its `$`), Lua's state included.
  variables: [string, string][];
  // The ids of Risu's inlay items its messages name (engine/import/risu-character inlayIds).
  inlays: string[];
  messages: RisuMessage[];
  // Its own lorebook (채팅 로어북); folder indexes loreFolders, as Imported's does.
  lore: LoreEntry[];
  loreFolders: string[];
  // Its memory, whichever of Risu's formats held it, in chat order, each covering more than the one before.
  memory: RisuSummary[];
  // Indexes its character's chatFolders; null in none, or in a chat file, which holds no folders.
  folder: number | null;
};
export const MOVE_UNSUPPORTED_KINDS = [
  'group-chat',
  'memory',
  'inlay',
  'hidden-message',
  'cold-missing',
  'missing-picture',
  'escape-output',
  'lore-depth',
  'chat-toggles',
  'lore-copy',
  'lore-unfound',
  'system-message',
  'attachment',
  'too-large-chat',
] as const;
export type MoveUnsupportedKind = (typeof MOVE_UNSUPPORTED_KINDS)[number];
export type MoveUnsupported = { kind: MoveUnsupportedKind; count: number };

export type RisuCharacter = Omit<Imported, 'avatar' | 'bundled'> & {
  // Risu's chaId.
  id: string;
  avatar: () => Promise<Picture | null>;
  // The Risu folder it sits in, by name.
  folder: string | null;
  chats: RisuChat[];
  // Its chat folders' names; Risu's are flat, and their colour and folded state stay behind.
  chatFolders: string[];
  // The Risu ids of the modules on for it, whether or not the backup holds them.
  modules: string[];
  missed: MoveUnsupported[];
};
// alias: Risu's persona note, a line only the user reads to tell personas of one name apart, which is what a 별명 is.
// module: its embedded module, which Risu names after the persona.
export type RisuPersona = { id: string | null; name: string; alias: string; description: string; picture: () => Promise<Picture | null>; module: ImportedModule | null };
export type RisuPreset = { name: string; result: PresetResult };
// pictures counts all archive picture entries (0 for an asset-free backup); pictureBytes is their combined size.
// inlayCount counts separately per chat, since each chat owns its inlays.
export type BackupCatalog = {
  pictures: number;
  pictureBytes: number;
  characters: { key: number; id: string; name: string; chatCount: number; assetCount: number; inlayCount: number; lastTalk: number }[];
  // selected: the one Risu had chosen, which its chats bound to no persona use.
  personas: { key: number; name: string; alias: string; selected: boolean }[];
  presets: { key: number; name: string; failure: PresetFailure['kind'] | null }[];
  modules: { key: number; name: string; risu: string | null; assetCount: number }[];
  // The Risu ids of the modules on in every chat, whether or not the backup holds them.
  alwaysModules: string[];
  // The account's lorebook token budget as the user set it in Risu; null when left at Risu's default.
  loreBudget: number | null;
  // Risu's toggle values, one per key for the whole account (globalChatVariables toggle_<key>), the prefix dropped.
  toggles: ToggleValues;
  unsupported: MoveUnsupported[];
};
// Catalog rows carry no history or asset readers. Keys identify source positions even when Risu ids repeat.
export type RisuBackup = {
  catalog: BackupCatalog;
  character(key: number): Promise<RisuCharacter>;
  persona(key: number): Promise<RisuPersona>;
  preset(key: number): Promise<RisuPreset>;
  module(key: number): Promise<ImportedModule>;
};
export type BackupFailure = { kind: 'encrypted' | 'no-database' | 'expands-too-far' | 'unreadable'; detail?: string };
export type BackupResult = { ok: true; backup: RisuBackup } | { ok: false; failure: BackupFailure };
