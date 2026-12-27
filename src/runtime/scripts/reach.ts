import { LIMITS } from '../../tool-api/limits';
import type { ModelRef } from '../../connectors/assignment';
import type { ChatMessage, Cost, Costs as DrawCosts, DecideQuestion, EmbedPurpose, InputPicture } from '../../connectors/types';
import { toBase64 } from '../../base64';
import { imageSize } from '../../engine/import/card';
import { sentPicture } from '../files/picture';
import { seesPicturesNow } from '../models/connections';
import type { Catalogs } from '../models/catalog';
import { checkTarget, loopback } from '../../contracts/target';
import type { LocalServices } from '../tools/local';
import { deviceMethod } from '../../tool-api/protocol';
import type { ChatScope } from '../../engine/render';
import type { RanAway } from '../../engine/pipeline';
import type { Counted } from '../evaluation/evaluation-core';
import { plainPicture } from '../../engine/illustrate';
import type { CalledResult, DecideResult, DrawResult, EmbedResult, FetchResult, ModelMessage, ModelRefusal, SpeakAsked, SpeakResult, ToolReach, ToolRequest, VoicesResult } from '../../engine/script-api';
import type { Chat, Receipt, ReceiptError } from '../../model/chat';
import { live, type PackOwner } from '../../model/library';
import { decideModel, embedModel, ownPick, scriptModel, sharedModel, type Route } from '../models/assignment';
import { setBackground } from '../library/pack';
import { illustrationPrompt } from '../library/prompts';
import { chatIllustrate, chatSpeech } from '../tasks/features';
import { drawPicture, illustrateOwner, scriptImage, type Sketching } from '../tasks/illustrate';
import { memoryOwner } from '../tasks/memory-read';
import { costlyOf, drawnOf, undrawnOf } from '../tools/hands/illustrate';
import { translateForBot } from '../tasks/translate';
import { speechRoute, voicesOf, type Speaker } from '../tasks/speech';
import { tunedWriter } from '../tools/hands/models';
import { translateSwitches } from '../library/characters';
import { keepCall } from '../chat/chat-log';
import type { Costs } from '../models/cost';
import type { Credentials } from '../models/credential';
import { decide } from '../models/decide';
import { countTexts, embedTexts } from '../models/embed';
import { gather, receiptOf, type ReplyError } from '../models/generate';
import { writerOf, type Writer } from '../models/profiles';
import { accountBehind, relayRaw, type BotLane } from '../models/relay';
import type { ReadModels } from '../store/read-model';
import type { RequestLog } from '../models/request-log';
import type { ScriptInteractions } from './interactions';
import { noteStep } from '../diagnostics/auto-diagnosis';
import type { ObjectStore } from '../store/store';
import { callOf, generateOnce, pageCall, taskCall } from '../models/streams';
import type { Tokens } from '../models/token-calibration';
import { keepRow } from '../models/usage';

// spend: the user's 그래도 생성, under which every picture of the run is drawn. unpaid: one was refused for its cost,
// which the 삽화 run shows in place of the plugin's notice.
export type Paid = { spend: boolean; unpaid(why: DrawCosts): void };

// The count a spender's calls in a chat are held to (runtime/models/relay): a plugin the user let take the chat's 삽화
// or memory does a built-in feature's work there, so it is held apart from the chat's bot and its other plugins.
function laneOf(store: ObjectStore, chat: string, from: PackOwner): BotLane {
  const stored = store.get('chat', chat)?.value;
  if (from.kind !== 'module' || !stored) return { chat, held: false };
  const memory = memoryOwner(store, stored);
  return { chat, held: illustrateOwner(store, stored)?.module === from.id || (memory?.kind === 'tool' && memory.unit.module === from.id) };
}

// A failed call's cause as the app names it, never the provider's body.
const codeOf = (error: ReplyError | ReceiptError | null | undefined) => (!error ? undefined : error.kind === 'refused' || error.kind === 'relay' || error.kind === 'app' ? error.code : error.kind);

