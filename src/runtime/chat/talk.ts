import { toolWait, type Preparing, type ToolWait } from './turn-steps';
import type { Tokens } from '../models/token-calibration';
import type { ContextRefusal } from '../../connectors/preparation';
import type { InputMeasurement, TokenFit, CallCalibration } from '../../model/token-calibration';
import { ChangeSignal } from '../../change-signal';
import type { Cues } from './cues';
import type { ModelSettings } from '../../connectors/settings';
import type { ToolCall, ToolResult } from '../../connectors/types';
import type { Assembled } from '../../engine/pipeline';
import { withoutStatus } from '../../engine/status';
import type { Settle } from '../tasks/preread';
import { cutsStatus } from '../tasks/status';
import type { CacheDiagnosis, CacheForecast, CacheText } from '../../model/cache';
import { calls, type AgentRun, type Message, type Receipt, type Writes } from '../../model/chat';
import { without } from '../../model/fields';
import type { Stored } from '../../model/kinds';
import type { Stream } from '../../model/stream';
import type { ApiFailure } from '../api';
import type { Route, RouteFailure } from '../models/assignment';
import { noteStep } from '../diagnostics/auto-diagnosis';
import { cacheKept, prefixKept, wireOf, wireTextOf, writePrint } from '../diagnostics/cache';
import { causesKept, keepCauses } from '../models/usage';
import { appendReply, appendUserMessage, continued, replyMessage, savedElsewhere, type Said, type Written } from './chat-log';
import { refuseTools, routeFields } from '../models/connections';
import { TOOL_ROUNDS, toolLoop, type Tool } from '../models/tool-loop';
import type { Costs } from '../models/cost';
import type { Credentials } from '../models/credential';
import { generate, receiptOf, resume, type BatchStage, type Reply, type TextSink, type Wiring } from '../models/generate';
import { stopStream } from '../models/relay';
import type { RequestLog } from '../models/request-log';
import type { ObjectStore } from '../store/store';
import { accountSettings } from '../account-settings';
import type { ChatLease } from '../store/chat-scope';
import { callOf, endCall, newCall } from '../models/streams';

// A continuation's text and reasoning start as those it continues. before:
// what the bot's Lua wrote before the reply was made (model/chat Entry). by: who began the turn, null for a reply
// picked up after a reload (Hazelle.Turning).
export type Turn = {
  chat: string;
  said: Said | null;
  // follows: what a new message continues (model/chat Entry).
  reply: { id: string; message: string | null; replaces: string | null; follows?: string | null; continues: { text: string; receipt: Receipt; seed: string; reasoning?: string } | null; before?: Writes; direction?: string; by: Hazelle.Turning['by'] };
  text: string;
  reasoning: string;
  // whole: asked for in one piece (ModelSettings streaming), so it is shown when it lands, not paced as bursts are.
  whole?: true;
  // Stopping a batch must keep polling until the provider confirms cancellation or returns the paid reply.
  // retrying precedes first output. preparing names pending preread/pre-agent steps, and the tool a stage waits on,
  // before the reply as after its text came.
  batch?: BatchStage;
  retrying?: true;
  stopping?: true;
  preparing?: Preparing;
  reading?: Reading;
  // The reply ends with a state block that is cut at its save (runtime/tasks/status), so it is shown without it.
  status?: true;
};
// The call the reply is read from: when it was asked (a receipt's totalMs counts from there), and how much text and
// reasoning came before it, a continuation's, which its own output does not count.
export type Reading = { at: number; text: number; reasoning: number };
// unstored: the user's message shown before the store has it. Nothing may be saved against it yet: fold skips, for
// good, an entry that names a message saved after it.
export type Shown = Message & { live: string | null; whole?: true; batch?: BatchStage; retrying?: true; stopping?: true; preparing?: Preparing; reading?: Reading; unstored?: true };

