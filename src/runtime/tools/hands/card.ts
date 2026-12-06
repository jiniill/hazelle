import { isRecord } from '../../../record';
import { without } from '../../../model/fields';
import { RISU_SCRIPT_TYPES } from '../../../tool-api/risu-regex';
import { withBackground } from '../../library/pack';
import { PLAIN_LUA, type Card as StoredCard, type Pack as StoredPack, type RegexScript, type Trigger } from '../../../engine/import/types';
import type { Onboarding, OnboardingQuestion } from '../../../engine/import/onboarding';
import type { Fired } from '../../../engine/lorebook/activate';
import type { ChatScope } from '../../../engine/render';
import type { Chat } from '../../../model/chat';
import type { Stored } from '../../../model/kinds';
import { live, type Asset, type Avatar, type Character, type Lore, type LoreFolder, type Module } from '../../../model/library';
import { likenessId, type Likeness, type Portrait } from '../../../model/likeness';
import { isToggle, type ConversationPrompt, type Toggle, type ToggleLine, type TogglePreset } from '../../../model/prompt';
import { loreOwnersOf, packsOf, type sharedLoreScan } from '../../chat/chat-context';
import { cardAssets } from '../../library/characters';
import { loreFoldersOf } from '../../library/lore';
import { chatPrompt } from '../../library/prompts';
import { portraitOwners } from '../../tasks/likeness';
import type { ObjectStore } from '../../store/store';
import type { Ledger } from '../ledger';
import { toldAssets } from '../store';
import { toolId } from '../../../model/tool';

type Values = ChatScope['toggles'];

export const scriptLedger = { id: 'an opaque key, unique within its pack only', off: 'one switched off is left out', name: true, find: true, replace: true, stage: true, flags: true } satisfies Ledger<RegexScript>;
export const triggerLedger = {
  id: 'an opaque key, unique within its pack only', off: 'one switched off is left out', kind: 'block triggers are not given', name: true, code: true,
  on: 'a Lua script runs at every event whatever its on', conditions: 'block triggers are not given', effects: 'block triggers are not given',
} satisfies Ledger<Trigger>;
export const toggleLedger = { key: true, label: true, kind: true, default: true, options: true, lines: true, text: 'a RisuAI line kept for export, never drawn' } satisfies Ledger<ToggleLine>;
export const presetLedger = { id: 'an opaque key the editor keeps it by', name: true, values: true } satisfies Ledger<TogglePreset>;
export const packLedger = { regex: true, triggers: true, background: true, toggles: true, togglePresets: true, status: '상태창 stays behind its 실험실 switch' } satisfies Ledger<StoredPack>;

export const scriptsOf = ({ regex }: StoredPack): Hazelle.Script[] => regex.flatMap(({ name, find, replace, stage, flags, off }) => off ? [] : [{ name, find, replace, stage, flags }]);

// A toggle the chat does not read holds null.
const toggleOf = (line: Toggle, value: string | null): Hazelle.Toggle => {
  const held = { key: line.key, label: line.label, value, default: line.default };
  return line.kind === 'choice' ? { ...held, kind: 'choice', options: line.options } : line.kind === 'text' ? { ...held, kind: 'text', lines: line.lines === true } : { ...held, kind: 'check' };
};
const layoutOf = (line: ToggleLine): Hazelle.ToggleLayout[] =>
  isToggle(line) ? [{ kind: 'toggle', key: line.key }] : line.kind === 'unread' ? [] : line.kind === 'groupEnd' ? [{ kind: 'groupEnd' }] : [{ kind: line.kind, label: line.label }];
const togglesOf = (lines: ToggleLine[], presets: TogglePreset[] | undefined, values: Values): Hazelle.Toggles => ({
  toggles: lines.flatMap((line) => (isToggle(line) ? [toggleOf(line, values.get(line.key) ?? null)] : [])),
  layout: lines.flatMap(layoutOf),
  togglePresets: (presets ?? []).map(({ name, values }) => ({ name, values: { ...values } })),
});
export const packOf = (pack: StoredPack, values: Values): Hazelle.Pack => ({
  lua: pack.triggers.flatMap((trigger) => (trigger.kind === 'lua' && !trigger.off ? [{ name: trigger.name, code: trigger.code }] : [])),
  ...togglesOf(pack.toggles, pack.togglePresets, values),
  backgroundHtml: pack.background ?? null,
});