export class ScriptReach {
  constructor(
    private readonly session: { localServices: LocalServices; store: ObjectStore; read: ReadModels; credentials: Credentials; log: RequestLog; costs: Costs; tokens: Tokens; catalogs: Catalogs; speaker: Pick<Speaker, 'make'> },
    private readonly interactions: ScriptInteractions,
    private readonly closing: AbortSignal,
  ) {}

  // deadline: the run is under a tool deadline (LIMITS.deadlineMs), which would dismiss a card before anyone read it.
  // progress: who waits on the run and shows what it says it is doing; nobody does off a turn's stages.
  // paid: the run is the chat's 삽화 handed to a plugin (Illustrator), which answers for its pictures' cost.
  // sketching: that run's or telling's message, where the plugin may show the app's 그리는 중.
  // pressed: the run answers the user's own press, as its words then do.
  host(chat: string, scope: ChatScope, signal: AbortSignal | undefined, pressed: boolean, { deadline = false, progress = () => {}, paid, sketching }: { deadline?: boolean; progress?: ToolReach['progress']; paid?: Paid; sketching?: Sketching } = {}): ToolReach {
    const either = (callSignal?: AbortSignal) => (callSignal ? AbortSignal.any([...(signal ? [signal] : []), callSignal]) : signal);
    return {
      ...this.reads(chat, scope, () => this.interactions.tell(chat, 'runaway', { kind: 'runaway' })),
      say: (tone, text, from) => { if (!signal?.aborted) this.interactions.note(chat, { kind: 'said', tone, text, pressed }, from); },
      undoable: (text, from, undo) => !signal?.aborted && this.interactions.offer(chat, text, from, undo),
      ask: (question, from, callSignal) => this.interactions.ask(chat, question, from, either(callSignal)),
      model: (role, messages, from, callSignal, onText, search, settings) => this.model(chat, role, messages, from, deadline, either(callSignal), onText, search, settings),
      embed: (texts, as, from, callSignal) => this.embed(chat, texts, as, from, deadline, either(callSignal)),
      decide: (input, questions, from, callSignal, role = null) => this.decide(chat, input, questions, from, deadline, either(callSignal), role),
      draw: (picture, from, callSignal, role = null) => this.draw(chat, picture, from, deadline, either(callSignal), paid, role),
      background: (html, from, callSignal) => this.background(chat, html, from, deadline, either(callSignal)),
      fetch: (request, module, callSignal, frameFile) => this.fetch(chat, request, module, deadline, either(callSignal), frameFile),
      granted: (use, module, callSignal) => this.interactions.granted(chat, module, use, deadline, either(callSignal)),
      progress: (text) => { if (!signal?.aborted) progress(text); },
      sketch: (at, place) => (sketching?.at.message !== at.id || sketching.at.version !== at.version ? 'not-illustrating' : signal?.aborted ? null : sketching.put(place)),
      speak: (text, from, callSignal, asked) => this.speak(chat, text, from, deadline, either(callSignal), asked),
      voices: (from, callSignal) => this.voices(chat, from, deadline, either(callSignal)),
      translate: (text, language, from, callSignal, onText, role = null) => this.translate(chat, text, language, from, deadline, either(callSignal), onText, role),
    };
  }

  // What a script reads of the app, acting on nothing. ranAway: the lorebook's CBS ran away, and the script reads none.
  reads(chat: string, scope: ChatScope, ranAway: () => void): Pick<ToolReach, 'tokens' | 'lore' | 'loreFired'> {
    const read = async <T>(asked: Promise<Counted<T[] | RanAway>>): Promise<T[]> => {
      const lore = await asked;
      if (Array.isArray(lore)) return lore;
      if (lore.kind === 'tokenizer') throw new Error('tokenizer');
      ranAway();
      return [];
    };
    return {
      tokens: async (text) => (await countTexts(this.session.store)([text]))[0]!,
      lore: (reserve) => {
        const context = scope.model?.maxContext ?? null;
        return read(this.session.store.evaluation.lore({ asker: 'lore', chat }, scope, crypto.randomUUID(), reserve === null || context === null ? Infinity : context - reserve));
      },
      loreFired: () => read(this.session.store.evaluation.fired({ asker: 'lore', chat }, scope, crypto.randomUUID())),
    };
  }

