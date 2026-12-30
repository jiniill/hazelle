import type { Tokens } from '../models/token-calibration';
import type { ScriptTurns } from '../scripts/turns';
import type { ChatMessage } from '../../connectors/types';
import type { RanAway } from '../../engine/pipeline';
import { toolPrompt } from '../../engine/translate';
import type { ChatScope } from '../../engine/render';
import type { TranslationRequest } from '../../engine/translate';
import { restore, type ProtectInvalid } from '../../engine/protect';
import type { Chat, Receipt, Translation, Version } from '../../model/chat';
import type { Stored } from '../../model/kinds';
import { without } from '../../model/fields';
import type { TranslatePrompt } from '../../model/prompt';
import type { Stream } from '../../model/stream';
import type { ApiFailure, ApiResult } from '../api';
import type { ModelRef } from '../../connectors/assignment';
import { sharedModel, taskModel, type Route, type RouteFailure } from '../models/assignment';
import { setOpeningTranslation, translateSwitches, translatorNotes } from '../library/characters';
import { chatTranslate, chatTranslatePrompt, SHARED_CHAT } from './features';
import { madeOf, scopeOf } from '../chat/chat-context';
import { appendTranslation, savedElsewhere, type Written } from '../chat/chat-log';
import { routeFields } from '../models/connections';
import type { Costs } from '../models/cost';
import type { Credentials } from '../models/credential';
import type { BotLane } from '../models/relay';
import type { RequestLog } from '../models/request-log';
import { gather, generate, receiptOf, resume, unsettled, type Reply } from '../models/generate';
import { KeyedSnapshot, Snapshot } from '../store/snapshot';
import { callOf, endCall, newCall, type CallTarget } from '../models/streams';
import { writerOf } from '../models/profiles';
import type { ObjectStore } from '../store/store';
import { accountSettings, changeSettings } from '../account-settings';
import { keepRow } from '../models/usage';
import { evaluatingTask, type Lane } from '../evaluation/evaluation';
import type { Cues } from '../chat/cues';

// of: what the translation is made of and will say it is (chat-context madeOf). take: the display scripts that draw the
// status window (상태창 지정), whose boxes a displayed source leaves out.
// language: what the text is translated into. lane: auto-translation for 응답 번역, which a chat judged stuck refuses;
// null for a text of no chat (translateText).
export type TranslateInput = { chat: Chat; scope: ChatScope; of: Translation['of']; take: ReadonlySet<number>; translations: (string | null)[]; request: TranslationRequest; language: string; lane: Lane<'translation' | 'auto-translation'> | null };

// failed: the call's receipt says why, and a cut one that wrote nothing is failed too. protected-lost: the answer left
// out count of the source's protected spans, so it is not saved as if whole.
export type TranslateFailure =
  | RouteFailure
  | { kind: 'prompt-missing'; own: boolean }
  | { kind: 'profile-missing'; own: boolean }
  | { kind: 'tokenizer' }
  | { kind: 'failed'; receipt: Receipt }
  | { kind: 'stopped' }
  | { kind: 'unsaved'; failure: ApiFailure }
  | { kind: 'protected-lost'; count: number }
  | ProtectInvalid
  | RanAway;

// bot: the count it is held to (runtime/models/relay), a plugin's own translation (translateForBot).
export type TranslationTarget = Omit<CallTarget, 'for'> & { for: Extract<Stream['for'], { kind: 'translation' | 'input' }>; bot?: BotLane };

type Deps = { store: ObjectStore; credentials: Credentials; log: RequestLog; tokens: Tokens; scriptTurns?: Pick<ScriptTurns, 'translations'> };

// A text of no message, such as a card's as written, with the chat's translator. No display shows it as a message's
// translation, so it says nothing of one.
export const translateText = (session: Deps, chat: Chat, text: string, language: string, signal: AbortSignal, onText: (text: string) => void) =>
  translateLoose(session, chat, text, language, undefined, (input, target) => translate(session, input, target, signal, onText));

