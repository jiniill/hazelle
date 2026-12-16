import { toBase64 } from '../../base64';
import { isRecord } from '../../record';
import { MOST_REDIRECTS, RELAY_HEADER, RELAY_METHODS } from '../../contracts/http';
import { checkTarget, loopback } from '../../contracts/target';
import { Runaway } from '../../engine/cbs/evaluate';
import { SIGNATURE } from '../../engine/assets';
import { functionOf } from '../../engine/import/tool';
import { UNSET, type ToolEvent, type ToolIssue, type ToolRequest, type ModelMessage, type Question } from '../../engine/script-api';
import { defaultVariables } from '../../engine/render';
import { unsetValue } from '../../engine/cbs/tags';
import { live } from '../../model/library';
import { toolId } from '../../model/tool';
import { isQuestions } from '../../connectors/decide';
import { namesOf } from '../../engine/likeness';
import { isDrawRequest, isShape } from '../../engine/illustrate';
import { isBinary, isJson, TOOL_LOG_CHARS, TOOL_VARIABLES, toolVar, type Json } from '../../tool-api/manifest';
import { LIMITS } from '../../tool-api/limits';
import { imageSize } from '../../engine/import/card';
import { called, deviceMethod, QUIET, STORY_LOCKED, TOOL_ISSUES, type Down, type Method, type ToolOutcome } from '../../tool-api/protocol';
import { RISU_DECLINED, risuHas } from '../../tool-api/risu-methods';
import { isLayerBoxes, isLayerNode } from '../../tool-api/layer-node';
import { pluginMissed } from '../diagnostics/auto-diagnosis';
import type { Talk } from '../chat/talk';
import type { ToolState } from '../evaluation/evaluation-core';
import type { Lane } from '../evaluation/evaluation';
import type { RanAway } from '../../engine/pipeline';
import { changedTail } from '../evaluation/history-delta';
import { saveInlay } from '../files/attachments';
import { attachIllustration, type Illustrator } from '../tasks/illustrate';
import { illustrateOf } from './hands/illustrate';
import { chatMemory } from '../tasks/memory-read';
import { SPEECH_PART_ORDER } from '../../model/speech';
import type { ScriptOutcome } from '../scripts/lua/event';
import { toolLore } from '../library/lore';
import { GRANTS } from '../library/pack';
import { noOutcome, ToolStopped } from '../scripts/binding';
import type { ScreenAt, ScriptPages } from '../scripts/pages';
import type { ScriptJournal } from '../scripts/journal';
import type { Session } from '../session';
import type { MenuItem, ToolHosts, ToolIssues } from './facade';
import { blockedResource, requestIssue } from './issues';
import { errorMessage } from '../../error-message';
import { isFrameTool, type Context, type Entry, type EntryTrial, type Frame, type TrialCall } from './frame-state';
import { decodeState, encodeState } from './state';
import { madeModules, saveMadeModule, setMadeAlways } from './made';
import { account, header, libraryModules, setupOf } from './hands/account';
import { readToolAsset, saveToolAsset, settingValue, setToolSettings, toolChatData, toolChatKeys, toolKeys, ToolStorage } from './store';
import { memoryOf, memorySettingsOf } from './hands/memory';
import { detailsOf, fileOf, messagesOf, requestsOf, sameMessage, versionsOf } from './hands/message';
import { handedVoice, isModelSettings, modelAnswer, modelLimits, ownModel, rolesOf, textRole } from './hands/models';
import { cardOf, chatAsset, isCardEdit, isLore, isSaved, loreEntryOf, loreFiredOf, loreFoldersIn, lorebookOf, packsSetup, portraitsOf } from './hands/card';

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
// Pictures go with a user message alone, each one a picture by its header.
function isAsked(value: unknown): value is Hazelle.AskedMessage[] {
  if (!isModelMessages(value)) return false;
  const pictures = value.flatMap(({ role, pictures }: Hazelle.AskedMessage): unknown[] => pictures === undefined ? [] : role === 'user' && Array.isArray(pictures) ? pictures : [null]);
  return pictures.every((bytes) => bytes instanceof Uint8Array && imageSize(bytes) !== null);
}
// A frame's extra methods stop at the host unless the device service was granted explicitly.
type Asked = Pick<ToolRequest, 'method' | 'headers'> & { follow?: boolean; body: string | Uint8Array | null };
function isRequest(value: unknown, frame: boolean): value is Asked {
  return isRecord(value) && (RELAY_METHODS.some((method) => method === value.method) || (frame && deviceMethod(value.method))) && (value.follow === undefined || typeof value.follow === 'boolean') && isRecord(value.headers) && Object.values(value.headers).every((each) => typeof each === 'string')
    && (value.body === null || (value.method !== 'GET' && (typeof value.body === 'string' || value.body instanceof Uint8Array)));
}
// The relay's envelope of it, bytes as base64.
const relayed = (url: string, { method, headers, body }: Asked): ToolRequest => (body instanceof Uint8Array ? { url, method, headers, body: toBase64(body), binary: true } : { url, method, headers, body });
// A name that reads as unset is not held, as a tool's own state is not (decodeState).
const held = (variables: [string, string][]) => new Map(variables.filter(([, value]) => value !== UNSET));
const isPairs = (value: unknown) => Array.isArray(value) && value.every((pair) => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && (pair[1] === undefined || isJson(pair[1])));
const isText = (value: unknown) => value === undefined || value === null || typeof value === 'string';
function isAnswer(value: unknown): value is Hazelle.PromptAnswer | undefined {
  if (isText(value)) return true;
  if (!isRecord(value) || !isText(value.tool)) return false;
  return value.memory === undefined || (isRecord(value.memory) && typeof value.memory.text === 'string' && (value.memory.through === null || typeof value.memory.through === 'string'));
}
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
    case 'replying': case 'translated': case 'sending': case 'input': case 'tool': return typeof value === 'string';
    case 'requesting': return isRequestMessages(value);
    case 'wiring': return isRecord(value) && isJson(value);
    case 'calling': case 'translating': return isModelMessages(value);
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
      if (typeof first !== 'string' || (method === 'storage.set' && (isBinary(second) || !isJson(second)))) break;
      const value = method === 'storage.set' ? second as Json : undefined;
      trial.storage.set(first, value);
      trial.writes.push({ kind: 'storage', key: first, value });
      return { answer: undefined };
    }
    case 'settings': return { answer: entry.tool.settings };
    case 'settings.set': {
      if (typeof first !== 'string') break;
      const value = settingValue(entry.tool.manifest, first, second);
      if (value === undefined) break;
      entry.tool = { ...entry.tool, settings: { ...entry.tool.settings, [first]: value } };
      trial.writes.push({ kind: 'setting', key: first, value });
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
// What read answers of a chat past the frame's own: its header, as frame.chat answers the frame's, and Chat's reads.
const READS = new Set<string>(['frame.chat', 'chat.messages', 'chat.greeting', 'chat.card', 'chat.cast', 'chat.lorebook', 'chat.loreFolders', 'chat.memory', 'chat.state.get', 'chat.variables.get', 'chat.variables.entries', 'chat.data.get', 'chat.data.keys', 'chat.setup', 'chat.portraits', 'chat.inlay', 'chat.asset', 'chat.versions', 'chat.details', 'chat.file'] satisfies Method[]);

// turn: the reply being written in a chat, which a picture may be put under (Talk.snapshot). drawings: told of a picture
// put, which takes its plugin's sketch there away.
export type ToolServices = { pages: Pick<ScriptPages, 'pageContext' | 'readContext' | 'chatsOf' | 'pageWrite' | 'send' | 'rendered' | 'place' | 'composer' | 'onRedrawn' | 'editCard' | 'editPortraits'>; journal: Pick<ScriptJournal, 'report'>; turn: Talk['snapshot']; drawings: Pick<Illustrator, 'landed'> };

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

// Read off the connection as it comes, whether or not the plugin reads it: an answer left unread would hold the page's
// own way to the server (six connections over HTTP/1.1, one shared window over HTTP/2).
function arriving(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream({
    start(controller) {
      const next = async () => {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return controller.close();
          controller.enqueue(value);
        }
      };
      void next().catch((error: unknown) => controller.error(error));
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

export class FetchStream {
  readonly ok = true;
  constructor(readonly status: number, readonly headers: [string, string][], readonly body: ReadableStream<Uint8Array>, readonly signal: AbortSignal) {}
}

export class ToolApi {
  private readonly storage: ToolStorage;
  private called: ToolHosts = new Map();
  private problems: ToolIssues = new Map();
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
  readonly issues = () => this.problems;

  private issue(entry: Entry, problem: ToolIssue | null) {
    if (entry.trial || !problem || !isFrameTool(entry.tool)) return;
    const held = this.problems.get(entry.module) ?? [];
    if (held.length >= TOOL_ISSUES || held.some(({ resource, host, reason, method }) => resource === problem.resource && host === problem.host && reason === problem.reason && method === problem.method)) return;
    this.problems = new Map([...this.problems, [entry.module, [...held, problem]]]);
    this.notify();
    this.trace(entry, [], problem);
  }

  private trace(entry: Entry, missing: string[], issue?: ToolIssue) {
    const from = { kind: 'module', id: entry.module } as const;
    const log = { stage: 'call', pack: from, script: entry.tool.manifest.displayName, at: Date.now(), duration: 0, logs: [], writes: [], errors: [], missing, stopped: false, changed: false, handled: false, truncated: false, ...(issue && { issue }) };
    this.services.journal.report(entry.chat ?? '', { errors: [], missing: missing.filter((name) => !RISU_DECLINED.has(name) && risuHas(name)), trace: { entries: [log], omitted: 0 } }, from);
  }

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
  private async granted(frame: Frame, event: unknown, cancel: AbortSignal, use: 'chats' | 'requests' | 'modules' | 'plugins' | 'inlay'): Promise<boolean> {
    const { entry } = frame;
    if (!entry.tool.manifest.uses.includes(use)) return false;
    const answered = live(this.session.store.get('module', entry.module))?.value[GRANTS[use]];
    if (answered !== undefined || (event === undefined && this.chatOf(frame) === null)) return answered === true;
    const context = this.context(frame, event);
    return context.host.granted(use, entry.module, AbortSignal.any([context.signal, cancel]));
  }

  // A ChatRead may outlive its screen. The header and every subsequent read need their own lease.
  private async readPast(frame: Frame, chat: string, method: string, args: unknown[], cancel: AbortSignal, part: Part) {
    const { store } = this.session;
    if (!live(store.get('chat', chat))) throw new Error('gone');
    const signal = AbortSignal.any([frame.closing.signal, cancel]);
    const result = await store.withChat<unknown>(chat, async () => {
      if (live(store.get('module', frame.entry.module))?.value[GRANTS.chats] !== true) return { ok: false, error: 'not-allowed' };
      if (!live(store.get('chat', chat))) return { ok: false, error: 'gone' };
      const past = { ...this.services.pages.readContext(chat, signal), chat, signal };
      const data = method === 'frame.chat' ? header(store, chat, past.scope) : await this.answer(frame, method, args, undefined, cancel, part, past);
      return { ok: true, data };
    }, signal);
    if (!result.ok) throw new Error(result.error);
    return result.data;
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
        return context ? header(this.session.store, chat, context.scope) : null;
      }
      case 'frame.inlayPermission':
        return own && !entry.trial && this.granted(frame, event, cancel, 'inlay');
      case 'frame.inlay': {
        const label = args[2];
        if (!own || entry.trial || typeof first !== 'string' || !(second instanceof Uint8Array) || !(label === null || (typeof label === 'string' && label.length <= LIMITS.keyChars.value))) break;
        const context = this.context(frame, event);
        if (context.chat !== first || !(await this.granted(frame, event, cancel, 'inlay'))) return null;
        this.storage.take(entry.module);
        const allowed = () => this.runtime.allowed(first, entry.module) && (event !== undefined || this.chatOf(frame) === first)
          && this.session.store.get('module', entry.module)?.value.savesInlays === true;
        if (second.byteLength > LIMITS.binaryValueBytes.value) throw new Error('too-large');
        const saved = await saveInlay(this.session, first, new Uint8Array(second), label, AbortSignal.any([cancel, context.signal]), allowed);
        if (!saved.ok) {
          if (saved.error === 'stopped') return null;
          throw new Error(saved.error);
        }
        return saved.data;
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
        if (!own || !isLayerBoxes(first) || !isLayerBoxes(args[1])) break;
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
        if (first.length > LIMITS.actions.value || first.some(({ label }) => [...label].length > LIMITS.labelChars.value)) throw new Error(`At most ${LIMITS.actions.value} message actions, each named in ${LIMITS.labelChars.value} characters`);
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
      case 'frame.blocked': {
        if (!own || typeof first !== 'string' || typeof second !== 'string' || second.length > 300) break;
        const declared = entry.tool.manifest.uses.includes('network');
        const network = !declared ? 'undeclared' : !this.networkOn(entry) ? 'network' : frame.network ? 'unsupported' : 'reload';
        return this.issue(entry, blockedResource(first, second, network));
      }
      case 'frame.missing': {
        if (!own || typeof first !== 'string') break;
        // A declined name is told when read, which a plugin's typeof guard does too: 점검 lists it, no toast, since a
        // guard is not a failure and a call to it fails as an error anyway. A name Risu lacks too fails there as it does
        // here, so it is listed and is no notice of a gap.
        this.trace(entry, [first]);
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
        return { css: drawn.find((row) => row !== null)?.css ?? '', rows: drawn.map((row) => row && { html: row.html, text: row.text, translation: row.translation }) };
      }
      case 'storage.get': if (typeof first === 'string') return this.storage.read(holder(entry), first); break;
      case 'storage.keys': return toolKeys(this.session.store, entry.module);
      case 'storage.set':
        if (typeof first !== 'string') break;
        if (isBinary(second)) {
          if (own && !entry.trial) return this.storage.write(entry.module, first, second).catch((error: unknown) => {
            this.issue(entry, { resource: 'storage', host: '', reason: ['files-full', 'storage-full', 'too-large'].includes(errorMessage(error)) ? 'storage' : 'failed' });
            throw error;
          });
        } else if (isJson(second)) return this.storage.write(entry.module, first, second);
        break;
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
          || (paragraph !== null && !(Number.isInteger(paragraph) && (paragraph as number) >= 0)) || typeof slot !== 'string' || slot.length > LIMITS.keyChars.value) break;
        if (!this.runtime.allowed(first, entry.module)) throw new ToolStopped();
        this.storage.take(entry.module);
        const tool = { module: entry.module, name: live(this.session.store.get('module', entry.module))!.value.name };
        const saved = await attachIllustration(this.session, this.services.turn(first), first, tool, { message: at.id, version: at.version }, new Uint8Array(bytes), { caption, paragraph: paragraph as number | null, slot });
        if (!saved.ok) throw new Error(saved.error);
        this.services.drawings.landed(entry.module, { message: at.id, version: at.version }, slot);
        return;
      }
      case 'chat.send': {
        if (typeof first !== 'string' || typeof second !== 'string') break;
        if (!this.runtime.allowed(first, entry.module)) throw new ToolStopped();
        if (!entry.tool.manifest.uses.includes('model')) return { ok: false, reason: 'not-declared' } satisfies Hazelle.SendAnswer;
        return this.services.pages.send(first, second, { kind: 'module', id: entry.module }, AbortSignal.any([frame.closing.signal, cancel]));
      }
      case 'chat.card.edit': {
        const cast = args[2];
        if (typeof first !== 'string' || !isCardEdit(second) || (cast !== null && typeof cast !== 'string')) break;
        if (!this.runtime.allowed(first, entry.module)) throw new ToolStopped();
        return this.services.pages.editCard(first, second, cast, { kind: 'module', id: entry.module }, AbortSignal.any([frame.closing.signal, cancel]));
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
        if (typeof first !== 'string') break;
        const value = settingValue(entry.tool.manifest, first, second);
        if (value === undefined) break;
        this.storage.take(entry.module);
        const saved = await setToolSettings(this.session, entry.module, { [first]: value });
        if (!saved.ok) throw new Error(saved.error);
        return;
      }
      case 'account': return account(this.session.store);
      case 'chats':
        if (typeof first !== 'string' && first !== null) break;
        return await this.granted(frame, event, cancel, 'chats') ? this.services.pages.chatsOf(first) : null;
      case 'read': {
        const asked = args[2];
        if (typeof first !== 'string' || typeof second !== 'string' || !READS.has(second) || !Array.isArray(asked)) break;
        if (!(await this.granted(frame, event, cancel, 'chats'))) throw new Error('not-allowed');
        return this.readPast(frame, first, second, asked, cancel, part);
      }
      case 'modules':
        return await this.granted(frame, event, cancel, 'modules') ? madeModules(this.session.store, entry.module) : null;
      case 'libraryModules':
        return await this.granted(frame, event, cancel, 'modules') ? libraryModules(this.session.store, entry.module) : null;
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
          const messages = messagesOf(this.session.store, context.chat, context.scope, (await this.state(frame, context)).texts, holder(entry));
          if (past) return { from: 0, items: messages };
          const tail = changedTail(frame.messages, messages, sameMessage);
          frame.messages = messages;
          return tail;
        }
        if (method === 'chat.card') {
          const character = live(this.session.store.get('chat', context.chat))?.value.character ?? null;
          return character === null || !context.scope.card ? null : cardOf(this.session.store, entry.module, character, context.scope.toggles);
        }
        if (method === 'chat.cast') return Promise.all(context.scope.cast.map(({ id }) => cardOf(this.session.store, entry.module, id, context.scope.toggles)));
        if (method === 'chat.portraits') return portraitsOf(this.session.store, live(this.session.store.get('chat', context.chat))!.value, context.scope.cast);
        if (method === 'chat.asset' && typeof first === 'string') {
          const asset = chatAsset(this.session.store, live(this.session.store.get('chat', context.chat))!.value, context.scope.cast, first);
          if (!asset) return null;
          const read = await this.session.files.read(asset.value.file, { signal: context.signal });
          if (!read.ok) throw new Error(read.error);
          return { type: asset.value.type, bytes: read.data };
        }
        if (method === 'chat.memory') return memoryOf(chatMemory(this.session.store, context.chat));
        if (method === 'chat.requests') return await this.granted(frame, event, cancel, 'requests') ? requestsOf(this.session.store, context.chat, this.session.log.of(context.chat)) : null;
        if (method === 'chat.versions' && (first === null || typeof first === 'string')) return versionsOf(this.session.store, context.chat, context.scope.card, first);
        if (method === 'chat.details') {
          const at = screenAt(first);
          if (at) return detailsOf(this.session.store, context.chat, holder(entry), at);
        }
        if (method === 'chat.file' && typeof first === 'string') {
          const held = fileOf(this.session.store, context.chat, holder(entry), first);
          if (!held) return null;
          const read = await this.session.files.read(held.file, { signal: context.signal });
          if (!read.ok) throw new Error(read.error);
          return { type: held.type, bytes: read.data };
        }
        if (method === 'chat.lorebook') return lorebookOf(this.session.store, context.chat, live(this.session.store.get('chat', context.chat))?.value.character ?? null, context.scope);
        if (method === 'chat.loreFolders') return loreFoldersIn(this.session.store, context.chat, live(this.session.store.get('chat', context.chat))!.value, context.scope);
        if (method === 'chat.loreFired') return loreFiredOf(await context.host.loreFired(), loreEntryOf(context.chat, live(this.session.store.get('chat', context.chat))?.value.character ?? null, context.scope));
        if (method === 'chat.cbs' && typeof first === 'string') return (await this.read(frame, context, (lane) => this.session.store.evaluation.toolText(lane, context.scope, first, context.signal))).read;
        if (method === 'chat.inlay' && typeof first === 'string') {
          // A picture created during this event is newer than the turn's frozen evaluation scope.
          const inlay = this.session.store.children('inlay', context.chat).find(({ value }) => value.name === first && value.type !== SIGNATURE)?.value;
          if (!inlay) return null;
          const read = await this.session.files.read(inlay.file, { signal: context.signal });
          if (!read.ok) throw new Error(read.error);
          return { type: inlay.type, bytes: read.data, ...(inlay.label && { label: inlay.label }) };
        }
        if (method === 'chat.setup') {
          const { store } = this.session;
          const chat = live(store.get('chat', context.chat))!.value;
          return {
            illustrate: illustrateOf(store, chat, holder(entry)),
            models: modelLimits(store, chat, entry.tool.manifest, { kind: 'module', id: holder(entry) }),
            roles: rolesOf(store, chat, entry.tool.manifest, { kind: 'module', id: holder(entry) }),
            ...(await packsSetup(store, entry.module, chat, context.scope.toggles)),
            memory: memorySettingsOf(store, chat),
            ...setupOf(store, chat, context.scope),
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
          const pictures = second.flatMap(({ pictures = [] }) => pictures).length;
          if (pictures > LIMITS.modelPictures.value) throw new Error(`${pictures} pictures in one call: it takes at most ${LIMITS.modelPictures.value}`);
          if (!entry.tool.manifest.uses.includes('model')) return { ok: false, reason: 'not-declared' };
          return modelAnswer(await context.host.model(first, second.map(({ role, content, cache, pictures }) => ({ role, content, ...(cache && { cache }), ...(pictures?.length && { pictures }) })), owner, AbortSignal.any([context.signal, cancel]), args[2] === true ? parted(part) : undefined, args[3] === true, settings));
        }
        if (method === 'translate' && typeof first === 'string' && (second === null || typeof second === 'string') && (args[3] === undefined || args[3] === null || typeof args[3] === 'string')) {
          const role = args[3] ?? null;
          if (role !== null) textRole(entry.tool.manifest, role);
          if (!entry.tool.manifest.uses.includes('model')) return { ok: false, reason: 'not-declared' };
          return modelAnswer(await context.host.translate(first, second, owner, AbortSignal.any([context.signal, cancel]), args[2] === true ? parted(part) : undefined, role));
        }
        if (method === 'fetch' && typeof first === 'string' && URL.canParse(first) && isRequest(second, own)) {
          const answer: Hazelle.FetchAnswer | FetchStream = entry.tool.manifest.uses.includes('network')
            ? await this.fetch(entry, context, relayed(first, second), cancel, own && second.follow === true, own && args[2] === true)
            : { ok: false, reason: 'not-declared' };
          if (own && !answer.ok) this.issue(entry, requestIssue(new URL(first), answer, second.method));
          return answer;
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
        if (method === 'progress' && typeof first === 'string') return context.host.progress(first.trim().slice(0, LIMITS.progressChars.value));
        if (method === 'chat.sketch' && isRecord(first) && typeof first.id === 'string' && typeof first.version === 'string' && (second === null || Number.isInteger(second) && (second as number) >= 0)
          && typeof args[2] === 'string' && args[2].length <= LIMITS.keyChars.value && isShape(args[3])) {
          const refused = context.host.sketch({ id: first.id, version: first.version }, { paragraph: second as number | null, slot: args[2], shape: args[3] });
          if (refused) throw new Error(refused);
          return;
        }
      }
    }
    throw new Error('Invalid tool call');
  }

  private async fetch(entry: Entry, context: Context, request: ToolRequest, cancel: AbortSignal, follow: boolean, stream: boolean): Promise<Hazelle.FetchAnswer | FetchStream> {
    const signal = AbortSignal.any([context.signal, cancel]);
    let target = new URL(request.url);
    if (target.username || target.password) return { ok: false, reason: 'refused', code: 'bad-envelope' };
    const download = follow && request.method === 'GET' && !checkTarget(target) && !loopback(target.hostname) && Object.keys(request.headers).every((name) => name.toLowerCase() === 'accept');
    const visited = new Set<string>();
    target.hash = '';
    for (;;) {
      if (signal.aborted) return { ok: false, reason: 'stopped' };
      visited.add(target.href);
      // Every hop crosses the same consent, cancellation, rate and traffic gates as the initial request.
      const result = await context.host.fetch(request, entry.module, signal, isFrameTool(entry.tool) ? entry.file?.id : undefined);
      // A local policy refusal belongs in inspection, never in the list of addresses actually contacted.
      if (result.ok || result.reason === 'offline' || (result.reason === 'refused' && !['not-public', 'not-https', 'local-not-allowed', 'local-upgrade', 'local-method', 'bad-envelope'].includes(result.code ?? ''))) this.tally(entry.module, target.hostname);
      if (result.ok) {
        const { response } = result;
        const headers = [...response.headers].filter(([name]) => name !== RELAY_HEADER);
        if (stream && response.body) return new FetchStream(response.status, headers, arriving(response.body), signal);
        try {
          return { ok: true, status: response.status, headers, body: await response.arrayBuffer() };
        } catch {
          return { ok: false, reason: signal.aborted ? 'stopped' : 'offline' };
        }
      }
      // A signed Location stays in the host. An automatic hop carries no headers and can never reach a local service.
      const { reason, code, location } = result;
      if (!download || code !== 'upstream-redirect' || !location || visited.size > MOST_REDIRECTS || !URL.canParse(location, target)) return { ok: false, reason, ...(code && { code }) };
      target = new URL(location, target);
      target.hash = '';
      if (target.username || target.password || checkTarget(target) || loopback(target.hostname) || visited.has(target.href)) return { ok: false, reason, code };
      request = { url: target.href, method: 'GET', headers: {}, body: null, publicOnly: true };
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
    // The sandbox throws on a write in these; what a frame posts of one is dropped all the same.
    if (context.event && QUIET.has(context.event)) return { ...noOutcome(), value: value.value, handled: true };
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
    const badges = [...new Map(value.badges.map(({ index, text }) => [index, text]))].map(([index, text]) => ({ index, text: text && [...text].slice(0, LIMITS.badgeChars.value).join('') }));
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