  // Only consented spenders may call the chat's role model. Keep receipts on the last shown message for usage.
  // Keep failure reasons structured for tools; Lua formats them at its binding.
  private async model(chat: string, role: string, messages: Hazelle.AskedMessage[], from: PackOwner, deadline: boolean, signal?: AbortSignal, onText?: (text: string) => void, search?: boolean, settings: Hazelle.ModelSettings = {}): Promise<CalledResult> {
    const { store } = this.session;
    const refused = (reason: Exclude<CalledResult, { success: true }>['reason'], why: string, code?: string): CalledResult => ({ success: false, reason, result: `Error: ${why}`, ...(code && { code }) });
    const admitted = await this.admitted(chat, from, deadline, signal);
    if ('reason' in admitted) return refused(admitted.reason, admitted.why);
    const { runs: route, own } = scriptModel(store, admitted.chat, role, from);
    const writer = 'kind' in route ? route : writerOf(store, route);
    if ('kind' in writer) {
      this.interactions.tell(chat, `no-model:${role}`, { kind: 'no-model', role: role === 'main' ? 'main' : 'aux', ...(own && { own: true }) }, from);
      return refused('no-model', 'no model is set');
    }
    const tuned = tunedWriter(writer, settings);
    if ('refused' in tuned) return refused('unsupported', `the model takes no ${tuned.refused} as asked`, tuned.refused);
    const sent = await this.pictured(writer, messages);
    if (sent === 'no-vision') return refused('no-vision', 'the model reads no pictures');
    if (sent === 'unread') return refused('failed', 'a picture could not be read');
    if (sent === 'too-large') return refused('too-large', `the pictures come to more than ${LIMITS.modelPictureBytes.value} bytes`);
    const text = gather(onText);
    const answer = await generateOnce(this.session, tuned, { messages: sent, ...(search && { webSearch: true as const }), ...(await this.called(writer, signal, laneOf(store, chat, from))), onText: text });
    if (answer.error?.kind === 'app' && answer.error.code === 'too-many-bot-calls') {
      this.interactions.tell(chat, 'flood', { kind: 'flood' }, from);
      return refused('flood', 'too many model calls in a minute');
    }
    // Refused before anything was sent: no call to keep.
    if (answer.error?.kind === 'refused' && answer.error.code === 'web-search-unsupported') return refused('no-search', 'the model searches no web');
    // Kept in the chat, whose Costs settles a pending cost.
    const receipt = receiptOf(callOf(writer.route), answer);
    await keepCall(this.session, chat, 'script', receipt);
    return answer.state === 'failed' ? refused('failed', answer.error?.kind ?? 'failed', codeOf(answer.error)) : { success: true, result: text.value(), receipt, ...(answer.webSearch && { sources: answer.webSearch.sources }) };
  }

  // A text put into a language by the chat's 번역: its prompt, its model and the 번역가의 노트. Kept in the chat as a
  // script's call. role: the model a call under it runs on (model) in place of the 번역 모델.
  private async translate(chat: string, text: string, language: string | null, from: PackOwner, deadline: boolean, signal?: AbortSignal, onText: (text: string) => void = () => {}, role: string | null = null): Promise<CalledResult> {
    const { store } = this.session;
    const refused = (reason: ModelRefusal, why: string, code?: string): CalledResult => ({ success: false, reason, result: `Error: ${why}`, ...(code && { code }) });
    const admitted = await this.admitted(chat, from, deadline, signal);
    if ('reason' in admitted) return refused(admitted.reason, admitted.reason);
    const stored = admitted.chat;
    const own = role === null ? undefined : scriptModel(store, stored, role, from).runs;
    const made = await translateForBot(this.session, laneOf(store, chat, from), stored, text, language ?? translateSwitches(store, stored.character).replyLanguage, signal ? AbortSignal.any([this.closing, signal]) : this.closing, onText, own);
    if (made.ok) {
      const receipt = made.translation.receipt!;
      await keepCall(this.session, chat, 'script', receipt);
      return { success: true, result: made.translation.text, receipt };
    }
    const { failure } = made;
    noteStep(`script-translate:${failure.kind}`);
    if (failure.kind === 'no-model' || failure.kind === 'model-gone' || failure.kind === 'image-only') {
      this.interactions.tell(chat, 'no-model:translate', { kind: 'no-model', role: 'aux', ...(failure.kind !== 'no-model' && { own: true }) }, from);
      return refused('no-model', 'no model is set');
    }
    if (failure.kind !== 'failed') return refused('failed', failure.kind, failure.kind);
    if (failure.receipt.error?.kind === 'app' && failure.receipt.error.code === 'too-many-bot-calls') {
      this.interactions.tell(chat, 'flood', { kind: 'flood' }, from);
      return refused('flood', 'too many model calls in a minute');
    }
    await keepCall(this.session, chat, 'script', failure.receipt);
    return refused('failed', failure.receipt.error?.kind ?? 'failed', codeOf(failure.receipt.error));
  }

