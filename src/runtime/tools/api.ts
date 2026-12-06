import type { HttpRequest } from '../../contracts/http';
import { toBase64 } from '../../base64';
import { isRecord } from '../../record';
import { RELAY_HEADER, RELAY_METHODS } from '../../contracts/http';
import { Runaway } from '../../engine/cbs/evaluate';
import { SIGNATURE } from '../../engine/assets';
import { fieldValue, functionOf, TOOL_ACTION_CHARS, TOOL_ACTIONS } from '../../engine/import/tool';
import { UNSET, type ToolEvent, type ModelMessage, type Question } from '../../engine/script-api';
import { defaultVariables, type ChatScope } from '../../engine/render';
import type { Pack } from '../../engine/import/types';
import { unsetValue } from '../../engine/cbs/tags';
import { live, ownOrder } from '../../model/library';
import { nest, type FolderTree } from '../../model/folders';
import { ORDER_ID } from '../../model/order';
import { isToggle } from '../../model/prompt';
import { accountSettings } from '../account-settings';
import { toolId } from '../../model/tool';
import { isQuestions } from '../../connectors/decide';
import { namesOf } from '../../engine/likeness';
import { isDrawRequest } from '../../engine/illustrate';
import { isJson, MODEL_PICTURES, TOOL_KEY_CHARS, TOOL_LOG_CHARS, TOOL_PROGRESS_CHARS, TOOL_VARIABLES, toolVar, type Json } from '../../tool-api/manifest';
import { imageSize } from '../../engine/import/card';
import { called, type ChatHeader, type Down, type Message, type Method, type ToolOutcome } from '../../tool-api/protocol';
import { RISU_DECLINED, risuHas } from '../../tool-api/risu-methods';
import { isLayerNode } from '../../tool-api/layer-node';
import { pluginMissed } from '../diagnostics/auto-diagnosis';
import { limitsOf, packsOf } from '../chat/chat-context';
import type { Talk } from '../chat/talk';
import type { ToolState } from '../evaluation/evaluation-core';
import type { Lane } from '../evaluation/evaluation';
import type { RanAway } from '../../engine/pipeline';
import { changedTail } from '../evaluation/history-delta';
import { attachIllustration, imageRoute } from '../tasks/illustrate';
import { chatIllustrate } from '../tasks/features';
import { portraitOwners } from '../tasks/likeness';
import { chatMemory } from '../tasks/memory-read';
import type { Version } from '../../model/chat';
import { SPEECH_PART_ORDER } from '../../model/speech';
import type { Memory, Written } from '../../model/memory';
import { likenessId } from '../../model/likeness';
import type { ScriptOutcome } from '../scripts/lua/event';
import type { ChatLog } from '../models/request-log';
import { cardAssets } from '../library/characters';
import { loreFoldersOf, toolLore } from '../library/lore';
import { GRANTS } from '../library/pack';
import { modulesAndPlugins } from '../library/modules';
import { chatPersona } from '../library/personas';
import { noOutcome, ToolStopped } from '../scripts/binding';
import type { ScreenAt, ScriptPages } from '../scripts/pages';
import type { ScriptJournal } from '../scripts/journal';
import type { Session } from '../session';
import type { MenuItem, ToolHosts } from './facade';
import { errorMessage } from '../../error-message';
import { isFrameTool, type Context, type Entry, type EntryTrial, type Frame, type TrialCall } from './frame-state';
import { decodeState, encodeState } from './state';
import { madeModules, saveMadeModule, setMadeAlways } from './made';
import { readToolAsset, saveToolAsset, setToolSettings, toldAssets, toolChatData, toolChatKeys, toolKeys, ToolStorage } from './store';
import { handedCalls, handedVoice, imageModelOf, isModelSettings, modelAnswer, modelLimits, ownModel, rolesOf, textRole } from './hands/models';

// The sandbox refuses story changes in these too (sandbox/api.ts); a page that posts its own outcome is not trusted to.
const STORY_LOCKED = new Set<ToolEvent['kind']>(['change', 'branch', 'replying', 'sending', 'requesting', 'wiring', 'calling', 'showing']);
const isMenu = (value: unknown): value is MenuItem[] => Array.isArray(value) && value.every((item) => isRecord(item) && typeof item.id === 'string' && typeof item.label === 'string');
// A message version as chat.rendered asks the chat screen for it; undefined for anything else.
const screenAt = (value: unknown): ScreenAt | undefined => value === null ? null : isRecord(value) && typeof value.id === 'string' && typeof value.version === 'string' ? { id: value.id, version: value.version } : undefined;