export const loreScanLedger = { scanDepth: true, tokenBudget: true, recursive: true, fullWordMatching: true } satisfies Ledger<ReturnType<typeof sharedLoreScan>>;
// The account's, which a chat reads its lorebooks with where its character sets none (Hazelle.Account).
export const loreSettingsOf = ({ scanDepth, tokenBudget, recursive, fullWordMatching }: ReturnType<typeof sharedLoreScan>): Hazelle.Account['loreSettings'] => ({ scanDepth, tokenBudget, recursive, wholeWords: fullWordMatching });

export const onboardingLedger = { enabled: true, mode: true, title: true, description: true, html: true, questions: true, floatingButton: 'carried for export, never drawn' } satisfies Ledger<Onboarding>;
export const questionLedger = {
  id: "RisuAI's own key, which nothing reads", title: true, description: true, type: true, varName: true, required: true, placeholder: true, options: true,
} satisfies Ledger<OnboardingQuestion>;
const onboardingOf = ({ enabled, mode, title, description, html, questions }: Onboarding): Hazelle.Onboarding => ({
  on: enabled, mode, title, description, html,
  questions: questions.map(({ title, description, type, varName, required, placeholder, options }) => ({ title, description, kind: type, variable: varName, required, placeholder, options: options.map(({ label, value }) => ({ label, value })) })),
});

export const cardLedger = {
  name: true, nickname: true, description: true, personality: true, scenario: true, greetings: true, exampleDialogue: true, additionalText: true, systemPrompt: true,
  postHistoryInstructions: true, creatorNotes: true, creator: true, version: true, tags: true, variables: true, utility: true, loreSettings: true, onboarding: true,
  bias: 'the app reads it nowhere', ...packLedger,
} satisfies Ledger<StoredCard>;
export const characterLedger = {
  card: true, translatorNote: true, origin: true, modules: true,
  changed: 'a stored stamp', alias: 'the library\'s, told by Account characters', folder: 'the library\'s shelf, told by Account shelf', loreFolders: 'told by Chat loreFolders',
  toggles: 'the values the chat reads, told as each toggle\'s value', persona: 'the library\'s, not the card\'s', ownTranslate: 'a setting of its chats, not the card\'s',
  ownIllustrate: 'a setting of its chats, not the card\'s', ownSpeech: 'a setting of its chats, not the card\'s', voices: 'a setting of its chats, not the card\'s',
  decor: 'a display preference', botModels: 'the user\'s answer for its scripts', cardWrites: 'the user\'s answer for its scripts', pictures: 'a display preference',
  look: 'a display preference', backdrop: 'a display preference', stateShown: 'a display preference', statusScripts: '상태창 stays behind its 실험실 switch',
  keepThoughts: 'a display preference', translations: 'a cache of the card\'s texts translated', risu: 'the RisuAI id a move matches it by',
  features: 'a setting of its chats, not the card\'s', agents: 'a setting of its chats, not the card\'s', deleted: 'a binned one is in no chat', purging: 'a binned one is in no chat',
} satisfies Ledger<Character>;
export const assetLedger = { name: true, type: true, use: true, size: 'the stored file\'s, read whole by Chat asset', file: 'the stored file\'s handle, read by Chat asset' } satisfies Ledger<Asset>;
export const avatarLedger = { type: true, size: 'the stored file\'s, read whole by Chat asset', thumb: 'the library\'s small copy', file: 'the stored file\'s handle, read by Chat asset' } satisfies Ledger<Avatar>;