// Reply id seeds the prompt; fit stored settings for sending. said is saved text, null if prepare saved it.
// Receipt keeps forecast, pre-agent calls and preread savings measured from the reply itself.
// webSearch: the chat's 웹 검색 is on, so every call of the turn goes with the provider's own search. wiring: the chat's
// plugins on each round's request body. diagnose's plugins: those that rewrote the body of the call diagnosed.
export type Ask = { diagnose?: (prompt: Assembled, wire: CacheText, plugins?: string[]) => Promise<CacheDiagnosis | null>; calibration?: Pick<CallCalibration, 'fit' | 'retries'>; refit?: (refusal: ContextRefusal, measurement: InputMeasurement) => Promise<{ prompt: Assembled; fit: TokenFit; retries: CallCalibration['retries'] } | null>; route: Route; settings: ModelSettings; prompt: Assembled; said: Said | null; before?: Writes; forecast?: CacheForecast; preread?: Settle; agents?: AgentRun[]; tools?: TurnTools; webSearch?: true; wiring?: Wiring };
// The plugins' //@tool tools the model is offered (ScriptTurns.calling); writes: what their calls wrote to the chat's state.
type TurnTools = { tools: Tool[]; writes: Writes };

// unsent: the user's message was not saved, so its reply was stopped. unsaved: the reply was written
// but not saved; saveAgain(reply) tries it again. reply null: a restore ended the turn, and nothing is kept to save.
// busy: another turn holds the chat, so this one never began.
export type TalkFailure = RouteFailure | { kind: 'unsent'; failure: ApiFailure } | { kind: 'unsaved'; reply: string | null; failure: ApiFailure } | { kind: 'busy' };

const saidMessages = new WeakMap<Said, Shown>();
const rested = new WeakMap<Message, Shown>();
const resting = (message: Message): Shown => {
  if ('live' in message) return message as Shown;
  let held = rested.get(message);
  if (!held) { held = { ...message, live: null }; rested.set(message, held); }
  return held;
};

// The reply's text as it is shown while it is written, and as its paragraphs are counted.
export const writingText = (turn: Turn): string => (turn.status ? withoutStatus(turn.text) : turn.text);

export function withTurn(messages: Message[], turn: Turn | null, chat: string): Shown[] {
  const out = messages.map((message) => resting(message));
  if (turn?.chat !== chat) return out;
  const { said, reply } = turn;
  const now = Date.now();
  if (said && !out.some((message) => message.id === said.id)) {
    let message = saidMessages.get(said);
    if (!message) {
      message = { id: said.id, role: 'user', at: now, versions: [{ id: said.id, seed: said.id, text: said.text, receipt: null, edited: false, at: now, ...(said.translation && { translation: said.translation }), ...(said.before && { before: said.before }) }], selected: 0, live: null, unstored: true };
      saidMessages.set(said, message);
    }
    out.push(message);
  }
  const version = { id: reply.id, seed: reply.continues?.seed ?? reply.id, text: writingText(turn), receipt: null, edited: false, at: now, ...(reply.before && { before: reply.before }), ...(turn.reasoning && { reasoning: turn.reasoning }), ...(reply.direction && { direction: reply.direction }) };
  const live = { live: reply.id, ...(turn.whole && { whole: true as const }), ...(turn.batch && { batch: turn.batch }), ...(turn.retrying && { retrying: true as const }), ...(turn.stopping && { stopping: true as const }), ...(turn.preparing && { preparing: turn.preparing }), ...(turn.reading && { reading: turn.reading }) };
  // A reply saved while its turn is held stays live until the turn ends, so nothing between its save and Talk's end
  // shows it settled (Translator.expect).
  const saved = out.findIndex((message) => message.id === replyMessage(reply) && message.versions.some((existing) => existing.id === reply.id));
  if (saved !== -1) {
    out[saved] = { ...out[saved]!, ...live };
    return out;
  }
  if (reply.message === null) {
    out.push({ id: reply.id, role: 'assistant', at: now, versions: [version], selected: 0, ...live });
    return out;
  }
  const index = out.findIndex((message) => message.id === reply.message);
  const message = out[index];
  if (!message) return out;
  const slot = reply.replaces === null ? -1 : message.versions.findIndex((existing) => existing.id === reply.replaces);
  if (reply.replaces !== null && slot === -1) return out;
  // A continuation stands for the version it continues while it is written, so the pictures under that one stay under it.
  const before = message.versions[slot];
  const stood = before && continued({ id: reply.id, replaces: reply.replaces, seed: reply.continues?.seed }) ? { earlier: [...(before.earlier ?? []), before.id] } : {};
  const versions = slot === -1 ? [...message.versions, version] : message.versions.with(slot, { ...version, ...stood });
  out[index] = { ...message, versions, selected: slot === -1 ? versions.length - 1 : slot, ...live };
  // A new version continues nothing yet; one in another's place keeps what continues it.
  return slot === -1 ? out.slice(0, index + 1) : out;
}