export function translateOnTool(session: Deps, text: string, language: string, signal: AbortSignal, onText: (text: string) => void) {
  const tool = toolTranslatorOf(session.store);
  if (!tool.ok) return Promise.resolve(tool);
  // No display ever shows 번역기's text, so its translation says nothing of one.
  return translateLoose(session, SHARED_CHAT, text, language, undefined, (input, target) => translateWith(session, tool.with, input, target, signal, onText));
}

// A plugin's text (Chat.translate), translated as the chat translates a text of no message, whether or not its 번역 is
// on, and counted as bot says. Its receipt is the caller's to keep.
// own: the model the plugin asked for in place of the 번역 모델 (Chat.translate role).
export function translateForBot(session: Deps, bot: BotLane, chat: Chat, text: string, language: string, signal: AbortSignal, onText: (text: string) => void, own?: Route | RouteFailure) {
  const { input, target } = looseAsk(session, chat, text, language, madeOf(translateSwitches(session.store, chat.character)));
  return translate(session, input, { ...target, bot }, signal, onText, own).finally(() => endCall(session.store, target.id));
}

// Non-story text must not receive a card/persona as its own translation context.
function looseAsk(session: Deps, chat: Chat, text: string, language: string, of: Translation['of']) {
  const input: TranslateInput = { chat, scope: { ...scopeOf(session, null, chat, []), persona: null, card: null }, of, take: new Set(), translations: [], request: { kind: 'input', text }, language, lane: null };
  const target: TranslationTarget = { id: crypto.randomUUID(), chat: null, result: crypto.randomUUID(), for: { kind: 'input', typed: text, language } };
  return { input, target };
}

// No marker is kept: end the call even after abort, which only stops reading.
function translateLoose(session: Deps, chat: Chat, text: string, language: string, of: Translation['of'], run: (input: TranslateInput, target: TranslationTarget) => ReturnType<typeof translate>) {
  const { input, target } = looseAsk(session, chat, text, language, of);
  return run(input, target).then(async (made) => {
    if (!made.ok) return made;
    const translation = loose(made.translation);
    await keepRow(session.store, 'input', translation.receipt, translation.at, { chat: null, character: chat.character });
    return { ...made, translation };
  }).finally(() => endCall(session.store, target.id));
}

// A translation kept outside any chat: no Costs settles its receipt.
const loose = (translation: Translation) => ({ ...translation, receipt: unsettled(translation.receipt!) });

// What a translation goes out with: a chat's (translatorOf, translatorNotes) or 번역기's (toolTranslatorOf).
export type TranslateWith = { prompt: TranslatePrompt; route: Route; notes: string };

export function translate(deps: Deps, input: TranslateInput, target: TranslationTarget, signal: AbortSignal, onText: (text: string) => void, own?: Route | RouteFailure): Promise<Translated> {
  const translator = translatorOf(deps.store, input.chat, own);
  if (!translator.ok) return Promise.resolve(translator);
  return translateWith(deps, { ...translator, notes: translatorNotes(deps.store, input.chat.character) }, input, target, signal, onText);
}

// A translation cut at its length keeps what it wrote, and its receipt says it was cut, unless the cut took a protected
// span (protected-lost).
async function translateWith(
  { store, credentials, log, tokens, scriptTurns }: Deps,
  { prompt, route, notes }: TranslateWith,
  { scope, of, take, translations, request, language, lane }: TranslateInput,
  target: TranslationTarget,
  signal: AbortSignal,
  onText: (text: string) => void,
): Promise<Translated> {
  const writer = writerOf(store, route);
  if ('kind' in writer) return { ok: false, failure: writer };
  const assembled = await evaluatingTask(store.evaluation.translation(lane, { scope, of, take, prompt, translations, notes, request, language, seed: crypto.randomUUID() }, signal));
  if ('kind' in assembled) return { ok: false, failure: assembled };
  const { spans } = assembled;
  const send = async (messages: ChatMessage[]) => {
    const text = gather((live) => onText(restore(live, spans).text));
    const answer = await generate({
      credentials,
      log,
      ...routeFields(store, route, writer.settings),
      messages,
      call: { ...(await newCall({ store, tokens }, route, { ...target, for: { ...target.for, ...(of && { of }), ...(spans.length > 0 && { spans }) } })), ...(target.bot && { bot: target.bot }) },
      signal,
      onText: text,
    });
    return { answer, text: text.value() };
  };
  const made = target.chat && scriptTurns ? await scriptTurns.translations.run(target.chat, scope, assembled, signal, send) : await send(assembled.messages);
  if (!made) return { ok: false, failure: { kind: 'stopped' } };
  return translated(callOf(route), made.answer, made.text, spans, language, of);
}