  // A studio test's model call, on the model its 테스트 picked (else the 보조 모델) whichever role the plugin asked for.
  // Turning 모델 부르기 on is the user's answer, so no plugin consent is asked; its receipt is kept outside any chat.
  async tried(picked: ModelRef | null, messages: Hazelle.AskedMessage[], signal: AbortSignal, onText?: (text: string) => void, settings: Hazelle.ModelSettings = {}): Promise<{ result: CalledResult; cost: Cost | null }> {
    const refused = (reason: Exclude<CalledResult, { success: true }>['reason'], why: string, code?: string) => ({ result: { success: false, reason, result: `Error: ${why}`, ...(code && { code }) } as CalledResult, cost: null });
    const route = sharedModel(this.session.store, 'aux', picked);
    const writer = 'kind' in route ? route : writerOf(this.session.store, route);
    if ('kind' in writer) return refused('no-model', 'no model is set');
    const tuned = tunedWriter(writer, settings);
    if ('refused' in tuned) return refused('unsupported', `the model takes no ${tuned.refused} as asked`, tuned.refused);
    const sent = await this.pictured(writer, messages);
    if (sent === 'no-vision') return refused('no-vision', 'the model reads no pictures');
    if (sent === 'unread') return refused('failed', 'a picture could not be read');
    if (sent === 'too-large') return refused('too-large', `the pictures come to more than ${LIMITS.modelPictureBytes.value} bytes`);
    const text = gather(onText);
    const { answer, receipt } = await taskCall(this.session, tuned, { messages: sent, ...(await this.called(writer, signal)), onText: text });
    await keepRow(this.session.store, 'script', receipt, Date.now(), { chat: null, character: null });
    return answer.state === 'failed' ? { ...refused('failed', answer.error?.kind ?? 'failed', codeOf(answer.error)), cost: receipt.cost } : { result: { success: true, result: text.value(), receipt }, cost: receipt.cost };
  }

  // A call's messages as a codec takes them, each picture drawn within every codec's reach. no-vision: the model reads
  // none, known before anything is sent. unread: the browser draws one of them not. too-large: they come to more than a
  // call carries (the table's modelPictureBytes).
  private async pictured({ route }: Writer, messages: Hazelle.AskedMessage[]): Promise<ChatMessage[] | 'no-vision' | 'unread' | 'too-large'> {
    if (!messages.some(({ pictures }) => pictures)) return messages as ModelMessage[];
    if (!(await seesPicturesNow(this.session, route))) {
      noteStep('script-model:no-vision');
      return 'no-vision';
    }
    const encoded = async (bytes: Uint8Array): Promise<InputPicture> => {
      const sent = await sentPicture({ bytes: new Uint8Array(bytes), type: imageSize(bytes)!.type });
      return { type: sent.type, data: toBase64(sent.bytes) };
    };
    let sent: ChatMessage[];
    try {
      sent = await Promise.all(messages.map(async ({ pictures, ...message }) => (pictures ? { ...message, pictures: await Promise.all(pictures.map(encoded)) } : message)));
    } catch {
      noteStep('script-model:picture-unread');
      return 'unread';
    }
    if (sent.flatMap(({ pictures = [] }) => pictures).reduce((bytes, { data }) => bytes + data.length, 0) <= LIMITS.modelPictureBytes.value) return sent;
    noteStep('script-model:pictures-too-large');
    return 'too-large';
  }