// A receipt's tools: each call with the text that answered it, null for one never run, and the plugin of the tool it
// named among those offered.
const toolsAsked = (made: ToolCall[], results: ToolResult[], offered: Tool[]): Pick<Receipt, 'tools'> =>
  made.length ? { tools: made.map(({ id, name, arguments: args }) => {
    const module = offered.find(({ def }) => def.name === name)?.module;
    return { id, name, arguments: args, result: results.find((each) => each.id === id)?.text ?? null, ...(module && { module }) };
  }) } : {};
// What a model that cannot take tools answers them with: the request refused whole, before any text.
const toolsRefusal = (answer: Reply) => answer.state === 'failed' && answer.error?.kind === 'provider' && 'status' in answer.error && (answer.error.status === 400 || answer.error.status === 422);
// A plugin's malformed schema is refused with the same status, so only a refusal that names tools is remembered.
const toolsNamed = ({ error }: Reply) => error?.kind === 'provider' && /tool|function/i.test(error.detail);
const answeredWithout = (answer: Reply) => answer.state !== 'failed';

// preparing: shows a call the reply waits for running, until the prompt is ready.
// said: told when prepare saves the user's message itself (a bot's Lua), at the save.
type Prepare<F> = (signal: AbortSignal, preparing: (step: Preparing | null) => void, said: () => void) => Promise<Ask | F>;

// abort: stops the turn's reading. cancel: 멈추기, which cancels a batch, still read until it ends (GenerateInput batching).
type Held = { turn: Turn; abort: AbortController; cancel: AbortController; calling: string | null };

// Turns serialize per chat only and outlive screens (user, 2026-10-04).
// Account close stops reading resumable server calls; guest close aborts providers with no resume marker.
export class Talk {
  // By chat. calling: the call the turn reads, once it started.
  private readonly turns = new Map<string, Held>();
  // Replaced only when a turn starts or ends, never per chunk, so the sidebars that read it do not render per token.
  private writingChats: ReadonlySet<string> = new Set();
  private closed = false;
  private readonly unsaved = new Map<string, { chat: string; reply: Written; call: string }>();
  private readonly changes = new ChangeSignal();
  private readonly leave: () => void;

  constructor(
    private readonly store: ObjectStore,
    private readonly credentials: Credentials,
    private readonly log: RequestLog,
    private readonly costs: Costs,
    private readonly tokens: Tokens,
    // ended: a reply as its stream ended, which the bot's Lua may rewrite before it is saved. saved: once it is.
    private readonly ended: (chat: string, reply: Written, by: Turn['reply']['by'], signal: AbortSignal, running: ToolWait) => Promise<Written>,
    private readonly saved: (chat: string, reply: Written) => void,
    // The calls this page reads (runtime/models/streams).
    private readonly reading: Set<string>,
    private readonly cues: Cues,
  ) {
    // Restore cancels turns and batches: their writes cannot land, so leaving calls running would lose billable output.
    // Lock/close only stops readers; the next session can resume the same timeline.
    this.leave = store.subscribeRewound(() => {
      for (const held of this.turns.values()) {
        this.halt(held);
        held.abort.abort();
      }
    });
  }

  readonly subscribe = this.changes.subscribe;

  readonly snapshot = (chat: string): Turn | null => this.turns.get(chat)?.turn ?? null;

  readonly writing = (): ReadonlySet<string> => this.writingChats;

  idle(chat: string): Promise<void> {
    return new Promise((done) => {
      if (!this.turns.has(chat)) return done();
      const stop = this.changes.subscribe(() => {
        if (this.turns.has(chat)) return;
        stop();
        done();
      });
    });
  }