// A translation the server was already making when this page came (tech-spec §6, Detached replies). Only a saved
// chat's translations are picked up, so no language is needed: a greeting's translation is never one of them.
export async function resumeTranslation(deps: Pick<Deps, 'store' | 'credentials' | 'log'>, stream: Stored<'stream'>, signal: AbortSignal, onText: (text: string) => void): Promise<Translated> {
  const purpose = stream.value.for;
  const spans = 'spans' in purpose ? (purpose.spans ?? []) : [];
  const text = gather((live) => onText(restore(live, spans).text));
  const answer = await resume(deps, stream, signal, text);
  return translated(stream.value.call, answer, text.value(), spans, null, askedOf(purpose));
}

// What a call's marker says it translates; nothing on one begun before markers said.
const askedOf = (purpose: Stream['for']) => ('of' in purpose ? purpose.of : undefined);

type Translated = { ok: true; translation: Translation; language: string | null } | { ok: false; failure: TranslateFailure };

// of: what the call was sent, which its marker keeps for a page that picks it up (Translation of).
function translated(call: Stream['call'], answer: Reply, text: string, spans: readonly string[], language: string | null, of: Translation['of']): Translated {
  if (answer.cut === 'stopped') return { ok: false, failure: { kind: 'stopped' } };
  const receipt = receiptOf(call, answer);
  if (answer.state === 'failed' || !text.trim()) return { ok: false, failure: { kind: 'failed', receipt } };
  const restored = restore(text, spans);
  // A translation cut at its length lost its tail, the tokens in it too: it is saved as 번역 잘림, as any cut one.
  if (restored.missing && answer.cut === null) return { ok: false, failure: { kind: 'protected-lost', count: restored.missing } };
  return { ok: true, translation: { text: restored.text.trim(), receipt, at: Date.now(), ...(of && { of }) }, language };
}

// The chat's 번역 모델: its own pick, else its 보조 모델.
export const translateModel = (store: Pick<ObjectStore, 'get'>, chat: Chat) => taskModel(store, chat, chatTranslate(store, chat).model);

// own: a model in place of the 번역 모델.
export function translatorOf(store: ObjectStore, chat: Chat, own: Route | RouteFailure = translateModel(store, chat)): { ok: true; prompt: TranslatePrompt; route: Route } | { ok: false; failure: RouteFailure | { kind: 'prompt-missing'; own: boolean } } {
  const prompt = chatTranslatePrompt(store, chat);
  if (prompt.kind === 'missing') return { ok: false, failure: { kind: 'prompt-missing', own: prompt.own } };
  return 'kind' in own ? { ok: false, failure: own } : { ok: true, prompt: prompt.prompt.value, route: own };
}

// 번역기 (user, 2026-10-20): a tool apart from every chat, for any text, so it takes neither the chat translation's
// prompt nor its 전역 번역가의 노트: a plain prompt of its own, its own model (else 설정 › 모델 관리's 보조 모델) and its own note.
export function toolTranslatorOf(store: ObjectStore): { ok: true; with: TranslateWith } | { ok: false; failure: RouteFailure } {
  const settings = accountSettings(store);
  const route = sharedModel(store, 'aux', settings.toolModel ?? null);
  if ('kind' in route) return { ok: false, failure: route };
  return { ok: true, with: { prompt: TOOL_PROMPT, route, notes: settings.toolNote ?? '' } };
}