// A character's card in a chat whose toggles read values: the chat's character's or a 등장인물's.
export async function cardOf(store: ObjectStore, module: string, character: string, values: Values): Promise<Hazelle.Card> {
  const { card, translatorNote, origin, modules } = store.get('character', character)!.value;
  const backgrounds = store.children('asset', character).filter(({ value }) => value.use === 'background');
  const avatar = store.children('avatar', character)[0];
  const { scanDepth, tokenBudget, recursive, fullWordMatching } = card.loreSettings;
  return {
    id: character, name: card.name, nickname: card.nickname, description: card.description, personality: card.personality, scenario: card.scenario,
    greeting: card.greetings[0] ?? null, alternates: card.greetings.slice(1), exampleDialogue: card.exampleDialogue, additionalText: card.additionalText, systemPrompt: card.systemPrompt,
    postHistoryInstructions: card.postHistoryInstructions, creatorNotes: card.creatorNotes, creator: card.creator, version: card.version, tags: card.tags, variables: card.variables,
    scripts: scriptsOf(card), ...packOf(card, values), assets: await toldAssets(store, module, cardAssets(store, character)), backgrounds: await toldAssets(store, module, backgrounds),
    avatar: avatar ? { id: avatar.id, type: avatar.value.type } : null, utility: card.utility, loreSettings: { scanDepth, tokenBudget, recursive, wholeWords: fullWordMatching },
    onboarding: card.onboarding ? onboardingOf(card.onboarding) : null, translatorNote: translatorNote ?? '', origin: origin ? { id: origin.id, name: origin.name } : null,
    modules: (modules ?? []).filter((id) => live(store.get('module', id))),
  };
}

export const moduleLedger = {
  name: true, description: true, namespace: true, madeBy: true, ...packLedger, loreFolders: 'told by Chat loreFolders', folder: 'the library\'s shelf',
  risu: 'the id a module file names it by, for a move', model: 'which model the user picked for it', models: 'which model the user picked for it',
  botModels: 'the user\'s answer for it', takesMemory: 'the user\'s answer for it', takesIllustrate: 'the user\'s answer for it', network: 'the user\'s answer for it',
  readsChats: 'the user\'s answer for it', readsRequests: 'the user\'s answer for it', rewritesBodies: 'the user\'s answer for it', makesModules: 'the user\'s answer for it',
  talksPlugins: 'the user\'s answer for it', deleted: 'a binned one is off', purging: 'a binned one is off',
} satisfies Ledger<Module>;
export const promptLedger = {
  name: true, toggles: true, togglePresets: true, task: 'a conversation prompt has none', blocks: 'the prompt\'s own text', authorNote: 'the prompt\'s own text',
  models: 'which model the user picked for it', origin: 'the library\'s', imported: 'the library\'s', folder: 'the library\'s shelf', modules: 'told as Setup modules\' on',
  companions: 'RisuAI ids a move matches modules by', variables: 'the chat\'s variables, told by Chat variables', features: 'a setting of its chats',
  agents: 'a setting of its chats', status: '상태창 stays behind its 실험실 switch', deleted: 'a binned one is in no chat', purging: 'a binned one is in no chat',
} satisfies Ledger<ConversationPrompt & Pick<Module, 'deleted' | 'purging'>>;

// A plugin is a module too, whose assets are the files it saved: another plugin's data, and none of a chat's.
const pictured = (store: ObjectStore, module: string) => !store.get('tool', toolId(module));

// The conversation prompt's own toggles and the modules on in the chat, as Hazelle.Setup gives them.
export async function packsSetup(store: ObjectStore, module: string, chat: Chat, values: Values): Promise<Pick<Hazelle.Setup, 'prompt' | 'modules'>> {
  const prompt = chatPrompt(store, chat);
  const modules = packsOf(store, chat).flatMap(({ id, module }) => (module ? [{ id, on: module.on, value: store.get('module', id)!.value }] : []));
  return {
    prompt: prompt.kind === 'prompt' ? { id: prompt.prompt.id, name: prompt.prompt.value.name, ...togglesOf(prompt.prompt.value.toggles, prompt.prompt.value.togglePresets, values) } : null,
    modules: await Promise.all(modules.map(async ({ id, on, value }) => ({
      id, name: value.name, description: value.description, namespace: value.namespace, regex: scriptsOf(value), ...packOf(value, values),
      assets: pictured(store, id) ? await toldAssets(store, module, store.children('asset', id)) : [], on, madeBy: value.madeBy ?? null,
    }))),
  };
}