  // 멈추기: the call ends on the server too, and the text so far is saved as cut; a batch is canceled at the provider and
  // waited for until it ends. Reading stops first, so the server's end is never read as the stream's own.
  stop(chat: string) {
    const held = this.turns.get(chat);
    if (held) this.halt(held);
  }

  private halt(held: Held) {
    held.cancel.abort();
    if (held.turn.batch) return this.change(held, { ...held.turn, stopping: true });
    held.abort.abort();
    if (held.calling) stopStream(held.calling);
  }

  close() {
    this.closed = true;
    for (const held of this.turns.values()) held.abort.abort();
    this.unsaved.clear();
    this.leave();
  }

  async saveAgain(reply: string): Promise<TalkFailure | null> {
    const unsaved = this.unsaved.get(reply);
    if (!unsaved) return null;
    const lease = this.store.retainChat(unsaved.chat);
    try {
      const failure = await lease.ready;
      return failure ? { kind: 'unsaved', reply, failure } : await this.save(unsaved.chat, unsaved.reply, unsaved.call);
    } finally { lease.release(); }
  }

  // The reply's last stage before it is saved, which 멈추기 ends; the turn shows which tool it waits on.
  private ending(held: Held, reply: Written): Promise<Written> {
    return this.ended(held.turn.chat, reply, held.turn.reply.by, held.abort.signal, toolWait((step) => this.prepares(held, step)));
  }

  // A reply not saved keeps its call's marker, so a reload saves it too.
  private async save(chat: string, reply: Written, call: string): Promise<TalkFailure | null> {
    const appended = await appendReply(this.store, chat, reply);
    const elsewhere = !appended.ok && savedElsewhere(this.store, chat, reply.id, appended);
    if (!appended.ok && !elsewhere) {
      // Saved again, it would land on the chat the restore rewound, which the reply was never written against.
      if (appended.error === 'timeline-changed') {
        endCall(this.store, call);
        return { kind: 'unsaved', reply: null, failure: appended };
      }
      this.unsaved.set(reply.id, { chat, reply, call });
      return { kind: 'unsaved', reply: reply.id, failure: appended };
    }
    this.unsaved.delete(reply.id);
    endCall(this.store, call);
    if (elsewhere) return null;
    for (const each of calls(reply.receipt)) this.costs.settle(chat, each);
    this.saved(chat, reply);
    return null;
  }

  private seat(chat: string, said: Turn['said'], reply: Turn['reply']): Held {
    const turn = { chat, said, reply, text: reply.continues?.text ?? '', reasoning: reply.continues?.reasoning ?? '' };
    const held: Held = { turn, abort: new AbortController(), cancel: new AbortController(), calling: null };
    this.turns.set(chat, held);
    this.writingChats = new Set(this.turns.keys());
    this.changes.notify();
    return held;
  }

  // In a finally, so on a throw too: a turn left seated turns every later send of its chat away.
  private unseat(held: Held) {
    held.abort.abort();
    if (held.calling) this.reading.delete(held.calling);
    this.turns.delete(held.turn.chat);
    this.writingChats = new Set(this.turns.keys());
    this.changes.notify();
  }

  private prepares(held: Held, step: Preparing | null) {
    this.change(held, step ? { ...held.turn, preparing: step } : without(held.turn, 'preparing'));
  }

  private change(held: Held, turn: Turn) {
    held.turn = turn;
    this.changes.notify();
  }

  // Publish the turn before prepare so input shows immediately. Prepare may save/translate/build; stop must abort it.
  // Preparation failures end unsent. onSaid: the user's message is saved, by prepare (a bot's Lua) or after it.
  async run<F extends { kind: string }>({ chat, said, reply: asked }: Omit<Turn, 'text' | 'reasoning'>, prepare: Prepare<F>, onSaid?: () => void): Promise<TalkFailure | F | null> {
    if (this.turns.has(chat)) return { kind: 'busy' };
    const lease = this.store.retainChat(chat);
    const held = this.seat(chat, said, asked);
    noteStep('turn:start');
    try {
      // A turn is one workflow: begun on one timeline, none of its writes lands on the next (store pinned).
      const ran = await this.store.pinned(() => this.turnOn(held, said, asked, lease, prepare, onSaid));
      const failure = ran !== null && 'ok' in ran ? { kind: 'unsent' as const, failure: ran } : ran;
      noteStep(`turn:${failure?.kind ?? 'done'}`);
      return failure;
    } catch (error) {
      noteStep('turn:threw');
      throw error;
    } finally {
      this.unseat(held);
      lease.release();
    }
  }