const TOOL_PROMPT = toolPrompt();

export const setToolLanguage = (store: ObjectStore, name: string) =>
  changeSettings(store, (current) => ({ ...current, toolLanguage: name }));

export const setToolModel = (store: ObjectStore, ref: ModelRef | null) =>
  changeSettings(store, (current) => (ref ? { ...current, toolModel: ref } : without(current, 'toolModel')));

export const setToolNote = (store: ObjectStore, text: string) =>
  changeSettings(store, (current) => (text.trim() ? { ...current, toolNote: text } : without(current, 'toolNote')));

// A prompt made before the 번역가의 노트 slot existed, the stored 기본 번역 among them, sends no note until the user adds
// the block.
export const sendsNotes = (prompt: TranslatePrompt) => prompt.blocks.some((block) => block.kind === 'slot' && block.slot === 'note');

export type TranslatorFailure = Exclude<TranslateFailure, { kind: 'stopped' }>;

// awaited: replies saved here whose 응답 번역 has not started yet (expect). live: a version's translation being written,
// as far as it has come and of what its call says. failed: why the last try at a version did not translate it, kept
// for the session.
export type Translating = { awaited: ReadonlySet<string>; live: ReadonlyMap<string, Pick<Translation, 'text' | 'of'>>; failed: ReadonlyMap<string, TranslatorFailure> };

// Unlike replies, several run at once, one per version, and each goes on when its chat is left.
export class Translator {
  private closed = false;
  private readonly state = new Snapshot<Translating>({ awaited: new Set(), live: new Map(), failed: new Map() });
  private readonly runs = new Map<string, { abort: AbortController; done: Promise<void> }>();
  readonly replyTranslations = new KeyedSnapshot<string>();

  constructor(
    private readonly store: ObjectStore,
    private readonly credentials: Credentials,
    private readonly log: RequestLog,
    private readonly costs: Costs,
    private readonly tokens: Tokens,
    // The calls this page reads (runtime/models/streams).
    private readonly reading: Set<string>,
    private readonly cues: Cues,
    private readonly scriptTurns: Pick<ScriptTurns, 'translations'>,
  ) {}

  readonly subscribe = this.state.subscribe;

  readonly snapshot = this.state.snapshot;

  // A reply saved with 응답 번역 on is awaited from its save, before its turn ends, until its translation starts or
  // translateReceived passes it over and the returned settle is called.
  expect(chat: string, reply: Written): () => void {
    const stored = this.store.get('chat', chat)?.value;
    if (this.closed || reply.receipt.state === 'failed' || !reply.text.trim() || !stored || !chatTranslate(this.store, stored).replies) {
      if (this.replyTranslations.snapshot().has(chat)) this.replyTranslations.put(chat, null);
      return () => {};
    }
    this.replyTranslations.put(chat, reply.id);
    this.change(reply.id, { awaited: true });
    return () => {
      if (this.state.snapshot().awaited.has(reply.id)) this.change(reply.id, { awaited: false });
      if (this.replyTranslations.snapshot().get(chat) === reply.id) this.replyTranslations.put(chat, null);
    };
  }

  private change(version: string, change: { awaited?: boolean; live?: Pick<Translation, 'text' | 'of'> | null; failed?: TranslatorFailure | null }) {
    const now = this.state.snapshot();
    const next = { awaited: new Set(now.awaited), live: new Map(now.live), failed: new Map(now.failed) };
    if (change.awaited) next.awaited.add(version);
    else if (change.awaited === false) next.awaited.delete(version);
    if (change.live === null) next.live.delete(version);
    else if (change.live !== undefined) next.live.set(version, change.live);
    if (change.failed === null) next.failed.delete(version);
    else if (change.failed) next.failed.set(version, change.failed);
    this.state.set(next);
  }

