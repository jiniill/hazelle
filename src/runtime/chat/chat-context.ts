import type { TokenLimits } from '../../model/token-calibration';
import { modelSettings } from '../../connectors/registry';
import { fit, type ModelSettings } from '../../connectors/settings';
import { replyLimit, type Starred } from '../../connectors/types';
import type { Display } from '../../engine/display';
import type { Card, Pack } from '../../engine/import/types';
import type { LoreScan } from '../../engine/lorebook/activate';
import type { Box } from '../../engine/regex/scripts';
import { rostered } from '../../engine/status';
import type { ChatScope } from '../../engine/render';
import type { TranslationRequest } from '../../engine/translate';
import { keepsPromptOut, shown, statusChanges, type Chat, type Message, type TranslateSwitches, type Translation, type Version } from '../../model/chat';
import type { Stored } from '../../model/kinds';
import { live } from '../../model/library';
import { sortOf, type PromptSort, type Toggle, type ToggleLine, type TogglePreset } from '../../model/prompt';
import { without } from '../../model/fields';
import { offerAnswered, OFFERS, type OfferId, type Seen, type Settings } from '../../model/settings';
import { chatStatus, statusAfter, type StatusDefinition } from '../../model/status';
import { chatToggles, toggleValue, type ToggleNow } from '../../model/toggles';
import { chatModel, type Route, type RouteFailure } from '../models/assignment';
import { agentsOf } from '../tasks/agent-lists';
import { chatIllustratePrompt, chatTranslate, chatTranslatePrompt, featuresOf } from '../tasks/features';
import { greetingOf } from './greetings';
import { chatPersona } from '../library/personas';
import { modelProfile } from '../models/profiles';
import { chatPrompt, mascotPrompt, memoryPrompt, prereadPrompt, statusPrompt, type PromptChoice } from '../library/prompts';
import type { ReadModels } from '../store/read-model';
import { loreFoldersOf } from '../library/lore';
import type { ObjectStore } from '../store/store';
import { accountSettings, changeSettings } from '../account-settings';
import type { Shown } from './talk';
import { TOOL_ROUNDS } from '../models/tool-loop';
import type { TranslateInput } from '../tasks/translate';

type Reader = { store: Pick<ObjectStore, 'get' | 'children' | 'scopeState'> };

// Pack order: prompt modules, character, global modules, character modules, persona modules; first occurrence wins.
// A preset's regex is a prompt module, which Risu runs before the character's (ruled 2026-11-09).
// Missing/binned modules are off; module null identifies the character pack (design §6.5). on: each list that turns a
// module on.
export type ModuleReason = 'prompt' | 'always' | 'character' | 'persona';
export type PackEntry = { id: string; pack: Pack; module: { namespace: string | null } | null };
export function packsOf(store: Reader['store'], chat: Pick<Chat, 'character' | 'prompt' | 'persona'>): (PackEntry & { module: { on: ModuleReason[] } | null })[] {
  const character = chat.character === null ? null : store.get('character', chat.character);
  const prompt = chatPrompt(store, chat);
  const persona = chatPersona(store, chat);
  const lists: [ModuleReason, string[]][] = [
    ['prompt', prompt.kind === 'prompt' ? (prompt.prompt.value.modules ?? []) : []],
    ['always', accountSettings(store).modules ?? []],
    ['character', character?.value.modules ?? []],
    ['persona', persona.kind === 'persona' ? (persona.persona.value.modules ?? []) : []],
  ];
  const prompted = new Set(lists[0]![1]);
  const rest = new Set(lists.slice(1).flatMap(([, ids]) => ids).filter((id) => !prompted.has(id)));
  const on = (ids: Set<string>) =>
    [...ids].flatMap((id) => {
      const module = store.get('module', id)?.value;
      return module && module.deleted === undefined ? [{ id, pack: module, module: { namespace: module.namespace, on: lists.flatMap(([reason, listed]) => (listed.includes(id) ? [reason] : [])) } }] : [];
    });
  return [...on(prompted), ...(character ? [{ id: character.id, pack: character.value.card, module: null }] : []), ...on(rest)];
}