  private async called({ route }: Writer, signal?: AbortSignal, bot?: BotLane) {
    return { call: await pageCall(this.session, route, 'script', bot?.chat ?? null, bot), signal: signal ? AbortSignal.any([this.closing, signal]) : this.closing };
  }

  // The chat's character's card, under that character's one answer (design §6.8).
  private async background(chat: string, html: string, from: PackOwner, deadline: boolean, signal?: AbortSignal): Promise<boolean> {
    const { store } = this.session;
    const character = live(store.get('chat', chat))?.value.character ?? null;
    if (character === null || signal?.aborted || !(await this.interactions.mayRewrite(chat, character, from, deadline, signal))) return false;
    if (signal?.aborted) return false;
    return (await setBackground(store, { kind: 'character', id: character }, html)).ok;
  }

  // A tool's own call out (design §6.10), under its module's one answer, counted as its model calls are. One to a
  // service on the user's device is not counted: it spends none of their credit (ruled 2026-12-27).
  private async fetch(chat: string, request: ToolRequest, module: string, deadline: boolean, signal?: AbortSignal, frameFile?: string): Promise<FetchResult> {
    const from = { kind: 'module', id: module } as const;
    if (signal?.aborted || this.closing.aborted || !live(this.session.store.get('chat', chat))) return { ok: false, reason: 'stopped' };
    if (!(await this.interactions.granted(chat, module, 'network', deadline, signal))) return { ok: false, reason: 'not-allowed' };
    const until = signal ? AbortSignal.any([this.closing, signal]) : this.closing;
    if (until.aborted) return { ok: false, reason: 'stopped' };
    const { store, localServices } = this.session;
    const lane = laneOf(store, chat, from);
    const url = new URL(request.url);
    const listed = accountBehind() && !request.publicOnly && localServices.onServer(url);
    const local = frameFile && loopback(url.hostname) && !listed;
    let response: Awaited<ReturnType<typeof relayRaw>>;
    if (local) {
      response = await localServices.fetch(module, frameFile, request, until);
    } else {
      const { method } = request;
      if (deviceMethod(method)) return { ok: false, reason: 'refused', code: 'local-method' };
      if (frameFile && !listed) {
        const refused = checkTarget(url);
        if (refused) return { ok: false, reason: 'refused', code: refused };
        // A guest's browser cannot inspect a cross-origin redirect. Never follow one on the tool's behalf.
        if (!accountBehind()) request = { ...request, publicOnly: true };
      }
      response = await relayRaw({ ...request, method }, until, lane);
    }
    if (response instanceof Response) return { ok: true, response };
    if (response.kind === 'app' && response.code === 'too-many-bot-calls') {
      this.interactions.tell(chat, 'flood', { kind: 'flood' }, from);
      return { ok: false, reason: 'flood' };
    }
    if (response.kind === 'relay' || response.kind === 'app') return { ok: false, reason: 'refused', code: response.code, ...(response.kind === 'relay' && response.location && { location: response.location }) };
    return { ok: false, reason: response.kind === 'stopped' ? 'stopped' : 'offline' };
  }

  // The chat may have been trashed or switched to another model while the question was open.
  private async admitted(chat: string, from: PackOwner, deadline: boolean, signal?: AbortSignal): Promise<{ chat: Chat } | { reason: 'failed' | 'not-allowed'; why: string }> {
    const { store } = this.session;
    const stopped = { reason: 'failed', why: 'stopped' } as const;
    if (signal?.aborted || this.closing.aborted) return stopped;
    if (!live(store.get('chat', chat)) || !live(store.get(from.kind, from.id))) return { reason: 'failed', why: 'the chat or spender is gone' };
    if (!(await this.interactions.allowed(chat, from, deadline, signal))) return { reason: 'not-allowed', why: 'the user has not allowed this script to call models' };
    const current = live(store.get('chat', chat));
    if (signal?.aborted || this.closing.aborted || !current || !live(store.get(from.kind, from.id))) return stopped;
    return { chat: current.value };
  }