// A bot's picture a chat reads by its id (Chat asset): of its character, its 등장인물, or a module on in it, the
// characters' backgrounds and avatars among them. null: none of them holds it.
export function chatAsset(store: ObjectStore, chat: Chat, cast: ChatScope['cast'], id: string): Stored<'asset'> | Stored<'avatar'> | null {
  const owners = [...(chat.character === null ? [] : [chat.character]), ...cast.map(({ id }) => id), ...packsOf(store, chat).flatMap(({ id, module }) => (module && pictured(store, id) ? [id] : []))];
  const asset = store.get('asset', id) ?? store.get('avatar', id);
  return asset && owners.includes(asset.parent!) ? asset : null;
}

export const likenessLedger = { portraits: true, at: 'a stored stamp', receipt: 'the build call\'s usage' } satisfies Ledger<Likeness>;
export const portraitLedger = { name: true, aliases: true, look: true, outfits: true, artist: true, source: true } satisfies Ledger<Portrait>;
// One whose profiles are not made yet holds none and is not made; reading makes none.
export function portraitsOf(store: ObjectStore, chat: Chat, cast: ChatScope['cast']): Hazelle.Portraits[] {
  const members = new Set(cast.map(({ id }) => id));
  const kind = (owner: string) => owner === chat.character ? 'character' : members.has(owner) ? 'cast' : store.get('persona', owner) ? 'persona' : 'module';
  return portraitOwners(store, chat).map((id) => {
    const likeness = store.get('likeness', likenessId(id))?.value;
    return { owner: { kind: kind(id), id }, portraits: likeness?.portraits ?? [], made: likeness !== undefined };
  });
}

export const loreLedger = {
  name: true, keys: true, secondaryKeys: true, content: true, enabled: true, constant: true, selective: true, useRegex: true, caseSensitive: true,
  insertionOrder: true, priority: true, position: true, folder: true,
} satisfies Ledger<Lore>;
export const folderLedger = { id: 'an opaque key: an entry names its folder by the name', name: true } satisfies Ledger<LoreFolder>;
// Whose lorebook an owner's id is, in a chat whose lorebooks scope.lore holds.
const loreOwner = (chat: string, character: string | null, scope: ChatScope) => {
  const cast = new Set(scope.cast.map(({ id }) => id));
  return (parent: string): Hazelle.LoreEntry['owner'] => ({ kind: parent === character ? 'character' : parent === chat ? 'chat' : cast.has(parent) ? 'cast' : 'module', id: parent });
};
// scope.lore holds only the character's, the cast's, the chat's own and the on modules' entries.
export function lorebookOf(store: Pick<ObjectStore, 'get'>, chat: string, character: string | null, scope: ChatScope): Hazelle.LoreEntry[] {
  const owner = loreOwner(chat, character, scope);
  return scope.lore.map(({ id, parent, value }) => ({
    name: value.name, keys: value.keys, text: value.content, always: value.constant, on: value.enabled,
    secondaryKeys: value.secondaryKeys, selective: value.selective, regex: value.useRegex, caseSensitive: value.caseSensitive, order: value.insertionOrder, priority: value.priority, position: value.position,
    folder: loreFoldersOf(store, parent!).find((folder) => folder.id === store.get('lore', id)?.value.folder)?.name ?? null, owner: owner(parent!),
  }));
}
// Every lorebook the chat reads, an empty one among them, in the order its entries are read.
export function loreFoldersIn(store: ObjectStore, chat: string, stored: Chat, scope: ChatScope): Hazelle.LoreFolders[] {
  const owner = loreOwner(chat, stored.character, scope);
  return loreOwnersOf(packsOf(store, stored), chat, scope.cast).map(({ id }) => ({ owner: owner(id), folders: loreFoldersOf(store, id).map(({ name }) => name) }));
}