  private async turnOn<F extends { kind: string }>(held: Held, said: Turn['said'], asked: Turn['reply'], lease: ChatLease, prepare: Prepare<F>, onSaid?: () => void): Promise<TalkFailure | F | null> {
    const { chat } = held.turn;
    const { abort } = held;
    const failure = await lease.ready;
    if (failure) return { kind: 'unsent', failure };
    const ready = await prepare(abort.signal, (step) => this.prepares(held, step), () => onSaid?.());
    if ('kind' in ready) return ready;
    const { route, settings } = ready;
    let prompt = ready.prompt;
    const reply = ready.before ? { ...asked, before: ready.before } : asked;
    // A message sent translated or changed by the bot shows as it is saved from the moment it is made so.
    this.change(held, { ...without(held.turn, 'preparing'), reply, said: ready.said ?? said, ...(settings.streaming === false && { whole: true as const }) });
    const sending = ready.said && appendUserMessage(this.store, chat, ready.said).then((sent) => {
      if (sent.ok) onSaid?.();
      return sent;
    });
    const batching = { waiting: this.waiting(held), cancel: held.cancel.signal };
    const calling = ready.tools ?? null;
    const toolsOffered = calling?.tools ?? [];
    // Each round after the first continues the one before it, as 이어 쓰기 does: its marker carries the text and the
    // receipts so far, so a reload saves the reply whole, and the earlier round's marker gives way to it.
    let continues = reply.continues;
    const before = () => (calling?.writes.length ? [...(reply.before ?? []), ...calling.writes] : reply.before);
    let decision = ready.calibration;
    type Called = { answer: Reply; call: string };
    // Set inside the rounds, which flow analysis does not follow.
    let first = null as Called | null;
    let last = null as Called | null;
    let refused = false as boolean;
    let named = false as boolean;
    const rounds = accountSettings(this.store).toolRounds ?? TOOL_ROUNDS;
    const looped = await toolLoop({ tools: toolsOffered, rounds, signal: abort.signal, onText: this.writer(held, true) }, async (exchange, offered, onText) => {
      if (last) {
        const results = exchange.at(-1)!.results!;
        const receipt: Receipt = { ...receiptOf(callOf(route), last.answer), ...(continues && { continues: continues.receipt }), ...toolsAsked(last.answer.calls, results, toolsOffered) };
        continues = { text: held.turn.text, receipt, seed: reply.continues?.seed ?? reply.id, ...(held.turn.reasoning && { reasoning: held.turn.reasoning }) };
      }
      let tools = offered;
      let answer: Reply;
      for (;;) {
        const target = { chat, result: reply.id, for: { kind: 'reply' as const, message: reply.message, replaces: reply.replaces, ...(reply.follows !== undefined && { follows: reply.follows }), continues, ...(before() && { before: before() }), ...(reply.direction && { direction: reply.direction }) } };
        const call = await newCall({ store: this.store, tokens: this.tokens }, route, { id: crypto.randomUUID(), ...target });
        if (last) {
          endCall(this.store, last.call);
          this.reading.delete(last.call);
        }
        if (decision) call.calibration = { ...call.calibration!, ...decision };
        call.retrying = this.retrying(held);
        this.reading.add(call.id);
        held.calling = call.id;
        if (ready.webSearch) noteStep('turn:web-search');
        noteStep('turn:call');
        this.change(held, { ...held.turn, reading: { at: Date.now(), text: held.turn.text.length, reasoning: held.turn.reasoning.length } });
        // A batched reply answers whole and later, so no round could follow a call: a turn that offers tools goes unbatched.
        // So does one that searches: no provider's batch is documented to run its search.
        const replying = generate({ credentials: this.credentials, log: this.log, ...routeFields(this.store, route, settings), messages: [...prompt.messages, ...exchange], ...(tools && { tools }), ...(ready.webSearch && { webSearch: true as const }), call, signal: abort.signal, onText, keep: this.keeps(held), ...(!tools && !ready.webSearch && { batching }), ...(ready.wiring && { wiring: ready.wiring }) });
        const sent = await sending;
        if (sent && !sent.ok) {
          held.cancel.abort();
          abort.abort();
          endCall(this.store, call.id);
          await replying;
          return { kind: 'unsent' as const, failure: sent };
        }
        answer = await replying;
        if (answer.rewritten) noteStep('turn:wired', answer.rewritten.length);
        if (answer.webSearch) noteStep('turn:web-searched', answer.webSearch.sources.length);
        last = { answer, call: call.id };
        // A model the catalogs say nothing of may refuse the tools outright: asked once more without them.
        if (tools && !first && route.model.tools === null && toolsRefusal(answer) && !abort.signal.aborted) {
          endCall(this.store, call.id);
          this.reading.delete(call.id);
          last = null;
          refused = true;
          named = toolsNamed(answer);
          tools = undefined;
          continue;
        }
        if (!answer.contextRefusal || !ready.refit || abort.signal.aborted || this.closed) break;
        const fitted = await ready.refit(answer.contextRefusal, answer.calibration.measurement);
        if (!fitted) break;
        // No receipt, ledger row or visible retry state for a context refusal.
        endCall(this.store, call.id);
        this.reading.delete(call.id);
        last = null;
        prompt = fitted.prompt;
        decision = { fit: fitted.fit, retries: fitted.retries };
      }
      first ??= last;
      return { answer };
    });
    if ('kind' in looped && looped.kind === 'unsent') return looped;
    if (this.closed || !first || !last) return null;
    const remembered = refused && named && answeredWithout(last.answer);
    if (remembered) await refuseTools(this.store, route);
    const lastRound = looped.rounds.at(-1)!;
    // Stopped while a tool ran: the reply is cut there, as a stop mid-stream cuts it.
    const answer: Reply = looped.kind === 'stopped' && lastRound.answer.cut === null ? { ...lastRound.answer, state: 'cut', cut: 'stopped' } : lastRound.answer;
    const ended = { ...reply, continues, ...(before() && { before: before() }) };
    const single = looped.rounds.length === 1;
    // The cache view, its print and the forecast are the first round's: its request is what the next turn's begins with.
    const opening = first.answer;
    const forecast = single && !opening.calibration.retries.length ? ready.forecast : undefined;
    // Kept before the save, whose store change is what shows the reply's 정보.
    const wire = opening.cache ? wireTextOf(opening.cache) : undefined;
    const diagnose = forecast && wire && ready.diagnose;
    this.log.attach(chat, first.call, { prompt, forecast, wire, diagnosis: diagnose ? undefined : null });
    if (diagnose) {
      void diagnose(prompt, wire!, opening.rewritten).then((diagnosis) => {
        this.log.attach(chat, first!.call, { diagnosis });
        const causes = diagnosis ? causesKept(diagnosis) : [];
        if (causes.length) void keepCauses(this.store, first!.call, causes);
      });
    }
    const written = this.written(held, ended, callOf(route), answer, Date.now(), forecast, ready.preread, ready.agents, { ...toolsAsked(answer.calls, lastRound.results, toolsOffered), ...(remembered && { toolsRefused: true as const }) });
    const opened = calls(written.receipt)[0]!;
    // The view is null where the request was not this page's, which a receipt without points does not tell apart.
    const kept = opening.cache && (cacheKept(opened) || prefixKept(this.store, chat, opened));
    const printing = kept && writePrint(this.store, chat, first.call, wireOf(route.connection.id, opening.account, opening.cache!, prompt.parts));
    const saved = await this.save(chat, await this.ending(held, written), last.call);
    await printing;
    return saved;
  }