function isQuestion(value: unknown): value is Question {
  if (!isRecord(value)) return false;
  if (value.kind === 'input') return typeof value.text === 'string' && (value.filled === undefined || typeof value.filled === 'string');
  if (value.kind === 'confirm') return typeof value.text === 'string';
  return value.kind === 'select' && (value.text === undefined || typeof value.text === 'string') && Array.isArray(value.options) && value.options.every((option) => typeof option === 'string');
}
function isModelMessages(value: unknown): value is ModelMessage[] {
  return Array.isArray(value) && value.every((message) => isRecord(message) && (message.role === 'system' || message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string' && (message.cache === undefined || message.cache === true));
}
// Pictures go with a user message alone, each one a picture by its header, MODEL_PICTURES in the call at most.
function isAsked(value: unknown): value is Hazelle.AskedMessage[] {
  if (!isModelMessages(value)) return false;
  const pictures = value.flatMap(({ role, pictures }: Hazelle.AskedMessage): unknown[] => pictures === undefined ? [] : role === 'user' && Array.isArray(pictures) ? pictures : [null]);
  return pictures.length <= MODEL_PICTURES && pictures.every((bytes) => bytes instanceof Uint8Array && imageSize(bytes) !== null);
}
// A tool's fetch as the sandbox sends it: one of the relay's methods, text headers, and a body of text or bytes, never
// with GET.
type Asked = Pick<HttpRequest, 'method' | 'headers'> & { body: string | Uint8Array | null };
function isRequest(value: unknown): value is Asked {
  return isRecord(value) && RELAY_METHODS.some((method) => method === value.method) && isRecord(value.headers) && Object.values(value.headers).every((each) => typeof each === 'string')
    && (value.body === null || (value.method !== 'GET' && (typeof value.body === 'string' || value.body instanceof Uint8Array)));
}
// The relay's envelope of it, bytes as base64.
const relayed = (url: string, { method, headers, body }: Asked): HttpRequest => (body instanceof Uint8Array ? { url, method, headers, body: toBase64(body), binary: true } : { url, method, headers, body });
// A name that reads as unset is not held, as a tool's own state is not (decodeState).
const held = (variables: [string, string][]) => new Map(variables.filter(([, value]) => value !== UNSET));
const isPairs = (value: unknown) => Array.isArray(value) && value.every((pair) => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && (pair[1] === undefined || isJson(pair[1])));
const isText = (value: unknown) => value === undefined || value === null || typeof value === 'string';
function isAnswer(value: unknown): value is Hazelle.PromptAnswer | undefined {
  if (isText(value)) return true;
  if (!isRecord(value) || !isText(value.tool)) return false;
  return value.memory === undefined || (isRecord(value.memory) && typeof value.memory.text === 'string' && (value.memory.through === null || typeof value.memory.through === 'string'));
}
const CARD_TEXTS = new Set(['name', 'description', 'personality', 'scenario', 'creatorNotes', 'greeting']);
const isLore = (entry: unknown): entry is ToolOutcome['lore'][number] => isRecord(entry) && typeof entry.name === 'string' && Array.isArray(entry.keys) && entry.keys.every((key) => typeof key === 'string')
  && typeof entry.text === 'string' && typeof entry.always === 'boolean' && typeof entry.on === 'boolean'
  && (entry.secondaryKeys === undefined || Array.isArray(entry.secondaryKeys) && entry.secondaryKeys.every((key) => typeof key === 'string'))
  && (['selective', 'regex', 'caseSensitive'] as const).every((flag) => entry[flag] === undefined || typeof entry[flag] === 'boolean')
  && (entry.order === undefined || Number.isFinite(entry.order)) && (entry.priority === undefined || entry.priority === null || Number.isFinite(entry.priority))
  && (entry.position === undefined || entry.position === null || entry.position === 'before_char' || entry.position === 'after_char');
const isSaved = (value: unknown): value is Hazelle.SavedAsset[] => Array.isArray(value) && value.every((asset) => isRecord(asset) && typeof asset.name === 'string' && typeof asset.saved === 'string');
const isCardEdit = (value: unknown): value is Hazelle.CardEdit => isRecord(value) && Object.entries(value).every(([key, field]) =>
  CARD_TEXTS.has(key) ? typeof field === 'string'
    : key === 'tags' ? Array.isArray(field) && field.every((tag) => typeof tag === 'string')
    : key === 'lore' ? Array.isArray(field) && field.every(isLore)
    : key === 'assets' && isSaved(field));
const strings = (value: unknown) => Array.isArray(value) && value.every((each) => typeof each === 'string');
// Each named, and by a name or alias no other of the edit goes by: one would take the other's place.
function isPortraitEdits(value: unknown): value is Hazelle.PortraitEdit[] {
  const one = (portrait: unknown): portrait is Hazelle.PortraitEdit => isRecord(portrait) && typeof portrait.name === 'string' && portrait.name.trim() !== '' && strings(portrait.aliases) && typeof portrait.look === 'string'
    && typeof portrait.artist === 'string' && Array.isArray(portrait.outfits) && portrait.outfits.every((outfit) => isRecord(outfit) && typeof outfit.name === 'string' && typeof outfit.tags === 'string');
  if (!Array.isArray(value) || !value.every(one)) return false;
  const names = value.flatMap((portrait) => namesOf({ ...portrait, source: 'tool' }));
  return new Set(names).size === names.length;
}
const isRequestMessages = (value: unknown): value is Hazelle.RequestMessage[] => Array.isArray(value) && value.every((message) => isModelMessages([message])
  && (message.message === undefined || typeof message.message === 'string'));
const answers = (event: ToolEvent['kind'] | undefined, value: unknown) => {
  if (value === undefined) return true;
  switch (event) {
    case 'prompt': return isAnswer(value);
    case 'replying': case 'sending': case 'input': case 'tool': return typeof value === 'string';
    case 'requesting': return isRequestMessages(value);
    case 'wiring': return isRecord(value) && isJson(value);
    case 'calling': return isModelMessages(value);
    case 'showing': return Array.isArray(value) && value.every((text) => typeof text === 'string');
    default: return false;
  }
};
function isOutcome(value: unknown, event: ToolEvent['kind'] | undefined): value is ToolOutcome {
  return isRecord(value) && answers(event, value.value) && isPairs(value.writes) && isPairs(value.data)
    && Array.isArray(value.edits) && value.edits.every((edit) => isRecord(edit) && Number.isInteger(edit.index) && typeof edit.text === 'string')
    && Array.isArray(value.removed) && value.removed.every((index) => Number.isInteger(index))
    && Array.isArray(value.added) && value.added.every((item) => isRecord(item) && (item.role === 'user' || item.role === 'char') && typeof item.text === 'string')
    && Array.isArray(value.badges) && value.badges.every((badge) => isRecord(badge) && Number.isInteger(badge.index) && (badge.text === null || typeof badge.text === 'string'))
    && Array.isArray(value.lore) && value.lore.every(isLore)
    && Array.isArray(value.variables) && value.variables.every((pair) => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && !pair[0].startsWith(TOOL_VARIABLES) && (pair[1] === undefined || typeof pair[1] === 'string'));
}
type Part = (from: number, text: string) => void;
// A reply so far as a part carries it: how much of what was last told still stands, and what follows it.
function parted(part: Part) {
  let told = '';
  return (text: string) => {
    let from = 0;
    while (from < told.length && from < text.length && told[from] === text[from]) from++;
    part(from, text.slice(from));
    told = text;
  };
}
const TRIAL_CALLS = 100;
// A value as a test run's record of its calls keeps it: bytes by their length.
function shown(value: unknown): string {
  let text: string;
  try { text = JSON.stringify(value, (_key, each: unknown) => (each instanceof Uint8Array ? `<${each.length} bytes>` : each)) ?? ''; } catch { text = String(value); }
  return text.length > TOOL_LOG_CHARS ? `${text.slice(0, TOOL_LOG_CHARS)}…` : text;
}
// null: past TRIAL_CALLS, counted only.
function recorded({ calls }: EntryTrial, method: string, args: unknown[]): TrialCall | null {
  if (calls.made.length >= TRIAL_CALLS) { calls.omitted++; return null; }
  const call: TrialCall = { method, args: args.map(shown).join(', '), gave: null, failed: false };
  calls.made.push(call);
  return call;
}
// A console line of a test run, among its calls where it was written.
export function logged(trial: EntryTrial, level: string, text: string) {
  const line = recorded(trial, `console.${level}`, [text]);
  if (line) Object.assign(line, { gave: '', failed: level === 'error' });
}
// The module whose stored data an entry's calls read: its own, or for a test run the installed plugin's, if any.
const holder = (entry: Entry) => entry.trial?.installed ?? entry.module;
// A test run's calls that would write outside its outcome: storage and settings change its own copy, the rest are
// refused, each listed. null: the call runs as in any run, reading what its holder has stored. stored: the holder's
// storage keys.
function trialCall(entry: Entry, trial: EntryTrial, method: string, first: unknown, second: unknown, stored: () => string[]): { answer: unknown } | null {
  switch (method) {
    case 'storage.get': if (typeof first !== 'string') break; return trial.storage.has(first) ? { answer: trial.storage.get(first) } : null;
    case 'storage.keys': {
      const keys = new Set(stored());
      for (const [key, value] of trial.storage) {
        if (value === undefined) keys.delete(key);
        else keys.add(key);
      }
      return { answer: [...keys] };
    }
    case 'storage.set': case 'storage.delete': {
      if (typeof first !== 'string' || (method === 'storage.set' && !isJson(second))) break;
      const value = method === 'storage.set' ? second as Json : undefined;
      trial.storage.set(first, value);
      trial.writes.push({ kind: 'storage', key: first, value });
      return { answer: undefined };
    }
    case 'settings': return { answer: entry.tool.settings };
    case 'settings.set': {
      const field = entry.tool.manifest.settings.find(({ key }) => key === first);
      if (!field || !fieldValue(field, second)) break;
      entry.tool = { ...entry.tool, settings: { ...entry.tool.settings, [field.key]: second } };
      trial.writes.push({ kind: 'setting', key: field.key, value: second });
      return { answer: undefined };
    }
    case 'assets.save': case 'chat.picture': case 'chat.send': case 'chat.card.edit': case 'chat.portraits.edit': case 'module.save': case 'module.always':
      trial.writes.push({ kind: 'refused', call: method });
      throw new Error('Not run in a test');
    default: return null;
  }
  // Never on to the store-backed calls, which would write.
  throw new Error('Invalid tool call');
}
const scriptsOf = ({ regex }: Pack): Hazelle.Script[] => regex.flatMap(({ name, find, replace, stage, flags, off }) => off ? [] : [{ name, find, replace, stage, flags }]);
// A toggle the chat does not read holds null.
const packOf = ({ triggers, toggles }: Pack, values: ChatScope['toggles']): Hazelle.Pack => ({
  lua: triggers.flatMap((trigger) => (trigger.kind === 'lua' && !trigger.off ? [{ name: trigger.name, code: trigger.code }] : [])),
  toggles: toggles.flatMap((line): Hazelle.Toggle[] => {
    if (!isToggle(line)) return [];
    const { key, label } = line;
    const value = values.get(key) ?? null;
    return [line.kind === 'choice' ? { key, label, value, kind: line.kind, options: line.options } : { key, label, value, kind: line.kind }];
  }),
});
async function cardOf(store: Session['store'], module: string, character: string, card: NonNullable<ChatScope['card']>, toggles: ChatScope['toggles']): Promise<Hazelle.Card> {
  const assets = await toldAssets(store, module, cardAssets(store, character));
  return {
    id: character, name: card.name, nickname: card.nickname, description: card.description, personality: card.personality, scenario: card.scenario,
    greeting: card.greetings[0] ?? null, alternates: card.greetings.slice(1), exampleDialogue: card.exampleDialogue, additionalText: card.additionalText, systemPrompt: card.systemPrompt,
    postHistoryInstructions: card.postHistoryInstructions, creatorNotes: card.creatorNotes, creator: card.creator, version: card.version, tags: card.tags, variables: card.variables,
    scripts: scriptsOf(card), ...packOf(card, toggles), assets,
  };
}
// scope.lore holds only the character's, the cast's, the chat's own and the on modules' entries.
function lorebookOf(store: Pick<Session['store'], 'get'>, chat: string, character: string | null, scope: ChatScope): Hazelle.LoreEntry[] {
  const cast = new Set(scope.cast.map(({ id }) => id));
  const kind = (parent: string) => parent === character ? 'character' : parent === chat ? 'chat' : cast.has(parent) ? 'cast' : 'module';
  return scope.lore.map(({ id, parent, value }) => ({
    name: value.name, keys: value.keys, text: value.content, always: value.constant, on: value.enabled,
    secondaryKeys: value.secondaryKeys, selective: value.selective, regex: value.useRegex, caseSensitive: value.caseSensitive, order: value.insertionOrder, priority: value.priority, position: value.position,
    folder: loreFoldersOf(store, parent!).find((folder) => folder.id === store.get('lore', id)?.value.folder)?.name ?? null, owner: { kind: kind(parent!), id: parent! },
  }));
}
// A version's translation and the calls that wrote it (Hazelle.Message); a cost still awaited is not known yet.
const writtenBy = (version: Version | undefined): Pick<Message, 'translation' | 'calls'> => ({
  translation: version?.translation ? { text: version.translation.text, sent: version.translation.sentIn !== undefined } : null,
  calls: handedCalls(version?.receipt),
});
// A record or a chapter as 장기 기억 shows it.
const writtenOf = ({ id, sources, when, where, who, what, lines, outcome, pinned, forgotten }: Written) => ({ id, messages: sources.map(({ message }) => message), when, where, who, what, lines: lines.map(({ speaker, text }) => ({ speaker, text })), outcome, pinned: pinned === true, forgotten: forgotten === true });
const memoryOf = ({ records, chapters, state, threads }: Memory): Hazelle.Memory => ({
  records: records.map(writtenOf),
  chapters: chapters.map((chapter) => ({ ...writtenOf(chapter), records: chapter.records.map(({ id }) => id) })),
  facts: state.map(({ about, field, value }) => ({ about, field, value })),
  threads: threads.map(({ text }) => text),
});
// The chat's model calls as 응답 정보 shows them, oldest first; one with no request (refused before it was built, picked up
// after a reload) is left out. A receipt keeps a status only for a provider's refusal.
const requestsOf = ({ entries }: ChatLog): Hazelle.Requested[] => entries.flatMap(({ at, purpose, request, response, receipt: { error } }) =>
  request ? [{ at, purpose, url: request.url, body: request.body, response, status: error?.kind === 'provider' && 'status' in error ? error.status : null }] : []).sort((a, b) => a.at - b.at);
// What read answers of a chat past the frame's own: its header, as frame.chat answers the frame's, and Chat's reads.
const READS = new Set<string>(['frame.chat', 'chat.messages', 'chat.greeting', 'chat.card', 'chat.cast', 'chat.lorebook', 'chat.memory', 'chat.state.get', 'chat.variables.get', 'chat.variables.entries', 'chat.data.get', 'chat.data.keys'] satisfies Method[]);

export const header = (chat: string, scope: ChatScope): ChatHeader => ({ id: chat, character: scope.card && { name: scope.card.name, description: scope.card.description }, persona: scope.persona, length: scope.messages.length - (scope.greeting === null ? 0 : 1) });

// turn: the reply being written in a chat, which a picture may be put under (Talk.snapshot).
export type ToolServices = { pages: Pick<ScriptPages, 'pageContext' | 'readContext' | 'chatsOf' | 'pageWrite' | 'send' | 'rendered' | 'place' | 'composer' | 'onRedrawn' | 'editCard' | 'editPortraits'>; journal: Pick<ScriptJournal, 'report'>; turn: Talk['snapshot'] };

type FrameRuntime = {
  allowed(chat: string, module: string): boolean;
  publish(): void;
  lay(entry: Entry, tell?: boolean): void;
  missed(entry: Entry, what: Hazelle.LayerMiss): void;
  look(entry: Entry): Hazelle.Look | null;
  background(entry: Entry): Promise<Frame>;
  send(frame: Frame, message: Down): void;
  tell(from: Entry, to: string, channel: string, data: Json): void;
  // A room the tool asked under a message of its chat, by the message's id and the row the tool named it by.
  room(entry: Entry, chat: string, message: string, row: string | null, height: number): void;
  // The chat's screen left: the rooms under it are given back.
  left(chat: string): void;
  endFrame(frame: Frame, error: Error, closePage?: boolean): void;
  idle(entry: Entry): void;
};

export class ToolApi {
  private readonly storage: ToolStorage;
  private called: ToolHosts = new Map();
  // The frames that read a chat's rows as its screen drew them (frame.rendered), each told once when it draws anew.
  private readonly readers = new Map<string, Set<Frame>>();

  constructor(private readonly session: Pick<Session, 'store' | 'files' | 'log'>, private readonly services: ToolServices, private readonly runtime: FrameRuntime, private readonly notify: () => void) {
    this.storage = new ToolStorage(session);
    services.pages.onRedrawn((chat, left) => {
      const frames = this.readers.get(chat);
      this.readers.delete(chat);
      for (const frame of frames ?? []) this.runtime.send(frame, { kind: 'redrawn' });
      if (left) this.runtime.left(chat);
    });
  }

  readonly hosts = () => this.called;

  close() { this.storage.close(); }

  cancel(module: string) { this.storage.cancel(module); }

  private context(frame: Frame, event: unknown): Context {
    if (event !== undefined) {
      const pending = typeof event === 'number' ? frame.pending.get(event) : null;
      if (!pending || !this.runtime.allowed(pending.chat, frame.entry.module)) throw new ToolStopped();
      return pending;
    }
    const chat = this.chatOf(frame);
    const context = chat && this.services.pages.pageContext(chat, frame.entry.module, frame.closing.signal);
    if (!context || !chat) throw new Error('no-chat');
    return { ...context, chat, signal: frame.closing.signal };
  }

  // The chat a page or a frame tool's calls outside an event act on.
  chatOf(frame: Frame): string | null {
    return frame.page ? frame.page.chat : frame.entry.background === frame && isFrameTool(frame.entry.tool) ? frame.entry.chat : null;
  }

  // A test run's calls are recorded as they are made, each with its answer once it has one.
  // part: sends more of the call's answer ahead of it (protocol Down part).
  async call(frame: Frame, method: string, args: unknown[], event: unknown, cancel: AbortSignal, part: Part): Promise<unknown> {
    const { trial } = frame.entry;
    if (!trial) return this.answer(frame, method, args, event, cancel, part);
    const made = recorded(trial, called(method), args);
    try {
      const value = await this.answer(frame, method, args, event, cancel, part);
      if (made) made.gave = shown(value);
      return value;
    } catch (error) {
      if (made) Object.assign(made, { gave: errorMessage(error), failed: true });
      throw error;
    }
  }

  // Whether the tool may read chats past the one open or the chat's model calls, make modules or talk with other
  // plugins: its plugin card's answer, waited for where a chat is up to ask on.
  private async granted(frame: Frame, event: unknown, cancel: AbortSignal, use: 'chats' | 'requests' | 'modules' | 'plugins'): Promise<boolean> {
    const { entry } = frame;
    if (!entry.tool.manifest.uses.includes(use)) return false;
    const answered = live(this.session.store.get('module', entry.module))?.value[GRANTS[use]];
    if (answered !== undefined || (event === undefined && this.chatOf(frame) === null)) return answered === true;
    const context = this.context(frame, event);
    return context.host.granted(use, entry.module, AbortSignal.any([context.signal, cancel]));
  }

  // past: the chat a read is of (Hazelle.Api read), in place of the frame's or the event's own.
  private async answer(frame: Frame, method: string, args: unknown[], event: unknown, cancel: AbortSignal, part: Part, past?: Context): Promise<unknown> {
    const entry = frame.entry;
    if (!entry.trial && !live(this.session.store.get('module', entry.module))) throw new ToolStopped();
    const [first, second] = args;
    if (entry.trial) {
      const kept = trialCall(entry, entry.trial, method, first, second, () => toolKeys(this.session.store, holder(entry)));
      if (kept) return kept.answer;
    }
    const own = !frame.page && isFrameTool(entry.tool);
    switch (method) {
      case 'frame.chat': {
        if (!own) break;
        const chat = this.chatOf(frame);
        const context = chat && this.services.pages.pageContext(chat, entry.module, frame.closing.signal);
        return context ? header(chat, context.scope) : null;
      }
      case 'frame.show':
        if (!own) break;
        entry.shown = true;
        this.runtime.lay(entry);
        entry.slot?.place(frame.connection.frame);
        this.runtime.publish();
        return;
      case 'frame.hide':
        if (!own) break;
        entry.shown = false;
        entry.slot?.place(null);
        entry.slot?.close();
        this.runtime.lay(entry);
        this.runtime.publish();
        return;
      case 'frame.layer': {
        const boxes = (value: unknown): value is Hazelle.LayerBox[] => Array.isArray(value) && value.length <= 64 && value.every((box) => Array.isArray(box) && box.length === 4 && box.every((edge) => typeof edge === 'number' && Number.isFinite(edge)));
        if (!own || !boxes(first) || !boxes(args[1])) break;
        entry.region = { takes: first, shows: args[1] };
        this.runtime.lay(entry, false);
        return;
      }
      case 'frame.missed':
        if (!own || (first !== 'down' && first !== 'up' && first !== 'over')) break;
        this.runtime.missed(entry, first);
        return;
      case 'frame.menu':
        if (!own || !isMenu(first)) break;
        entry.menu = first.map(({ id, label }) => ({ id, label }));
        this.runtime.publish();
        return;
      case 'frame.actions':
        if (!own || !isMenu(first)) break;
        if (first.length > TOOL_ACTIONS || first.some(({ label }) => [...label].length > TOOL_ACTION_CHARS)) throw new Error(`At most ${TOOL_ACTIONS} message actions, each named in ${TOOL_ACTION_CHARS} characters`);
        entry.actions = first.map(({ id, label }) => ({ id, label }));
        this.runtime.publish();
        return;
      case 'frame.functions': {
        if (!own || !Array.isArray(first)) break;
        const made = first.flatMap((item) => functionOf(item) ?? []);
        if (made.length < first.length || new Set(made.map(({ name }) => name)).size < made.length) throw new Error('Each tool for the model needs a name of its own that a //@tool line takes, and a description');
        entry.functions = made;
        return;
      }
      case 'frame.tell': {
        const data = args[2];
        if (!own || typeof first !== 'string' || typeof second !== 'string' || !isJson(data)) break;
        if (!(await this.granted(frame, event, cancel, 'plugins'))) throw new Error('not-allowed');
        this.runtime.tell(entry, first, second, data);
        return;
      }
      case 'frame.missing': {
        if (!own || typeof first !== 'string') break;
        const from = { kind: 'module', id: entry.module } as const;
        const log = { stage: 'call', pack: from, script: entry.tool.manifest.displayName, at: Date.now(), duration: 0, logs: [], writes: [], errors: [], missing: [first], stopped: false, changed: false, handled: false, truncated: false };
        // A declined name is told when read, which a plugin's typeof guard does too: 점검 lists it, no toast, since a
        // guard is not a failure and a call to it fails as an error anyway. A name Risu lacks too fails there as it does
        // here, so it is listed and is no notice of a gap.
        this.services.journal.report(entry.chat ?? '', { errors: [], missing: RISU_DECLINED.has(first) || !risuHas(first) ? [] : [first], trace: { entries: [log], omitted: 0 } }, from);
        pluginMissed(first, entry.module);
        return;
      }
      case 'frame.look':
        if (!own) break;
        return this.runtime.look(entry);
      case 'frame.place': {
        const node = args[2];
        if (!own || typeof first !== 'string' || (second !== undefined && second !== null && typeof second !== 'string') || (node !== undefined && !isLayerNode(node))) break;
        if (!this.runtime.allowed(first, entry.module)) throw new ToolStopped();
        return this.services.pages.place(first, second, node);
      }
      case 'frame.room': {
        const height = args[2];
        if (!own || typeof first !== 'string' || (second !== null && typeof second !== 'string') || typeof height !== 'number' || !Number.isFinite(height) || height < 0) break;
        if (first !== this.chatOf(frame)) throw new Error('A room is kept only in the chat open for the frame');
        const context = this.services.pages.pageContext(first, entry.module, frame.closing.signal);
        if (!context) throw new ToolStopped();
        const { messages, greeting } = context.scope;
        const message = second === null ? (greeting === null ? undefined : messages[0]!.message) : messages.slice(greeting === null ? 0 : 1).find((each) => each.message === second)?.message;
        if (message === undefined) throw new Error(second === null ? 'This chat has no greeting' : `This chat holds no message ${second}`);
        this.runtime.room(entry, first, message, second, height);
        return;
      }
      case 'frame.composer':
        if (!own || typeof first !== 'string') break;
        if (!this.runtime.allowed(first, entry.module)) throw new ToolStopped();
        return this.services.pages.composer(first);
      case 'frame.rendered': {
        const ats = Array.isArray(second) ? second.map(screenAt) : [undefined];
        if (!own || typeof first !== 'string' || !ats.every((at) => at !== undefined)) break;
        if (!this.runtime.allowed(first, entry.module)) throw new ToolStopped();
        const drawn = ats.map((at) => this.services.pages.rendered(first, at));
        this.readers.set(first, (this.readers.get(first) ?? new Set()).add(frame));
        return { css: drawn.find((row) => row !== null)?.css ?? '', rows: drawn.map((row) => row && { html: row.html, text: row.text }) };
      }
      case 'storage.get': if (typeof first === 'string') return this.storage.read(holder(entry), first); break;
      case 'storage.keys': return toolKeys(this.session.store, entry.module);
      case 'storage.set': if (typeof first === 'string' && isJson(second)) return this.storage.write(entry.module, first, second); break;
      case 'storage.delete': if (typeof first === 'string') return this.storage.write(entry.module, first, undefined); break;
      case 'assets.save': {
        if (!(first instanceof Uint8Array)) break;
        this.storage.take(entry.module);
        const saved = await saveToolAsset(this.session.store, this.session.files, entry.module, new Uint8Array(first));
        if (!saved.ok) throw new Error(saved.error);
        return saved.data;
      }
      case 'assets.read': {
        if (typeof first !== 'string') break;
        const read = await readToolAsset(this.session.store, this.session.files, holder(entry), first);
        if (!read.ok) throw new Error(read.error);
        return read.data;
      }
      case 'chat.picture': {
        const [, at, bytes, caption, paragraph, slot] = args;
        if (typeof first !== 'string' || !isRecord(at) || typeof at.id !== 'string' || typeof at.version !== 'string' || !(bytes instanceof Uint8Array) || (caption !== null && typeof caption !== 'string')
          || (paragraph !== null && !(Number.isInteger(paragraph) && (paragraph as number) >= 0)) || typeof slot !== 'string' || slot.length > TOOL_KEY_CHARS) break;
        if (!this.runtime.allowed(first, entry.module)) throw new ToolStopped();
        this.storage.take(entry.module);
        const tool = { module: entry.module, name: live(this.session.store.get('module', entry.module))!.value.name };
        const saved = await attachIllustration(this.session, this.services.turn(first), first, tool, { message: at.id, version: at.version }, new Uint8Array(bytes), { caption, paragraph: paragraph as number | null, slot });
        if (!saved.ok) throw new Error(saved.error);
        return;
      }
      case 'chat.send': {
        if (typeof first !== 'string' || typeof second !== 'string') break;
        if (!this.runtime.allowed(first, entry.module)) throw new ToolStopped();
        if (!entry.tool.manifest.uses.includes('model')) return { ok: false, reason: 'not-declared' } satisfies Hazelle.SendAnswer;
        return this.services.pages.send(first, second, { kind: 'module', id: entry.module }, AbortSignal.any([frame.closing.signal, cancel]));
      }
      case 'chat.card.edit': {
        if (typeof first !== 'string' || !isCardEdit(second)) break;
        if (!this.runtime.allowed(first, entry.module)) throw new ToolStopped();
        return this.services.pages.editCard(first, second, { kind: 'module', id: entry.module }, AbortSignal.any([frame.closing.signal, cancel]));
      }
      case 'chat.portraits.edit': {
        const cast = args[2];
        if (typeof first !== 'string' || (cast !== null && typeof cast !== 'string')) break;
        if (!isPortraitEdits(second)) throw new Error('Invalid portraits: see PortraitEdit in hazelle.d.ts');
        if (!this.runtime.allowed(first, entry.module)) throw new ToolStopped();
        return this.services.pages.editPortraits(first, second.map(({ name, aliases, look, outfits, artist }) => ({ name, aliases, look, outfits: outfits.map(({ name, tags }) => ({ name, tags })), artist })), cast, { kind: 'module', id: entry.module }, AbortSignal.any([frame.closing.signal, cancel]));
      }
      case 'chat.rendered': {
        const at = screenAt(second);
        if (typeof first !== 'string' || at === undefined) break;
        if (!this.runtime.allowed(first, entry.module)) throw new ToolStopped();
        return this.services.pages.rendered(first, at);
      }
      case 'settings': return this.session.store.get('tool', toolId(entry.module))!.value.settings;
      case 'settings.set': {
        const field = entry.tool.manifest.settings.find(({ key }) => key === first);
        if (!field || !fieldValue(field, second)) break;
        this.storage.take(entry.module);
        const saved = await setToolSettings(this.session, entry.module, { [field.key]: second });
        if (!saved.ok) throw new Error(saved.error);
        return;
      }
      case 'account': {
        const { store } = this.session;
        const { persona: current, modules: always = [] } = accountSettings(store);
        const characters = store.list('character').filter((each) => live(each));
        const shelved = ownOrder(store.get('order', ORDER_ID)?.value.ids ?? [], characters, nest(store.list('folder'), 'character'), ({ value }) => value);
        const folderOf = ({ id, value, children }: FolderTree): Hazelle.ShelfFolder => ({ id, name: value.name, folders: children.map(folderOf), characters: shelved.byFolder.get(id)!.direct.map((each) => each.id) });
        return {
          personas: store.list('persona').flatMap((each) => live(each) ? [{ id: each.id, name: each.value.name, description: each.value.description, picture: each.value.picture, current: each.id === current }] : []),
          characters: characters.map(({ id, value }) => ({ id, name: value.card.name })),
          shelf: { folders: shelved.folders.map(folderOf), loose: shelved.loose.map((each) => each.id) },
          plugins: modulesAndPlugins(store).plugins.map(({ module: { id, value }, manifest }) => ({
            id, name: manifest.name, displayName: value.name, version: manifest.version, always: always.includes(id), risu: manifest.risu !== undefined, talks: manifest.talks ?? [],
          })),
        } satisfies Hazelle.Account;
      }
      case 'chats':
        if (typeof first !== 'string') break;
        return await this.granted(frame, event, cancel, 'chats') ? this.services.pages.chatsOf(first) : null;
      case 'read': {
        const asked = args[2];
        if (typeof first !== 'string' || typeof second !== 'string' || !READS.has(second) || !Array.isArray(asked)) break;
        if (!(await this.granted(frame, event, cancel, 'chats'))) throw new Error('not-allowed');
        if (!live(this.session.store.get('chat', first))) throw new Error('gone');
        const { signal } = frame.closing;
        const of = { ...this.services.pages.readContext(first, signal), chat: first, signal };
        return second === 'frame.chat' ? header(first, of.scope) : this.answer(frame, second, asked, undefined, cancel, part, of);
      }
      case 'modules':
        return await this.granted(frame, event, cancel, 'modules') ? madeModules(this.session.store, entry.module) : null;
      case 'module.save': {
        if (!isRecord(first) || !isJson(first) || !isSaved(second)) break;
        if (!(await this.granted(frame, event, cancel, 'modules'))) throw new Error('not-allowed');
        const saved = await saveMadeModule(this.session.store, entry.module, first, second);
        if (!saved.ok) throw new Error(saved.error);
        return saved.data;
      }
      case 'module.always': {
        if (typeof first !== 'string' || typeof second !== 'boolean') break;
        if (!(await this.granted(frame, event, cancel, 'modules'))) throw new Error('not-allowed');
        const set = await setMadeAlways(this.session.store, entry.module, first, second);
        if (!set.ok) throw new Error(set.error);
        return undefined;
      }
      case 'post':
        if (isJson(first)) {
          if (frame.page) this.runtime.send(await this.runtime.background(entry), { kind: 'message', data: first });
          else for (const page of entry.pages) this.runtime.send(page, { kind: 'message', data: first });
          return;
        }
        break;
      case 'page.close': if (frame.page) { this.runtime.endFrame(frame, new ToolStopped(), true); this.runtime.idle(entry); return; } break;
      default: {
        const context = past ?? this.context(frame, event);
        const owner = { kind: 'module', id: entry.module } as const;
        if (method === 'chat.messages') {
          const state = await this.state(frame, context);
          const greeting = context.scope.greeting === null ? 0 : 1;
          const versions = new Map(this.session.store.foldedChat(context.chat).messages.flatMap(({ versions }) => versions.map((version) => [version.id, version] as const)));
          const messages: Message[] = context.scope.messages.slice(greeting).map((message, index) => ({
            index, id: message.message, version: message.id, role: message.role === 'user' ? 'user' : 'char', text: state.texts[index + greeting]!, raw: message.text, time: message.time ?? 0, ...writtenBy(versions.get(message.id)),
          }));
          if (past) return { from: 0, items: messages };
          const tail = changedTail(frame.messages, messages, (a, b) => a.id === b.id && a.version === b.version && a.role === b.role && a.text === b.text && a.raw === b.raw && a.time === b.time
            && a.translation?.text === b.translation?.text && a.translation?.sent === b.translation?.sent && a.calls.length === b.calls.length && a.calls.at(-1)?.cost?.amount === b.calls.at(-1)?.cost?.amount);
          frame.messages = messages;
          return tail;
        }
        if (method === 'chat.card') {
          const character = live(this.session.store.get('chat', context.chat))?.value.character ?? null;
          return character === null || !context.scope.card ? null : cardOf(this.session.store, entry.module, character, context.scope.card, context.scope.toggles);
        }
        if (method === 'chat.cast') return Promise.all(context.scope.cast.map(({ id, card }) => cardOf(this.session.store, entry.module, id, card, context.scope.toggles)));
        if (method === 'chat.portraits') {
          const { store } = this.session;
          const chat = live(store.get('chat', context.chat))!.value;
          const cast = new Set(context.scope.cast.map(({ id }) => id));
          const kind = (owner: string) => owner === chat.character ? 'character' : cast.has(owner) ? 'cast' : store.get('persona', owner) ? 'persona' : 'module';
          return portraitOwners(store, chat).map((id) => ({ owner: { kind: kind(id), id }, portraits: store.get('likeness', likenessId(id))?.value.portraits ?? [] })) satisfies Hazelle.Portraits[];
        }
        if (method === 'chat.asset' && typeof first === 'string') {
          const character = live(this.session.store.get('chat', context.chat))?.value.character ?? null;
          const asset = [...(character === null ? [] : [character]), ...context.scope.cast.map(({ id }) => id)].flatMap((owner) => cardAssets(this.session.store, owner)).find(({ id }) => id === first);
          if (!asset) return null;
          const read = await this.session.files.read(asset.value.file, { signal: context.signal });
          if (!read.ok) throw new Error(read.error);
          return { type: asset.value.type, bytes: read.data };
        }
        if (method === 'chat.memory') return memoryOf(chatMemory(this.session.store, context.chat));
        if (method === 'chat.requests') return await this.granted(frame, event, cancel, 'requests') ? requestsOf(this.session.log.of(context.chat)) : null;
        if (method === 'chat.lorebook') return lorebookOf(this.session.store, context.chat, live(this.session.store.get('chat', context.chat))?.value.character ?? null, context.scope);
        if (method === 'chat.cbs' && typeof first === 'string') return (await this.read(frame, context, (lane) => this.session.store.evaluation.toolText(lane, context.scope, first, context.signal))).read;
        if (method === 'chat.inlay' && typeof first === 'string') {
          const inlay = context.scope.inlays.find(({ name, type }) => name === first && type !== SIGNATURE);
          if (!inlay) return null;
          const read = await this.session.files.read(this.session.store.get('inlay', inlay.id)!.value.file, { signal: context.signal });
          if (!read.ok) throw new Error(read.error);
          return { type: inlay.type, bytes: read.data };
        }
        if (method === 'chat.setup') {
          const { store } = this.session;
          const chat = live(store.get('chat', context.chat))!.value;
          const persona = chatPersona(store, chat);
          const { auto, pov, comic, model } = chatIllustrate(store, chat);
          const image = imageRoute(store, model);
          return {
            illustrate: { auto, note: chat.illustrateNote ?? '', pov, comic, model: 'kind' in image ? null : imageModelOf(image), characters: 'kind' in image ? null : image.draws.mostCharacters(image.model) },
            persona: persona.kind === 'persona' ? persona.persona.id : null,
            limits: limitsOf(store, chat),
            models: modelLimits(store, chat, entry.tool.manifest, { kind: 'module', id: holder(entry) }),
            roles: rolesOf(store, chat, entry.tool.manifest, { kind: 'module', id: holder(entry) }),
            modules: packsOf(store, chat).flatMap(({ id, pack, module }) => module ? [{ id, name: store.get('module', id)!.value.name, regex: scriptsOf(pack), ...packOf(pack, context.scope.toggles) }] : []),
          } satisfies Hazelle.Setup;
        }
        if (method === 'chat.greeting') return context.scope.greeting === null ? null : (await this.state(frame, context)).texts[0]!;
        if (method === 'chat.state.get' && typeof first === 'string') return decodeState(new Map((await this.state(frame, context)).variables).get(toolVar(entry.tool.manifest, first)));
        if (method === 'chat.variables.get' && typeof first === 'string' && !first.startsWith(TOOL_VARIABLES)) return held((await this.state(frame, context)).variables).get(first);
        if (method === 'chat.variables.entries') return [...held((await this.state(frame, context)).variables)].filter(([name]) => !name.startsWith(TOOL_VARIABLES));
        if (method === 'chat.data.get' && typeof first === 'string') return toolChatData(this.session.store, holder(entry), context.chat, first);
        if (method === 'chat.data.keys') return toolChatKeys(this.session.store, holder(entry), context.chat);
        if (method === 'embed' && Array.isArray(first) && first.every((text) => typeof text === 'string') && (second === null || second === 'query' || second === 'document')) {
          if (!entry.tool.manifest.uses.includes('embed')) return { ok: false, reason: 'not-declared' };
          return context.host.embed(first as string[], second, owner, AbortSignal.any([context.signal, cancel]));
        }
        if (method === 'decide' && typeof first === 'string' && (args[2] === undefined || args[2] === null || typeof args[2] === 'string')) {
          if (!isQuestions(second)) throw new Error('Invalid questions: see DecideQuestion in hazelle.d.ts');
          const role = args[2] ?? null;
          if (role !== null && !ownModel(entry.tool.manifest, role, 'decide')) throw new Error(`No decision model named ${role}: declare it with //@decide-model`);
          if (!entry.tool.manifest.uses.includes('decide')) return { ok: false, reason: 'not-declared' };
          return context.host.decide(first, second, owner, AbortSignal.any([context.signal, cancel]), role);
        }
        if (method === 'draw' && (second === undefined || second === null || typeof second === 'string')) {
          if (!isDrawRequest(first)) throw new Error('Invalid picture: see DrawRequest in hazelle.d.ts');
          const role = second ?? null;
          if (role !== null && !ownModel(entry.tool.manifest, role, 'image')) throw new Error(`No image model named ${role}: declare it with //@image-model`);
          if (!entry.tool.manifest.uses.includes('draw')) return { ok: false, reason: 'not-declared' };
          return context.host.draw(first, owner, AbortSignal.any([context.signal, cancel]), role);
        }
        if (method === 'speak' && typeof first === 'string' && first.trim() !== '') {
          const [, parts = null, into = null, voice = null] = args;
          if (!(parts === null || (Array.isArray(parts) && parts.every((each) => SPEECH_PART_ORDER.some((part) => part === each)))) || !(into === null || typeof into === 'string') || !(voice === null || typeof voice === 'string')) throw new Error('Invalid speak options: see Chat.speak in hazelle.d.ts');
          if (!entry.tool.manifest.uses.includes('speak')) return { ok: false, reason: 'not-declared' };
          return context.host.speak(first, owner, AbortSignal.any([context.signal, cancel]), { ...(parts && { parts }), ...(into !== null && { into }), ...(voice !== null && { voice }) });
        }
        if (method === 'voices') {
          if (!entry.tool.manifest.uses.includes('speak')) return { ok: false, reason: 'not-declared' } satisfies Hazelle.VoicesAnswer;
          const listed = await context.host.voices(owner, AbortSignal.any([context.signal, cancel]));
          return listed.ok ? { ok: true, voices: listed.voices.map(handedVoice) } : listed;
        }
        if (method === 'model' && typeof first === 'string') {
          if (!isAsked(second)) throw new Error('Invalid messages: see AskedMessage in hazelle.d.ts');
          const settings = args[4] ?? {};
          if (!isModelSettings(settings)) throw new Error('Invalid settings: see ModelSettings in hazelle.d.ts');
          textRole(entry.tool.manifest, first);
          if (!entry.tool.manifest.uses.includes('model')) return { ok: false, reason: 'not-declared' };
          return modelAnswer(await context.host.model(first, second.map(({ role, content, cache, pictures }) => ({ role, content, ...(cache && { cache }), ...(pictures?.length && { pictures }) })), owner, AbortSignal.any([context.signal, cancel]), args[2] === true ? parted(part) : undefined, args[3] === true, settings));
        }
        if (method === 'translate' && typeof first === 'string' && (second === null || typeof second === 'string') && (args[3] === undefined || args[3] === null || typeof args[3] === 'string')) {
          const role = args[3] ?? null;
          if (role !== null) textRole(entry.tool.manifest, role);
          if (!entry.tool.manifest.uses.includes('model')) return { ok: false, reason: 'not-declared' };
          return modelAnswer(await context.host.translate(first, second, owner, AbortSignal.any([context.signal, cancel]), args[2] === true ? parted(part) : undefined, role));
        }
        if (method === 'fetch' && typeof first === 'string' && URL.canParse(first) && isRequest(second)) {
          if (!entry.tool.manifest.uses.includes('network')) return { ok: false, reason: 'not-declared' } satisfies Hazelle.FetchAnswer;
          return this.fetch(entry, context, relayed(first, second), cancel);
        }
        if (method === 'tokens' && typeof first === 'string') return context.host.tokens(first);
        if (method === 'lore' && (first === null || typeof first === 'number' && Number.isFinite(first) && first >= 0)) return context.host.lore(first);
        if (method === 'ask' && isQuestion(first)) return context.host.ask(first, owner, context.signal);
        if (method === 'say' && (first === 'normal' || first === 'error') && typeof second === 'string') return context.host.say(first, second, owner);
        if (method === 'undoable' && event === undefined && typeof first === 'string' && typeof second === 'number') {
          if (!context.host.undoable(first, owner, { run: () => this.runtime.send(frame, { kind: 'undo', key: second }), gone: frame.closing.signal })) throw new Error('flood');
          return;
        }
        if (method === 'chat.open') {
          if (frame.page || isFrameTool(entry.tool) || !entry.tool.manifest.page) break;
          if ([...entry.pages].some(({ page }) => page?.chat === context.chat)) return;
          entry.asks = context.chat;
          this.runtime.publish();
          return;
        }
        if (method === 'progress' && typeof first === 'string') return context.host.progress(first.trim().slice(0, TOOL_PROGRESS_CHARS));
      }
    }
    throw new Error('Invalid tool call');
  }

  private async fetch(entry: Entry, context: Context, request: HttpRequest, cancel: AbortSignal): Promise<Hazelle.FetchAnswer> {
    const signal = AbortSignal.any([context.signal, cancel]);
    const result = await context.host.fetch(request, entry.module, signal);
    if (result.ok || (result.reason !== 'not-allowed' && result.reason !== 'stopped')) this.tally(entry.module, new URL(request.url).hostname);
    if (!result.ok) return result;
    const { response } = result;
    try {
      return { ok: true, status: response.status, headers: [...response.headers].filter(([name]) => name !== RELAY_HEADER), body: await response.arrayBuffer() };
    } catch {
      return { ok: false, reason: signal.aborted ? 'stopped' : 'offline' };
    }
  }

  private tally(module: string, host: string) {
    const hosts = new Map(this.called.get(module));
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
    this.called = new Map([...this.called, [module, hosts]]);
    this.notify();
  }

  networkOn(entry: Entry): boolean {
    return entry.tool.manifest.uses.includes('network') && live(this.session.store.get('module', entry.module))?.value.network === true;
  }

  private state(frame: Frame, context: Context): Promise<ToolState> {
    context.state ??= context.event === undefined ? this.outside(frame, context) : this.evaluate(frame, context);
    return context.state;
  }

  private outside(frame: Frame, context: Context): Promise<ToolState> {
    const { messages } = this.session.store.foldedChat(context.chat);
    const minute = Math.floor(context.scope.clock.now / 60_000);
    const held = frame.outside.get(context.chat);
    if (held?.messages === messages && held.minute === minute) return held.state;
    const kept = { messages, minute, state: this.evaluate(frame, context) };
    frame.outside.delete(context.chat);
    frame.outside.set(context.chat, kept);
    if (frame.outside.size > 2) frame.outside.delete(frame.outside.keys().next().value!);
    kept.state.catch(() => { if (frame.outside.get(context.chat) === kept) frame.outside.delete(context.chat); });
    return kept.state;
  }

  private evaluate(frame: Frame, context: Context): Promise<ToolState> {
    return this.read(frame, context, (lane) => this.session.store.evaluation.state(lane, context.scope, '', context.signal));
  }

  // Concurrent events have immutable snapshots but one ordered changed-tail transport per frame.
  private read<T extends object>(frame: Frame, context: Context, job: (lane: Lane<'tool'>) => Promise<T | RanAway>): Promise<T> {
    frame.lanes.add(context.chat);
    const lane = { asker: 'tool', chat: context.chat, tool: `${frame.entry.module}:${frame.id}` } as const;
    const reading = frame.reading.catch(() => {}).then(async () => {
      const read = await job(lane);
      if ('kind' in read) throw new Runaway();
      return read;
    });
    frame.reading = reading.catch(() => {});
    return reading;
  }

  async convert(frame: Frame, context: Context, value: unknown): Promise<ScriptOutcome> {
    if (!isOutcome(value, context.event)) throw new Error('Invalid tool outcome');
    const greeting = context.scope.greeting === null ? 0 : 1;
    const within = ({ index }: { index: number }) => index >= 0 && index < context.scope.messages.length - greeting;
    const edits = value.edits.filter(within);
    const variables = new Map(value.variables);
    const state = edits.length || [...variables.values()].includes(undefined) ? await this.state(frame, context) : null;
    // An unset is written as what an unset name reads as (engine/lua/state write), and not at all over a name that
    // reads so already: a tool that unsets one each turn adds nothing to the chat.
    const written = [...variables].flatMap(([name, text]): [string, string][] => {
      if (text !== undefined) return [[name, text]];
      const unset = unsetValue(defaultVariables(context.scope), name);
      return (new Map(state!.variables).get(name) ?? UNSET) === unset ? [] : [[name, unset]];
    });
    const data = [...new Map(value.data)];
    const badges = [...new Map(value.badges.map(({ index, text }) => [index, text]))].map(([index, text]) => ({ index, text }));
    // A page's write takes its share of the write rate before it is converted (pageWrite).
    if (context.event && (data.length || badges.length || value.lore.length)) this.storage.take(frame.entry.module);
    const story = context.event && STORY_LOCKED.has(context.event) ? { edits: [], added: [] } : { edits: edits.map((edit) => ({ ...edit, wrote: state!.wrote[edit.index + greeting]! })), removed: value.removed.filter((index) => within({ index })), added: value.added.map((item) => ({ ...item, before: null })) };
    return { ...noOutcome(), value: value.value, handled: true, writes: [...[...new Map(value.writes)].map(([key, json]): [string, string] => [toolVar(frame.entry.tool.manifest, key), encodeState(json)]), ...written], ...story, lore: value.lore.map(toolLore), tool: { data, badges } };
  }

  async pageWrite(frame: Frame, value: unknown) {
    this.storage.take(frame.entry.module);
    const context = this.context(frame, undefined);
    const outcome = await this.convert(frame, context, value);
    if (!frame.closing.signal.aborted) await this.services.pages.pageWrite(context.chat, frame.entry.module, outcome);
  }
}