type Why = Fired['why'];
type Fate = Fired['fate'];
type Matched = Extract<Why, { kind: 'keys' }>['matched'][number];
export const firedLedger = { id: 'told as the entry\'s name and owner', why: true, fate: true } satisfies Ledger<Fired>;
export const whyLedger = { kind: true, name: true, matched: true } satisfies Ledger<Why>;
export const matchedLedger = { query: true, key: true, source: true } satisfies Ledger<Matched>;
export const fateLedger = { kind: true, tokens: true, into: true, cause: true, target: 'the place its own text names' } satisfies Ledger<Fate>;
const QUERY = { primary: 'keys', secondary: 'secondaryKeys', additional: 'additional' } as const;
const DROPPED = { probability: 'chance', budget: 'budget', 'no-target': 'target', 'no-block': 'place' } as const;
// The entries that fired as the chat's lorebooks read now, by name and owner (Chat loreFired).
export function loreFiredOf(fired: Fired[], chat: string, character: string | null, scope: ChatScope): Hazelle.LoreFired[] {
  const owner = loreOwner(chat, character, scope);
  const entries = new Map(scope.lore.map((entry) => [entry.id, entry]));
  const name = (id: string) => entries.get(id)!.value.name;
  const why = (why: Why): Hazelle.LoreFired['why'] =>
    why.kind === 'constant' ? { kind: 'always' } : why.kind === 'decorator' ? { kind: why.name === 'activate' ? 'activate' : 'kept' }
      : { kind: 'keys', matched: why.matched.map(({ query, key, source }) => ({ key, of: QUERY[query], in: source.kind === 'entry' ? name(source.id) : null })) };
  const fate = (fate: Fate): Hazelle.LoreFired['fate'] =>
    fate.kind === 'placed' ? { kind: 'in', tokens: fate.tokens } : fate.kind === 'merged' ? { kind: 'merged', into: name(fate.into), tokens: fate.tokens }
      : { kind: 'out', cause: DROPPED[fate.cause], tokens: 'tokens' in fate ? fate.tokens : null };
  return fired.map((each) => ({ name: name(each.id), owner: owner(entries.get(each.id)!.parent!), why: why(each.why), fate: fate(each.fate) }));
}

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === 'string');
const isCount = (value: unknown) => value === null || (Number.isInteger(value) && (value as number) >= 0);
const isFlag = (value: unknown) => value === null || typeof value === 'boolean';
export const isLore = (entry: unknown): entry is Hazelle.LoreWrite => isRecord(entry) && typeof entry.name === 'string' && isStrings(entry.keys)
  && typeof entry.text === 'string' && typeof entry.always === 'boolean' && typeof entry.on === 'boolean'
  && (entry.secondaryKeys === undefined || isStrings(entry.secondaryKeys))
  && (['selective', 'regex', 'caseSensitive'] as const).every((flag) => entry[flag] === undefined || typeof entry[flag] === 'boolean')
  && (entry.order === undefined || Number.isFinite(entry.order)) && (entry.priority === undefined || entry.priority === null || Number.isFinite(entry.priority))
  && (entry.position === undefined || entry.position === null || entry.position === 'before_char' || entry.position === 'after_char')
  && (entry.folder === undefined || entry.folder === null || (typeof entry.folder === 'string' && entry.folder.trim() !== ''));
export const isSaved = (value: unknown): value is Hazelle.SavedAsset[] => Array.isArray(value) && value.every((asset) => isRecord(asset) && typeof asset.name === 'string' && typeof asset.saved === 'string');
const isScript = (value: unknown) => isRecord(value) && typeof value.name === 'string' && typeof value.find === 'string' && typeof value.replace === 'string'
  && typeof value.stage === 'string' && Object.hasOwn(RISU_SCRIPT_TYPES, value.stage) && (value.flags === null || typeof value.flags === 'string');