  // Resume waits for the chat's turn. Keep markers on save failure for the next pickup;
  // restore-ended calls never save onto the new timeline.
  async resume(stream: Stored<'stream'>) {
    const purpose = stream.value.for;
    const chat = stream.parent!;
    if (this.closed || purpose.kind !== 'reply' || this.turns.has(chat)) return;
    const lease = this.store.retainChat(chat);
    const reply = { id: stream.value.result, message: purpose.message, replaces: purpose.replaces, ...(purpose.follows !== undefined && { follows: purpose.follows }), continues: purpose.continues, ...(purpose.before && { before: purpose.before }), ...(purpose.direction && { direction: purpose.direction }), by: null };
    const held = this.seat(chat, null, reply);
    const reading = { at: stream.value.at, text: held.turn.text.length, reasoning: held.turn.reasoning.length };
    this.change(held, { ...held.turn, reading });
    const waiting = this.waiting(held);
    if ('batch' in stream.value) waiting(stream.value.streaming ? 'queued' : 'whole');
    this.reading.add(stream.id);
    held.calling = stream.id;
    try {
      await this.store.pinned(async () => {
        if (await lease.ready) return;
        const answer = await resume({ store: this.store, credentials: this.credentials, log: this.log }, stream, held.abort.signal, this.writer(held), this.keeps(held), { retrying: this.retrying(held), cancel: held.cancel.signal, waiting });
        // Not Date.now(): the call may have ended long before this page read it, and the cache timer counts back from at.
        const at = stream.value.at + answer.totalMs;
        // A round that called tools ends here: the page that would have run them is gone.
        if (!this.closed) await this.save(chat, await this.ending(held, this.written(held, reply, stream.value.call, answer, at, undefined, undefined, undefined, toolsAsked(answer.calls, [], []))), stream.id);
      });
    } finally {
      this.unseat(held);
      lease.release();
    }
  }