  // An account role's model for a spender's call, or the one picked for its plugin's own decision model (own); why
  // not, where there is none to call.
  private async accountModel(chat: string, role: 'embed' | 'decide', from: PackOwner, deadline: boolean, signal?: AbortSignal, own: string | null = null): Promise<Route | 'failed' | 'not-allowed' | 'no-model'> {
    const { store } = this.session;
    const admitted = await this.admitted(chat, from, deadline, signal);
    if ('reason' in admitted) return admitted.reason;
    const route = role === 'embed' ? embedModel(store) : decideModel(store, own === null ? undefined : ownPick(store, from, own));
    if (!('kind' in route)) return route;
    this.interactions.tell(chat, `no-model:${role}`, { kind: 'no-model', role, ...(route.kind !== 'no-model' && { own: true }) }, from);
    noteStep(`script-${role}:no-model`);
    return 'no-model';
  }

  // Kept in the chat, whose Costs settles a pending cost.
  private async spent<T extends { ok: boolean; reason?: string }>(chat: string, role: 'embed' | 'decide', { answer, receipt }: { answer: T; receipt: Receipt | null }, from: PackOwner): Promise<T> {
    if (receipt) await keepCall(this.session, chat, role === 'embed' ? 'embedding' : 'script', receipt);
    if (answer.reason === 'flood') this.interactions.tell(chat, 'flood', { kind: 'flood' }, from);
    noteStep(`script-${role}:${answer.reason ?? 'done'}`, receipt?.totalMs ?? null);
    return answer;
  }

  private async embed(chat: string, texts: string[], as: EmbedPurpose | null, from: PackOwner, deadline: boolean, signal?: AbortSignal): Promise<EmbedResult> {
    const { store, credentials, log } = this.session;
    const route = await this.accountModel(chat, 'embed', from, deadline, signal);
    if (typeof route === 'string') return { ok: false, reason: route };
    return this.spent(chat, 'embed', await embedTexts({ credentials, log, count: countTexts(store) }, route, texts, as, chat, laneOf(store, chat, from), signal ? AbortSignal.any([this.closing, signal]) : this.closing), from);
  }

  // A picture from the chat's image model, sized and tuned as its 삽화 prompt says. One not known to cost nothing is
  // drawn only where the chat's 삽화 spends unasked. Image calls report no cost, so it leaves no receipt.
  private async draw(chat: string, asked: Hazelle.DrawRequest, from: PackOwner, deadline: boolean, signal?: AbortSignal, paid?: Paid, role: string | null = null): Promise<DrawResult> {
    const { store, credentials } = this.session;
    const began = performance.now();
    const ended = <T extends DrawResult>(answer: T): T => {
      noteStep(`script-draw:${answer.ok ? 'done' : (answer.code ?? answer.cause ?? answer.reason)}`, Math.round(performance.now() - began));
      return answer;
    };
    const admitted = await this.admitted(chat, from, deadline, signal);
    if ('reason' in admitted) return { ok: false, reason: admitted.reason };
    const stored = admitted.chat;
    const setup = chatIllustrate(store, stored);
    const route = scriptImage(store, stored, role, from);
    if ('kind' in route) {
      this.interactions.tell(chat, 'no-model:image', { kind: 'no-model', role: 'image', ...(route.kind === 'image-model-gone' && { own: true }) }, from);
      return ended({ ok: false, reason: 'no-model' });
    }
    const prompt = illustrationPrompt(store, setup.prompt);
    const picture = plainPicture(route.model, asked, prompt.kind === 'missing' ? undefined : prompt.prompt.value.picture, crypto.getRandomValues(new Uint32Array(1))[0]!);
    const drawn = await drawPicture(credentials, route, picture, { spend: setup.spend || paid?.spend === true, bot: laneOf(store, chat, from) }, signal ? AbortSignal.any([this.closing, signal]) : this.closing);
    if (!('kind' in drawn)) return ended(drawnOf(drawn));
    if (drawn.kind === 'costs') {
      if (paid) paid.unpaid(drawn.why);
      else this.interactions.tell(chat, 'unpaid', { kind: 'unpaid', why: drawn.why }, from);
      return ended(costlyOf(drawn.why));
    }
    if (drawn.kind === 'undrawn' && drawn.error.kind === 'app' && drawn.error.code === 'too-many-bot-calls') {
      this.interactions.tell(chat, 'flood', { kind: 'flood' }, from);
      return ended({ ok: false, reason: 'flood' });
    }
    return ended(drawn.kind === 'stopped' ? { ok: false, reason: 'failed', code: 'stopped' } : undrawnOf(drawn.kind === 'undrawn' ? drawn.error : drawn));
  }