const isQuestion = (value: unknown) => isRecord(value) && typeof value.title === 'string' && typeof value.description === 'string' && (value.kind === 'single' || value.kind === 'multiple' || value.kind === 'text')
  && typeof value.variable === 'string' && typeof value.required === 'boolean' && typeof value.placeholder === 'string'
  && Array.isArray(value.options) && value.options.every((option) => isRecord(option) && typeof option.label === 'string' && typeof option.value === 'string');
const isOnboarding = (value: unknown) => value === null || (isRecord(value) && typeof value.on === 'boolean' && (value.mode === 'form' || value.mode === 'html')
  && typeof value.title === 'string' && typeof value.description === 'string' && typeof value.html === 'string' && Array.isArray(value.questions) && value.questions.every(isQuestion));
const isToggleWrite = (line: unknown) => isRecord(line) && (line.kind === 'groupEnd' || ((line.kind === 'divider' || line.kind === 'caption' || line.kind === 'group') && typeof line.label === 'string')
  || (typeof line.key === 'string' && line.key !== '' && typeof line.label === 'string' && typeof line.default === 'string'
    && (line.kind === 'check' ? line.default === '0' || line.default === '1' : line.kind === 'choice' ? isStrings(line.options) && /^\d+$/.test(line.default) && Number(line.default) < line.options.length : line.kind === 'text' && (line.lines === undefined || typeof line.lines === 'boolean'))));
const isString = (value: unknown) => typeof value === 'string';
const CARD_FIELDS: Record<keyof Hazelle.CardEdit, (value: unknown) => boolean> = {
  name: isString, description: isString, personality: isString, scenario: isString, creatorNotes: isString, greeting: isString, exampleDialogue: isString, additionalText: isString,
  systemPrompt: isString, postHistoryInstructions: isString, creator: isString, version: isString, translatorNote: isString,
  nickname: (value) => value === null || isString(value),
  backgroundHtml: (value) => value === null || isString(value),
  tags: isStrings,
  alternates: isStrings,
  variables: (value) => Array.isArray(value) && value.every((pair) => isStrings(pair) && pair.length === 2),
  utility: (value) => typeof value === 'boolean',
  loreSettings: (value) => isRecord(value) && isCount(value.scanDepth) && isCount(value.tokenBudget) && isFlag(value.recursive) && isFlag(value.wholeWords),
  onboarding: isOnboarding,
  scripts: (value) => Array.isArray(value) && value.every(isScript),
  lua: (value) => Array.isArray(value) && value.every((script) => isRecord(script) && typeof script.name === 'string' && typeof script.code === 'string'),
  togglePresets: (value) => Array.isArray(value) && value.every((preset) => isRecord(preset) && typeof preset.name === 'string' && isRecord(preset.values) && Object.values(preset.values).every((each) => typeof each === 'string')),
  toggles: (value) => Array.isArray(value) && value.every(isToggleWrite),
  lore: (value) => Array.isArray(value) && value.every(isLore),
  assets: isSaved,
};
export const isCardEdit = (value: unknown): value is Hazelle.CardEdit => isRecord(value) && Object.entries(value).every(([key, field]) => Object.hasOwn(CARD_FIELDS, key) && CARD_FIELDS[key as keyof Hazelle.CardEdit](field));
// The edit rewrites what runs: the user is told so when asked (ScriptQuestion card scripts).
export const rewritesScripts = (edit: Hazelle.CardEdit) => edit.scripts !== undefined || edit.lua !== undefined;