  private waiting(held: Held) {
    return (batch: BatchStage) => {
      noteStep(`turn:batch:${batch}`);
      this.change(held, { ...held.turn, batch, ...(batch === 'whole' && { whole: true as const }) });
    };
  }

  private retrying(held: Held) {
    return () => this.change(held, { ...held.turn, retrying: true });
  }

  // started: the reply's text begins here, so its first chunk cues; never for one picked up mid-way (resume), a
  // continuation, whose text starts as the one it continues, or one shown whole.
  private writer(held: Held, started = false): TextSink {
    // Read here and not when the turn is seated: a new chat is stored only once its first send is prepared.
    if (cutsStatus(this.store, held.turn.chat)) this.change(held, { ...held.turn, status: true });
    return {
      text: (phase, chunk) => {
        if (started && phase === 'text' && held.turn.text === '' && !held.turn.whole) {
          this.cues.emit('reply-started', held.turn.chat);
          noteStep('turn:text');
        }
        this.change(held, { ...held.turn, [phase]: held.turn[phase] + chunk });
      },
      takeBack: (phase, chars) => this.change(held, { ...held.turn, [phase]: held.turn[phase].slice(0, held.turn[phase].length - chars) }),
    };
  }

  // A chat without a character has no 추론을 본문에 표시, and strips.
  private keeps(held: Held): boolean {
    const character = this.store.get('chat', held.turn.chat)?.value.character;
    return character ? this.store.get('character', character)?.value.keepThoughts === true : false;
  }

  // tools: the calls the last call made and what answered them (asked), and toolsRefused.
  private written({ turn }: Held, reply: Turn['reply'], call: Stream['call'], answer: Reply, at: number, forecast?: CacheForecast, preread?: Ask['preread'], agents?: AgentRun[], tools: Pick<Receipt, 'tools' | 'toolsRefused'> = {}): Written {
    const made: Receipt = { ...receiptOf(call, answer), ...(forecast && { forecast }), ...(reply.continues && { continues: reply.continues.receipt }), ...(agents?.length && { agents }), ...tools };
    const receipt: Receipt = preread ? { ...made, preread: preread(made) } : made;
    return { id: reply.id, message: reply.message, replaces: reply.replaces, ...(reply.follows !== undefined && { follows: reply.follows }), at, text: turn.text, receipt, seed: reply.continues?.seed, ...(reply.before && { before: reply.before }), ...(reply.direction && { direction: reply.direction }), ...(turn.reasoning && { reasoning: turn.reasoning }) };
  }
}