  // A text read aloud as the chat reads a message, answered as one file. A reading not made is told to the user as
  // the 음성 words it, once for each cause. Speech calls report no cost, so it leaves no receipt.
  private async speak(chat: string, text: string, from: PackOwner, deadline: boolean, signal?: AbortSignal, asked?: SpeakAsked): Promise<SpeakResult> {
    const admitted = await this.admitted(chat, from, deadline, signal);
    if ('reason' in admitted) return { ok: false, reason: admitted.reason };
    const made = await this.session.speaker.make(laneOf(this.session.store, chat, from), text, signal ? AbortSignal.any([this.closing, signal]) : this.closing, asked);
    if (!('kind' in made)) return { ok: true, type: made.type, bytes: made.bytes };
    noteStep(`script-speak:${made.kind}`);
    if (made.kind === 'stopped') return { ok: false, reason: 'failed', code: 'stopped' };
    if (made.kind === 'unspoken' && made.error.kind === 'app' && made.error.code === 'too-many-bot-calls') {
      this.interactions.tell(chat, 'flood', { kind: 'flood' }, from);
      return { ok: false, reason: 'flood' };
    }
    this.interactions.tell(chat, `unspoken:${made.kind}`, { kind: 'unspoken', failure: made }, from);
    return { ok: false, reason: made.kind === 'no-speech-model' || made.kind === 'speech-model-gone' ? 'no-model' : made.kind === 'no-voice' || made.kind === 'voice-elsewhere' ? 'no-voice' : 'failed', code: made.kind };
  }

  // The voices of the chat's 음성 모델's connection, as 목소리 lists them; no call is kept, since listing spends nothing.
  private async voices(chat: string, from: PackOwner, deadline: boolean, signal?: AbortSignal): Promise<VoicesResult> {
    const admitted = await this.admitted(chat, from, deadline, signal);
    if ('reason' in admitted) return { ok: false, reason: admitted.reason };
    const route = speechRoute(this.session.store, chatSpeech(this.session.store, admitted.chat).model);
    if ('kind' in route) return { ok: false, reason: 'no-model', code: route.kind };
    const listed = await voicesOf(this.session.credentials, route.connection, signal ? AbortSignal.any([this.closing, signal]) : this.closing);
    noteStep(`script-voices:${listed.ok ? 'done' : listed.failure.kind}`);
    return listed.ok ? listed : { ok: false, reason: 'failed', code: listed.failure.kind };
  }

  private async decide(chat: string, input: string, questions: Record<string, DecideQuestion>, from: PackOwner, deadline: boolean, signal?: AbortSignal, role: string | null = null): Promise<DecideResult> {
    const route = await this.accountModel(chat, 'decide', from, deadline, signal, role);
    if (typeof route === 'string') return { ok: false, reason: route };
    return this.spent(chat, 'decide', await decide(this.session, route, input, questions, { chat, purpose: 'script' }, signal ? AbortSignal.any([this.closing, signal]) : this.closing, laneOf(this.session.store, chat, from)), from);
  }
}