// Each of the edit's in the place of one of held that is on, in order; past them, the rest of held that are on go and
// the edit's left over join after the last.
function onesInPlace<S extends { off?: true }, W>(held: S[], written: W[], isOn: (script: S) => boolean, write: (script: S | undefined, edit: W) => S): S[] {
  const at = held.flatMap((script, index) => (isOn(script) ? [index] : []));
  const placed = held.flatMap((script, index) => {
    const place = at.indexOf(index);
    return place === -1 ? [script] : place < written.length ? [write(script, written[place]!)] : [];
  });
  return [...placed, ...written.slice(at.length).map((edit) => write(undefined, edit))];
}
const lineOf = (line: Hazelle.ToggleWrite): ToggleLine => {
  if (!('key' in line)) return line.kind === 'groupEnd' ? { kind: 'groupEnd' } : { kind: line.kind, label: line.label };
  const { key, label } = line;
  if (line.kind === 'check') return { key, label, kind: 'check', default: line.default as '0' | '1' };
  if (line.kind === 'choice') return { key, label, kind: 'choice', options: [...line.options], default: line.default };
  return { key, label, kind: 'text', default: line.default, ...(line.lines && { lines: true as const }) };
};
const questionOf = (held: OnboardingQuestion | undefined, index: number, { title, description, kind, variable, required, placeholder, options }: Hazelle.OnboardingQuestion): OnboardingQuestion =>
  ({ id: held?.id ?? String(index), title, description, type: kind, varName: variable, required, placeholder, options: options.map(({ label, value }) => ({ label, value })) });

// The character as an edit leaves it, over the one stored now (Hazelle.CardEdit); its lore and assets are written apart.
export function editedCharacter(current: Character, { greeting, alternates, scripts, lua, toggles, togglePresets, backgroundHtml, loreSettings, onboarding, translatorNote, ...texts }: Omit<Hazelle.CardEdit, 'lore' | 'assets'>): Character {
  const { card } = current;
  if (toggles) {
    const keys = toggles.flatMap((line) => ('key' in line ? [line.key] : []));
    if (new Set(keys).size !== keys.length) throw new Error('Two toggles share a key');
  }
  const first = greeting ?? card.greetings[0];
  if (first === undefined && alternates?.length) throw new Error('A card with no greeting holds no alternates');
  const regex = scripts && onesInPlace(card.regex, scripts, (script) => !script.off, (script, { name, find, replace, stage, flags }): RegexScript => ({ id: script?.id ?? crypto.randomUUID(), name, find, replace, stage, flags }));
  const triggers = lua && onesInPlace(card.triggers, lua, (trigger) => trigger.kind === 'lua' && !trigger.off, (trigger, { name, code }): Trigger =>
    trigger?.kind === 'lua' ? { ...trigger, name, code } : { kind: 'lua', id: crypto.randomUUID(), name, code, ...PLAIN_LUA });
  const edited: StoredCard = {
    ...card, ...texts,
    ...((greeting !== undefined || alternates) && { greetings: [...(first === undefined ? [] : [first]), ...(alternates ?? card.greetings.slice(1))] }),
    ...(regex && { regex }), ...(triggers && { triggers }),
    ...(toggles && { toggles: [...toggles.map(lineOf), ...card.toggles.filter((line) => line.kind === 'unread')] }),
    ...(togglePresets && { togglePresets: togglePresets.map(({ name, values }) => ({ id: card.togglePresets?.find((held) => held.name === name)?.id ?? crypto.randomUUID(), name, values: { ...values } })) }),
    ...(loreSettings && { loreSettings: { scanDepth: loreSettings.scanDepth, tokenBudget: loreSettings.tokenBudget, recursive: loreSettings.recursive, fullWordMatching: loreSettings.wholeWords } }),
  };
  const shown = backgroundHtml === undefined ? edited : withBackground(edited, backgroundHtml ?? '');
  const asked = onboarding === undefined ? shown : onboarding === null ? without(shown, 'onboarding') : {
    ...shown, onboarding: { enabled: onboarding.on, mode: onboarding.mode, title: onboarding.title, description: onboarding.description, html: onboarding.html,
      floatingButton: card.onboarding?.floatingButton ?? false, questions: onboarding.questions.map((question, index) => questionOf(card.onboarding?.questions[index], index, question)) },
  };
  const character = { ...current, card: asked };
  return translatorNote === undefined ? character : translatorNote.trim() ? { ...character, translatorNote } : without(character, 'translatorNote');
}