  // Unsaved chats keep greeting translations on the character. closed prevents follow-up calls after lock.
  // An automatic translation must also wait for a manual one already running on this version before announcing it.
  translate(chat: string, { id: version, text: original }: Version, input: TranslateInput): Promise<void> {
    if (this.closed) return Promise.resolve();
    const running = this.runs.get(version);
    if (running) return input.lane?.asker === 'auto-translation' ? running.done : Promise.resolve();
    const target: TranslationTarget = { id: crypto.randomUUID(), chat: this.store.get('chat', chat) ? chat : null, result: crypto.randomUUID(), for: { kind: 'translation', version } };
    return this.run(chat, version, target, input.of, (signal, onText) => translate({ store: this.store, credentials: this.credentials, log: this.log, tokens: this.tokens, scriptTurns: this.scriptTurns }, input, target, signal, onText), (made) => {
      if (this.store.get('chat', chat)) return appendTranslation(this.store, chat, version, made.translation, target.result);
      const translation = loose(made.translation);
      return setOpeningTranslation(this.store, input.chat.character!, original, made.language!, translation).then(async (saved) => {
        if (saved.ok) await keepRow(this.store, 'translation', translation.receipt, translation.at, { chat: null, character: input.chat.character });
        return saved;
      });
    });
  }

  resume(stream: Stored<'stream'>, version: string) {
    const chat = stream.parent!;
    if (this.closed || this.runs.has(version)) return;
    void this.run(chat, version, { id: stream.id, result: stream.value.result }, askedOf(stream.value.for), (signal, onText) => resumeTranslation({ store: this.store, credentials: this.credentials, log: this.log }, stream, signal, onText), (made) =>
      appendTranslation(this.store, chat, version, made.translation, stream.value.result),
    );
  }

  // A failed call ends with its marker, since nothing would make it go otherwise; one stopped by close() keeps it
  // for the next load.
  private run(chat: string, version: string, { id, result }: { id: string; result: string }, of: Translation['of'], make: (signal: AbortSignal, onText: (text: string) => void) => Promise<Translated>, save: (made: Extract<Translated, { ok: true }>) => Promise<ApiResult<unknown>>): Promise<void> {
    const lease = this.store.retainChat(chat);
    const abort = new AbortController();
    this.reading.add(id);
    const live = (text: string) => ({ text, ...(of && { of }) });
    const done = lease.ready.then(async (failure) => {
      if (failure) {
        this.change(version, { live: null, failed: { kind: 'unsaved', failure } });
        return null;
      }
      return make(abort.signal, (text) => this.change(version, { live: live(text) }));
    })
      .then(
        async (made) => {
          if (!made) return;
          if (!made.ok) {
            if (made.failure.kind !== 'stopped') endCall(this.store, id);
            return this.change(version, { live: null, failed: made.failure.kind === 'stopped' ? null : made.failure });
          }
          const saved = await save(made);
          if (!saved.ok && !savedElsewhere(this.store, chat, result, saved)) return this.change(version, { live: null, failed: { kind: 'unsaved', failure: saved } });
          // The live text goes once the store holds the translation, so the original never shows in between.
          this.change(version, { live: null, failed: null });
          endCall(this.store, id);
          if (saved.ok) this.cues.emit('translated', chat);
          // The device that saved it counts its cost.
          if (saved.ok && this.store.get('chat', chat)) this.costs.settle(chat, made.translation.receipt!);
        },
        (error: unknown) => {
          this.change(version, { live: null });
          throw error;
        },
      )
      .finally(() => {
        this.runs.delete(version);
        this.reading.delete(id);
        lease.release();
      });
    this.runs.set(version, { abort, done });
    this.change(version, { awaited: false, live: live(''), failed: null });
    return done;
  }

  close() {
    this.closed = true;
    for (const { abort } of this.runs.values()) abort.abort();
  }
}