// The lorebooks in Risu's order: the character's own, the chat's own (채팅 로어북) where it is saved, then the modules',
// then the 등장인물's.
export const loreOwnersOf = (packs: Pick<PackEntry, 'id' | 'module'>[], chat: string | null, cast: { id: string }[]): { id: string }[] =>
  [...packs.filter(({ module }) => !module), ...(chat === null ? [] : [{ id: chat }]), ...packs.filter(({ module }) => module), ...cast];

// 재귀 검색 is off by default, where Risu's is on (ruled 2026-10-24): chained entries flood a chat with unrelated lore.
export const LORE_SCAN: LoreScan = { scanDepth: 5, tokenBudget: 50_000, recursive: false, fullWordMatching: false };

const SHARED_SCAN = { scanDepth: 'loreDepth', tokenBudget: 'loreBudget', recursive: 'loreRecursive', fullWordMatching: 'loreFullWord' } as const satisfies { [K in keyof LoreScan]: keyof Settings };

// The account's, which every chat follows where its character sets none.
export function sharedLoreScan(store: Reader['store']): LoreScan {
  const settings = accountSettings(store);
  return {
    scanDepth: settings.loreDepth ?? LORE_SCAN.scanDepth,
    tokenBudget: settings.loreBudget ?? LORE_SCAN.tokenBudget,
    recursive: settings.loreRecursive ?? LORE_SCAN.recursive,
    fullWordMatching: settings.loreFullWord ?? LORE_SCAN.fullWordMatching,
  };
}

// The default is kept as none, so it follows the default.
export const setSharedLoreScan = <K extends keyof LoreScan>(store: ObjectStore, key: K, value: LoreScan[K]) =>
  changeSettings(store, (current) => (value === LORE_SCAN[key] ? without(current, SHARED_SCAN[key]) : { ...current, [SHARED_SCAN[key]]: value }));

// The character's own over the account's (ruled 2026-10-14), for every lorebook in its chats.
export function loreScanOf(store: Reader['store'], card: Card | null): LoreScan {
  const shared = sharedLoreScan(store);
  const own = card?.loreSettings;
  return {
    scanDepth: own?.scanDepth ?? shared.scanDepth,
    tokenBudget: own?.tokenBudget ?? shared.tokenBudget,
    recursive: own?.recursive ?? shared.recursive,
    fullWordMatching: own?.fullWordMatching ?? shared.fullWordMatching,
  };
}

export const ANSWER_INSTRUCTION = '(OOC: Continue the story with your next reply.)';

export const answerInstructionOf = (store: Reader['store']) => accountSettings(store).answerInstruction ?? ANSWER_INSTRUCTION;

export const setAnswerInstruction = (store: ObjectStore, text: string) =>
  changeSettings(store, (current) => (text === ANSWER_INSTRUCTION ? without(current, 'answerInstruction') : { ...current, answerInstruction: text }));

export const usageShownOf = (store: Reader['store']) => accountSettings(store).usageShown ?? false;
export const inkedOf = (store: Reader['store']) => accountSettings(store).ink ?? false;

export const setToolRounds = (store: ObjectStore, rounds: number) =>
  changeSettings(store, (current) => (rounds === TOOL_ROUNDS ? without(current, 'toolRounds') : { ...current, toolRounds: rounds }));

export const setUsageShown = (store: ObjectStore, shown: boolean) =>
  changeSettings(store, (current) => (shown ? { ...current, usageShown: true } : without(current, 'usageShown')));

export const setInk = (store: ObjectStore, on: boolean) =>
  changeSettings(store, (current) => (on ? OFFERS.ink.take(current) : without(current, 'ink')));

export const answerOffer = (store: ObjectStore, id: OfferId, taken: boolean) => changeSettings(store, (current) => offerAnswered(current, id, taken));

export const markSeen = (store: ObjectStore, change: Seen) =>
  changeSettings(store, (current) => ({ ...current, seen: { ...current.seen, ...change } }));

export const markImportNoticed = (store: ObjectStore) => changeSettings(store, (current) => ({ ...current, importNotice: true }));

export const setCacheNoteHidden = (store: ObjectStore, hidden: boolean) =>
  changeSettings(store, (current) => (hidden ? { ...current, cacheNoteHidden: true } : without(current, 'cacheNoteHidden')));

// Whom a chat's text names: {{char}} its card, {{user}} its persona.
export function namedIn(store: Reader['store'], chat: Pick<Chat, 'character' | 'persona'>): Pick<ChatScope, 'card' | 'persona'> {
  const persona = chatPersona(store, chat);
  return {
    card: chat.character === null ? null : (store.get('character', chat.character)?.value.card ?? null),
    persona: persona.kind === 'persona' ? { name: persona.persona.value.name, description: persona.persona.value.description } : null,
  };
}

// id is null for a chat not saved yet.
export function scopeOf({ store }: Reader, id: string | null, chat: Chat, messages: Message[]): ChatScope {
  const character = chat.character === null ? null : (store.get('character', chat.character)?.value ?? null);
  const { card, persona } = namedIn(store, chat);
  const packs = packsOf(store, chat);
  const cast = (chat.cast ?? []).flatMap((member) => live(store.get('character', member)) ?? []);
  // A 등장인물's lorebook and pictures follow the packs', its pictures with no module namespace, as the character's own.
  const owners = [...packs, ...cast.map(({ id }) => ({ id, module: null }))];
  const loreOwners = loreOwnersOf(packs, id, cast);
  const prompt = chatPrompt(store, chat);
  const face = chatPersona(store, chat);
  const route = chatModel(store, chat, 'main');
  const aux = chatModel(store, chat, 'aux');
  const toggles = togglesOf(store, chat, prompt, packs);
  const definitions = statusOf(store, chat, prompt, packs);
  const loaded = id !== null && store.scopeState(id) === 'loaded';
  return {
    card,
    cast: cast.map(({ id, value }) => ({ id, card: value.card })),
    packs: packs.map(({ pack }) => pack),
    persona,
    prompt: prompt.kind === 'prompt' ? prompt.prompt.value : null,
    promptOut: keepsPromptOut(card, chat),
    keepsThoughts: character?.keepThoughts === true,
    note: chat.note ?? null,
    lore: loreOwners.flatMap(({ id: owner }) => store.children('lore', owner)),
    loreScan: loreScanOf(store, card),
    loreFolders: Object.fromEntries(
      loreOwners.flatMap(({ id }) => {
        const folders = loreFoldersOf(store, id);
        return folders.length > 0 ? [[id, folders.map(({ name }) => name)]] : [];
      }),
    ),
    messages: messages.map((message) => {
      const version = shown(message);
      const after = [...(version.after ?? []), ...(message.after ?? [])];
      return { id: version.id, message: message.id, seed: version.seed, role: message.role, text: version.text, time: version.at, ...(version.staged && { staged: true }), ...(version.before && { before: version.before }), ...(after.length > 0 && { after }), ...(version.byHand && { byHand: version.byHand }) };
    }),
    variables: chat.variables ?? [],
    status: { definitions, state: statusAfter(definitions, definitions.length ? statusChanges(chat, messages) : []) },
    greeting: card && greetingOf(messages),
    toggles: new Map(toggles.declared.map(({ key }) => [key, toggles.value(key)])),
    model: 'kind' in route ? null : botModel(route, sentSettings(store, route)),
    axModel: 'kind' in aux ? null : aux.model.id,
    clock: { now: Date.now(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    assets: owners.flatMap(({ id: owner, module }) => store.children('asset', owner).map(({ id, value }) => ({ id, name: value.name, type: value.type, ...(module && { module: module.namespace }), ...(value.use && { use: value.use }) }))),
    // Held only while the chat is loaded; a chat not saved yet has none.
    inlays: loaded ? store.children('inlay', id).map(({ id, value }) => ({ id, name: value.name, type: value.type, ...(value.attached && { attached: true as const }) })) : [],
    textfiles: loaded ? store.children('textfile', id).map(({ value }) => value) : [],
    modules: packs.flatMap(({ module }) => module?.namespace ?? []),
    faces: {
      char: chat.character === null ? null : (store.children('avatar', chat.character)[0]?.value.thumb ?? null),
      user: face.kind === 'persona' ? face.persona.value.picture : null,
    },
    screen: null,
    pick: `${chat.character ?? ''}:${chat.seed ?? id ?? ''}`,
  };
}

// Keep source layouts separate so one source's group lines cannot capture another's toggles.
// from: a prompt by its sort, the chat's own or one a task of it runs with, or a pack.
export type ToggleSource = { from: PromptSort | 'card' | 'module'; id: string; name: string; lines: ToggleLine[]; presets: TogglePreset[] };
export type ChatToggleSet = { declared: Toggle[]; sources: ToggleSource[]; value: (key: string) => string | null };

// The chat's state definitions (design §6.1): its prompt's, then its packs' in their order, as its toggles are read.
// None while 상태 is off there, or its 실험실 switch: nothing is then told, asked, written or shown. A pack's is read
// with the rosters that follow its lorebook filled in.
export const statusOf = (store: Reader['store'], chat: Chat, prompt: PromptChoice = chatPrompt(store, chat), packs: ReturnType<typeof packsOf> = packsOf(store, chat)): StatusDefinition[] =>
  featuresOf(store, chat).status
    ? chatStatus([prompt.kind === 'prompt' ? prompt.prompt.value.status : undefined, ...packs.map(({ id, pack }) => pack.status && rostered(pack.status, store.children('lore', id)))])
    : [];

// The prompts a chat's tasks run with, each as its task picks it; one that is missing declares nothing.
function taskPrompts(store: Reader['store'], chat: Chat) {
  const chosen = [chatTranslatePrompt(store, chat), chatIllustratePrompt(store, chat), memoryPrompt(store), mascotPrompt(store), prereadPrompt(store), statusPrompt(store)];
  const agents = agentsOf(store, chat);
  return [...chosen.flatMap((choice) => (choice.kind === 'prompt' ? [choice.prompt] : [])), ...agents.pre, ...agents.post];
}

// A task's prompt reads the chat's one table, so what it declares is the chat's too, after the chat's own prompt and
// its packs.
export function togglesOf(store: Reader['store'], chat: Chat, prompt: PromptChoice, packs: ReturnType<typeof packsOf>): ChatToggleSet {
  const character = chat.character === null ? null : (store.get('character', chat.character)?.value ?? null);
  const declaredBy = ({ id, value }: Stored<'prompt'>): ToggleSource => ({ from: sortOf(value), id, name: value.name, lines: value.toggles, presets: value.togglePresets ?? [] });
  const sources: ToggleSource[] = [
    ...(prompt.kind === 'prompt' ? [declaredBy(prompt.prompt)] : []),
    // packsOf holds only a character or module that is there.
    ...packs.map(({ id, pack, module }) => ({
      from: module ? ('module' as const) : ('card' as const),
      id,
      name: module ? store.get('module', id)!.value.name : character!.card.name,
      lines: pack.toggles,
      presets: pack.togglePresets ?? [],
    })),
    ...taskPrompts(store, chat).map(declaredBy),
  ];
  const declared = chatToggles(sources.flatMap(({ lines }) => lines));
  return { declared, sources, value:toggleValue(declared, (character ? character.toggles : accountSettings(store).toggles) ?? {}) };
}

// A key declared again by a later source shows once, in the source that declares it (model/toggles chatToggles keeps
// the very line, so it is matched by identity).
export function sourceRows({ declared, value }: ChatToggleSet, { lines }: Pick<ToggleSource, 'lines'>): ToggleNow[] {
  const own = new Set(lines);
  return declared.filter((toggle) => own.has(toggle)).map((toggle) => ({ toggle, value: value(toggle.key)! }));
}

type InspectedToggle = { declaration: Toggle; value: string | null; sources: ToggleSource[] };

export function inspectToggles(store: Reader['store'], chat: Chat): InspectedToggle[] {
  const toggles = togglesOf(store, chat, chatPrompt(store, chat), packsOf(store, chat));
  return toggles.declared.map((declaration) => ({
    declaration,
    value: toggles.value(declaration.key),
    sources: toggles.sources.filter(({ lines }) => lines.some((line) => 'key' in line && line.key === declaration.key)),
  }));
}

// null while its 묶음 is missing, which a turn stops on.
export function sentSettings(store: Reader['store'], { connection, model }: Route): ModelSettings | null {
  const profile = modelProfile(store, model);
  if (profile.kind === 'missing') return null;
  const schema = modelSettings(connection.value, model);
  return schema ? fit(schema, profile.profile.value.settings).settings : profile.profile.value.settings;
}

const contextOf = (model: Starred, settings: ModelSettings | null) => settings?.context ?? model.contextLength;
const replyOf = (model: Starred, settings: ModelSettings | null) => settings?.maxOutput ?? replyLimit(model);

function botModel(route: Route, settings: ModelSettings | null): ChatScope['model'] {
  const { connection, model } = route;
  return { id: model.id, maxContext: contextOf(model, settings), prefill: modelSettings(connection.value, model)?.prefill ?? null };
}

export function tokenLimits(model: Starred, settings: ModelSettings | null): TokenLimits {
  return { hard: model.contextLength, user: settings?.context ?? null, output: replyOf(model, settings) ?? 0 };
}

// Authored memory and script allowances retain their o200k meaning; provider fitting uses tokenLimits instead.
// A reply length nobody knows reserves nothing.
export function budgetOf(model: Starred, settings: ModelSettings | null): number | null {
  const context = contextOf(model, settings);
  return context === null ? null : context - (replyOf(model, settings) ?? 0);
}

// A model's context and reply lengths as a call on it holds them, each null where unknown or there is no model.
export function routeLimits(store: Reader['store'], route: Route | RouteFailure): Hazelle.Limits {
  if ('kind' in route) return { context: null, reply: null };
  const settings = sentSettings(store, route);
  return { context: contextOf(route.model, settings), reply: replyOf(route.model, settings) };
}

// The chat's 대화 모델's, as a turn holds them.
export const limitsOf = (store: Reader['store'], chat: Chat) => routeLimits(store, chatModel(store, chat, 'main'));

// null when the chat has no 대화 모델 or the context is unknown.
export function promptBudget(store: Reader['store'], chat: Chat): number | null {
  const route = chatModel(store, chat, 'main');
  return 'kind' in route ? null : budgetOf(route.model, sentSettings(store, route));
}

// A chat's messages as a request sends them: under 반전 모드, each with its shown version's translation as its text.
export const asSent = (store: Reader['store'], chat: Chat, messages: Message[]) => (chatTranslate(store, chat).reverse ? messages.map(reversed) : messages);

// A chat as its next request would read it, held open while it is read (시험해 보기); null when it is gone or cannot
// open.
export async function chatNow(session: { store: ObjectStore; read: ReadModels }, chat: string, signal: AbortSignal): Promise<ChatScope | null> {
  const result = await session.store.withChats(
    [chat],
    async (readable) => {
      const stored = live(session.store.get('chat', chat));
      const messages = session.read.chat(chat).snapshot()?.messages;
      return { ok: true, data: readable.length && stored && messages ? scopeOf(session, chat, stored.value, asSent(session.store, stored.value, messages)) : null };
    },
    { signal, summarize: false },
  );
  return result.ok ? result.data : null;
}

// The chat as its display reads it: each message with its translation, which no other reading of the chat takes, so
// none pays for showing it.
export function displayScope(reader: Reader, id: string, chat: Chat, messages: Message[]): ChatScope {
  const scope = scopeOf(reader, id, chat, messages);
  return {
    ...scope,
    messages: scope.messages.map((each, index) => {
      const translation = shown(messages[index]!).translation;
      return translation ? { ...each, translation: { text: translation.text, ...(translation.of && { of: translation.of }) } } : each;
    }),
  };
}

// screen: the window the chat is shown in, for a bot's layout; null for what is not shown, such as a preview.
export const evaluateChat = async (reader: { store: Reader['store'] & Pick<ObjectStore, 'evaluation'> }, id: string, chat: Chat, messages: Message[], screen: ChatScope['screen'] = null, signal?: AbortSignal): Promise<Display> =>
  (await reader.store.evaluation.display({ asker: 'headless', chat: id }, { ...displayScope(reader, id, chat, messages), screen }, pinned(reader, chat), signal)).display;

// A new chat's 시작 전 설문 page, read with what the chat starts from, before it holds any message.
export const onboardingPage = (reader: { store: Reader['store'] & Pick<ObjectStore, 'evaluation'> }, id: string, chat: Chat, html: string, signal?: AbortSignal) =>
  reader.store.evaluation.onboarding({ asker: 'onboarding', chat: id }, scopeOf(reader, id, chat, []), html, signal);

// Regex indices must match engine/render. Namespace module script ids as <module>:<script>:
// imports reuse regex-0… ids within each pack.
const statusMark = (module: string | null, script: string) => (module === null ? script : `${module}:${script}`);
export const chatScripts = (packs: PackEntry[]) =>
  packs.flatMap(({ id, pack, module }) => pack.regex.map((script, index) => ({ script, index, module: module && id, mark: statusMark(module && id, script.id) })));

// Retain missing/off script marks for undo and module reactivation, but never extract their boxes.
type StatusScript = { id: string; place: number };
export const statusPlaces = (scripts: ReturnType<typeof chatScripts>, marks: readonly string[]): StatusScript[] =>
  marks.flatMap((id) => {
    const place = scripts.findIndex(({ mark }) => mark === id);
    return place === -1 || scripts[place]!.script.off ? [] : [{ id, place }];
  });

// The status window's scripts (상태창 지정), whose boxes leave every message, its translation as shown and what is
// translated of its displayed text, unless 봇 스타일 is off; the chat draws the latest box itself.
export function pinned({ store }: Reader, chat: Chat): ReadonlySet<number> {
  const character = chat.character === null ? null : store.get('character', chat.character)?.value;
  return new Set(!character || character.decor === false ? [] : statusPlaces(chatScripts(packsOf(store, chat)), character.statusScripts ?? []).map(({ place }) => place));
}

// A reply still being written is passed over, since half a box would show; so is a box its script left empty, as bots
// do on older messages. null: no message drew one yet.
export type StatusBox = StatusScript & { drawn: (Box & { message: number }) | null };

// boxes: a message's, of what the reader reads of it (engine/display readingOf).
export function statusBoxes(boxes: (index: number) => readonly Box[], messages: Shown[], scripts: readonly StatusScript[]): StatusBox[] {
  return scripts.map((script) => {
    for (let index = messages.length - 1; index >= 0; index--) {
      if (messages[index]!.live !== null) continue;
      const box = boxes(index).find((each) => each.script === script.place);
      if (box?.html.trim()) return { ...script, drawn: { ...box, message: index } };
    }
    return { ...script, drawn: null };
  });
}

// What a translation made now is of (model/chat Translation of): the one reading of 번역's ofSource switch. Every
// translation made takes its source's form and its own marker from here; how a stored one is shown is its marker's.
export const madeOf = ({ ofSource }: Pick<TranslateSwitches, 'ofSource'>): Translation['of'] => (ofSource ? 'source' : undefined);

// Whether a version has a source to translate, in the form of says: its own text, or what the display shows of it.
export const translatable = (of: Translation['of'], version: Pick<Version, 'text'>, displayed: string) => (of === 'source' ? version.text : displayed).trim() !== '';

// A reply goes into the switches' replyLanguage and the user's message into their inputLanguage.
export function translationInput(reader: Reader, id: string, chat: Chat, messages: Message[], request: TranslationRequest): TranslateInput {
  const switches = chatTranslate(reader.store, chat);
  const language = request.kind === 'message' ? switches.replyLanguage : switches.inputLanguage;
  return { chat, scope: scopeOf(reader, id, chat, messages), of: madeOf(switches), take: pinned(reader, chat), translations: messages.map((message) => shown(message).translation?.text ?? null), request, language, lane: { asker: 'translation', chat: id } };
}

function reversed(message: Message): Message {
  const version = shown(message);
  return version.translation ? { ...message, versions: message.versions.with(message.selected, { ...version, text: version.translation.text }) } : message;
}
