import { unavailableCalibration } from '../../model/token-calibration';
import { prepareChat, contextRefusal, type ContextRefusal } from '../../connectors/preparation';
import type { CallCalibration } from '../../model/token-calibration';
import { completedCalibration } from './token-calibration';
import { retryWait } from '../../contracts/streams';
import { batchLane, batchProvider, cacheView, laneBusy, resolveConnection, resolveModel, RETRYABLE, connectionRoute, withCredential, type CacheView, type Route } from '../../connectors/registry';
import { decodeStream, type Outcome } from '../../connectors/stream';
import type { ModelSettings } from '../../connectors/settings';
import type { PulseLabel } from '../../contracts/pulse';
import { ConnectorError, type Account, type BatchAnswer, type Batches, type ChatMessage, type Connection, type Model, type Phase, type Starred, type ToolDef } from '../../connectors/types';
import type { HttpRequest } from '../../contracts/http';
import { callRef, type Receipt, type ReceiptError } from '../../model/chat';
import type { Stored } from '../../model/kinds';
import type { Stream } from '../../model/stream';
import { routeOf } from './assignment';
import type { CredentialFailure, Credentials } from './credential';
import type { PoolFailure } from './pool';
import { callLabel, PULSE_ROLE } from '../service/pulse';
import type { ObjectStore } from '../store/store';
import { pause } from '../pause';
import { relay, relayJson, stopStream, stream, transportProblem, accountBehind, type StreamCall } from './relay';
import { redacted, type Logged, type RequestLog } from './request-log';

export type ReplyError =
  | { kind: 'refused'; code: string }
  | PoolFailure
  | CredentialFailure
  | NonNullable<Outcome['error']>;

// Stops are cuts, never errors.
export type Reply = Omit<Outcome, 'error'> & {
  calibration: CallCalibration;
  contextRefusal: ContextRefusal | null;
  // Keep the receipt's call id across reload/resume.
  call: string;
  // null if no account was picked or the call resumed after reload.
  account: string | null;
  // Total sends; null when never sent or the call's end was not read.
  tries: number | null;
  error: Exclude<ReplyError, { kind: 'stopped' }> | null;
  firstTextMs: number | null;
  totalMs: number;
  // Redacted; request/cache are null for pre-build refusals and calls resumed after reload.
  request: Pick<HttpRequest, 'url' | 'body'> | null;
  // Raw provider body for 응답 원문; null if unread here or answered by a batch.
  response: string | null;
  cache: CacheView | null;
  pdf?: true;
  // The plugins whose wiring answer changed the body request holds; absent where none did.
  rewritten?: string[];
};

// The chat's plugins on the body of its own reply request (ScriptTurns wiring), handed it as built: the body to send,
// and the plugins whose answer changed it.
export type Wiring = (body: { [key: string]: Hazelle.Json }, wire: Hazelle.Wire, signal: AbortSignal) => Promise<{ body: { [key: string]: Hazelle.Json }; by: string[] }>;

export type BatchStage = 'submitting' | 'queued' | 'streaming' | 'whole';
export type GenerateInput = {
  credentials: Credentials;
  log: RequestLog;
  connection: Connection;
  model: Starred;
  settings: ModelSettings;
  // How many times a try that failed for a moment is sent again (connections retriesOf).
  retries: number;
  messages: ChatMessage[];
  // Offered to the model; the reply's calls come back in Reply.calls, for the caller to run and answer.
  tools?: ToolDef[];
  // The provider's own web search goes with the request (connectors ChatRequest webSearch).
  webSearch?: true;
  // logged: who the call is for, as newCall and pageCall know it.
  call: StreamCall & { logged: Logged };
  signal: AbortSignal;
  onText: TextSink;
  // 추론을 본문에 표시: a character reply keeps its thinking blocks in its text (connectors/stream InlineThoughts).
  keep?: boolean;
  // Chat replies only, never auxiliary tasks (design §6.7).
  // cancel stops the provider batch, while signal only stops waiting and leaves the marker resumable.
  batching?: { waiting: (stage: BatchStage) => void; cancel: AbortSignal };
  // A chat reply's own request, never a task's: its body passes the plugins before it is logged and sent, the body a
  // batch is made of too. A call picked up after a reload (resume) has none.
  wiring?: Wiring;
};

export type Caller = { store: ObjectStore; credentials: Credentials; log: RequestLog };

export async function generate({ credentials, log, connection, model, settings, retries, messages, tools, webSearch, call, signal, onText, keep, batching, wiring }: GenerateInput): Promise<Reply> {
  const at = Date.now();
  const started = performance.now();
  let firstText: number | null = null;
  // Never the headers: the credential travels there, and leaving them out is the redaction that cannot leak.
  let built: Reply['request'] = null;
  let cached: CacheView | null = null;
  let pdf = false;
  let rewritten: string[] | null = null;
  let account: Account | null = null;
  let tries: number | null = null;
  let protocol = "";
  let answered: (() => string) | null = null;
  const reply = (outcome: Omit<Outcome, 'error'>, error: Reply['error']): Reply => logReply(log, call.logged, at, false, {
    ...outcome,
    ...refusalFields(protocol, outcome, error, call.calibration ?? unavailableCalibration('preparation')),
    call: call.id,
    account: account?.id ?? null,
    tries,
    error,
    firstTextMs: firstText === null ? null : Math.round(firstText - started),
    totalMs: Math.round(performance.now() - started),
    request: built,
    response: answered?.() ?? null,
    cache: cached,
    ...(pdf && { pdf: true as const }),
    ...(rewritten && { rewritten }),
  });

  // Refusals the connector can see coming are made here, before anything is sent.
  const resolved = resolveConnection(connection);
  if (!resolved) return reply(...failedWith({ kind: 'refused', code: 'unknown-connection-type' }));
  const problem = transportProblem(resolved.type);
  if (problem) return reply(...failedWith(problem));
  let route: Route;
  let request: HttpRequest;
  let batches: Batches | null;
  const asked = { model, messages, settings, ...(tools && { tools }), ...(webSearch && { webSearch }) };
  try {
    route = resolveModel(resolved, model);
    protocol = route.endpoint.protocol;
    batches = batching ? batchLane(route, asked) : null;
    const lane = route.type?.discount;
    if (call.logged.purpose === 'reply' && settings.discount === 'deferred' && lane?.lane === 'tier' && lane.deferred) {
      if (!batching) throw new ConnectorError('deferred-tools');
      if (!batches) throw new ConnectorError('deferred-region');
    }
    // A provider batch can keep running and billing after the page closes; a guest keeps no marker to find it again.
    if (batches && !accountBehind()) return reply(...failedWith({ kind: 'app', code: 'needs-account' }));
    // Batch formats refuse a request that streams.
    const prepared = prepareChat(route, { ...asked, settings: batches ? { ...settings, streaming: false } : settings });
    request = prepared.request;
    if (call.measure) call.calibration = { ...(call.calibration ?? unavailableCalibration('preparation')), measurement: await call.measure(prepared) };
    if (call.preflight) {
      const checked = await call.preflight(settings, signal);
      if (!checked.ok) return checked.error === 'stopped' ? reply(...STOPPED) : reply(...failedWith({ kind: 'app', code: checked.error }));
      call.calibration = { ...(call.calibration ?? unavailableCalibration('preparation')), fit: checked.data };
    }
    const calibration = call.calibration;
    if (calibration?.fit) {
      if (calibration.measurement.kind !== 'measured') return reply(...failedWith({ kind: 'refused', code: 'tokenizer' }));
      if (calibration.fit.allowance !== null && calibration.measurement.o200k > calibration.fit.allowance) return reply(...failedWith({ kind: 'refused', code: 'context-fit' }));
    }
    if (wiring) {
      const wired = await wiring(JSON.parse(request.body!) as { [key: string]: Hazelle.Json }, { format: route.endpoint.protocol, stream: prepared.stream }, signal);
      if (signal.aborted) return reply(...STOPPED);
      if (wired.by.length) {
        request = { ...request, body: JSON.stringify(wired.body) };
        rewritten = wired.by;
      }
    }
    const submission = batches?.submit(route.endpoint, model, request, call.id);
    built = redacted(settings.discount === 'deferred' && submission ? submission : request, connection);
    request = submission ?? request;
    pdf = prepared.pdf;
    cached = cacheView(route, asked);
  } catch (error) {
    if (error instanceof ConnectorError) return reply(...failedWith({ kind: 'refused', code: error.code }));
    throw error;
  }

  const picked = await credentials.pool.pick(connection);
  if (!picked.ok) return reply(...failedWith(picked.failure));
  const serving = picked.account;
  account = serving;
  // A reply that failed leaves the account's meters to be read again before the next pick; it is never sent again on
  // another account: every try goes with the credential picked here.
  const failed = (failure: CredentialFailure | { kind: 'refused'; code: string }) => {
    if (failure.kind === 'stopped') return reply(...STOPPED);
    credentials.pool.stale(connection, serving);
    return reply(...failedWith(failure));
  };
  const credential = await credentials.get(resolved, serving.secret, signal);
  if (!credential.ok) return failed(credential.failure);
  const timed: TextSink = {
    text: (phase, text) => {
      firstText ??= performance.now();
      onText.text(phase, text);
    },
    takeBack: onText.takeBack,
  };
  const retry = retries ? { times: retries, statuses: RETRYABLE } : null;
  const pulse = callLabel(PULSE_ROLE[call.logged.purpose], connection, model.id);
  if (batches) {
    const { cancel, waiting } = batching!;
    const streaming = !batches.results && settings.streaming !== false;
    if (!batches.results) waiting('submitting');
    const asking: Asking = { route, model, batches, credentials, secret: serving.secret, pulse, signal, cancel, onText, keep, streaming, waiting, timed };
    // Not stopped midway: a batch the provider made with no marker naming it would answer, and be billed, unread.
    const submit = () => relayJson(withCredential(route, request, credential.credential), undefined, undefined, batches.results ? undefined : pulse, route.type);
    let submitted = await submit();
    // Sent again only on the provider's own answer, which says no batch was made; a connection lost on the way may have
    // made one.
    for (tries = 1; !submitted.ok && retry && tries <= retry.times; tries++) {
      const { failure } = submitted;
      const wait = failure.kind === 'provider' && retry.statuses.includes(failure.status) ? retryWait(tries, failure.retryAfter ?? null, Date.now()) : null;
      if (wait === null) break;
      call.retrying?.();
      if (!(await pause(wait, AbortSignal.any([signal, cancel])))) return reply(...STOPPED);
      submitted = await submit();
    }
    if (!submitted.ok) return failed(submitted.failure);
    const batch = batches.submitted(submitted.data);
    if (batch === null) {
      credentials.pool.stale(connection, serving);
      return reply(...failedWith({ kind: 'bad-event', detail: JSON.stringify(submitted.data).slice(0, 200) }));
    }
    // A batch stopped as it was made gets no marker, as a stream's call gets none (runtime/models/relay stream); waitBatch cancels it.
    if (!cancel.aborted) {
      call.started?.(batch, streaming);
      waiting(streaming ? 'queued' : 'whole');
    }
    const [outcome, error] = await waitBatch(asking, batch, call.id);
    if (error) credentials.pool.stale(connection, serving);
    return reply(outcome, error);
  }
  const response = await stream(call, withCredential(route, request, credential.credential), signal, retry, pulse, route.type);
  tries = call.tries ?? null;
  if (!(response instanceof Response)) return failed(response.kind === 'provider' && laneBusy(route, asked, response.status, response.code ?? null) ? { kind: 'refused', code: 'discount-busy' } : response);
  const read = recorded(response);
  answered = read.body;
  const outcome = await decoded(route, model, read.response, signal, timed, keep);
  // Reading stopped there, but a relayed call runs on the server until stopped, billing the loop to its end.
  if (outcome.cut === 'repeated') stopStream(call.id);
  if (outcome.error) credentials.pool.stale(connection, serving);
  return reply(outcome, outcome.error);
}

// Every way out of generate and resume passes here, so no model call goes unrecorded.
function logReply(log: RequestLog, { chat, purpose, call }: Logged, at: number, picked: boolean, reply: Reply): Reply {
  log.record({ chat, purpose, at, picked, receipt: receiptOf(call, reply), request: reply.request, response: reply.response, ...(reply.rewritten && { rewritten: reply.rewritten }) });
  return reply;
}

// The body passes on unchanged, and a reader's cancel still reaches the provider's call.
function recorded(response: Response): { response: Response; body: () => string } {
  if (!response.body) return { response, body: () => '' };
  const decoder = new TextDecoder();
  let text = '';
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        text += decoder.decode(chunk, { stream: true });
        controller.enqueue(chunk);
      },
    }),
  );
  return { response: new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers }), body: () => text + decoder.decode() };
}

type Answered = [Omit<Outcome, 'error'>, Reply['error']];
const EMPTY = { finishReason: null, usage: null, cost: null, replyId: null, calls: [] };
const STOPPED: Answered = [{ state: 'cut', cut: 'stopped', ...EMPTY }, null];
const failedWith = (error: NonNullable<Reply['error']>): Answered => [{ state: 'failed', cut: null, ...EMPTY }, error];

function refusalFields(protocol: string, outcome: Answered[0], error: Reply['error'], calibration: CallCalibration) {
  const refusal = error?.kind === 'provider' ? contextRefusal(protocol, error) : null;
  const completed = completedCalibration(calibration, outcome);
  return { ...(refusal && { usage: null, cost: null }), calibration: refusal ? { ...completed, eligible: false, refusal } : completed, contextRefusal: refusal };
}

// Only one pulse per call: on the results read, or on submit when the checks themselves carry the answer.
type Asking = { route: Route; model: Model; batches: Batches; credentials: Credentials; secret: string; pulse: PulseLabel; signal: AbortSignal; cancel?: AbortSignal; onText: TextSink; keep?: boolean; streaming?: boolean; waiting?: (stage: BatchStage) => void; timed?: TextSink };

// A batch is asked about through the relay, each ask a short call, so no server object holds it and a deploy cuts
// nothing. Soon at first, since a batch of one often ends within minutes, then once a minute.
const CHECKS_MS = [5_000, 10_000, 15_000, 30_000, 60_000];
const ATTACH_MS = [1_000, 2_000, ...CHECKS_MS];

// Failures worth waiting through: the page's own connection, and the provider busy or down for a moment.
const passing = (failure: CredentialFailure) => failure.kind === 'offline' || failure.kind === 'relay' || (failure.kind === 'provider' && RETRYABLE.includes(failure.status));

// Poll through provider cancellation: an answer completed before cancellation is still billed and must be kept.
// After signal aborts, send/check any pending cancel once, then leave resumption to the marker.
async function waitBatch(asking: Asking, batch: string, key: string): Promise<Answered> {
  const { route, batches, credentials, secret, signal, cancel } = asking;
  const delays = asking.streaming ? ATTACH_MS : CHECKS_MS;
  const watching = cancel ? AbortSignal.any([signal, cancel]) : signal;
  let partial: ReturnType<typeof tracked> | undefined;
  let canceled = false;
  let immediate = false;
  for (let tries = 0; ; tries++) {
    const stopping = !canceled && cancel?.aborted;
    if (!stopping) {
      if (signal.aborted) return STOPPED;
      if (!immediate && !(await pause(delays[Math.min(tries, delays.length - 1)]!, canceled ? signal : watching))) continue;
      immediate = false;
    }
    // A deferred interaction can outlive several one-hour access tokens.
    const token = await credentials.get(route, secret, stopping ? undefined : signal);
    if (!token.ok) {
      if (token.failure.kind === 'stopped') return STOPPED;
      if (passing(token.failure) && !stopping) continue;
      return failedWith(token.failure);
    }
    const ask = (request: HttpRequest) => withCredential(route, request, token.credential);
    if (stopping) {
      canceled = true;
      tries = 0;
      await relay(ask(batches.cancel(route.endpoint, batch)), undefined, undefined, undefined, route.type);
    }
    const checked = await relayJson(ask(batches.check(route.endpoint, batch)), canceled ? undefined : watching, undefined, undefined, route.type);
    if (!checked.ok) {
      if (checked.failure.kind === 'stopped' || passing(checked.failure)) continue;
      return failedWith(checked.failure);
    }
    const ended = batches.ended(checked.data);
    if (ended === null) return failedWith({ kind: 'bad-event', detail: JSON.stringify(checked.data).slice(0, 200) });
    if (!ended) {
      if (batches.results || !asking.streaming || canceled || watching.aborted || partial || !batches.running(checked.data)) continue;
      asking.waiting?.('streaming');
      partial = tracked(asking.timed ?? asking.onText);
      const events = batches.events(route.endpoint, batch, async (request) => {
        if (watching.aborted) return null;
        const response = await relay(ask(request), watching, undefined, undefined, route.type);
        return response instanceof Response ? response : null;
      });
      const outcome = await decoded(route, asking.model, events, watching, partial.sink, asking.keep, true);
      if (outcome.cut === 'repeated') {
        await relay(ask(batches.cancel(route.endpoint, batch)), undefined, undefined, undefined, route.type);
        return [outcome, null];
      }
      if (outcome.inputComplete) return [outcome, outcome.error];
      if (!watching.aborted) asking.waiting?.('whole');
      immediate = true;
      tries = 0;
      continue;
    }
    if (!batches.results) {
      const answer = batches.answer(checked.data);
      if (!answer) return failedWith({ kind: 'bad-event', detail: 'unreadable batch answer' });
      if (!partial || answer.kind !== 'reply') return batchReply(asking, answer);
      const final = tracked();
      const result = await batchReply({ ...asking, onText: final.sink }, answer);
      if (result[0].inputComplete) partial.reconcile(final.value);
      return result;
    }
    const read = await readBatch(asking, ask(batches.results(route.endpoint, batch)), key);
    if (read) return read;
  }
}

// Read to its end once the batch ended, a stop meanwhile included: the answer is billed. null: not read this time, for a
// failure worth waiting through, so the batch is asked about again.
async function readBatch(asking: Asking, request: HttpRequest, key: string): Promise<Answered | null> {
  const { route, batches, pulse } = asking;
  const response = await relay(request, undefined, undefined, pulse, route.type);
  if (!(response instanceof Response)) return response.kind === 'stopped' || passing(response) ? null : failedWith(response);
  let body: string;
  try {
    body = await response.text();
  } catch {
    return null;
  }
  const answer = batches.answer(body, key);
  return answer ? batchReply(asking, answer) : failedWith({ kind: 'bad-event', detail: body.slice(0, 200) });
}

async function batchReply({ route, model, signal, onText, keep }: Asking, answer: BatchAnswer): Promise<Answered> {
  switch (answer.kind) {
    case 'canceled':
      return STOPPED;
    case 'expired':
      return failedWith({ kind: 'refused', code: 'batch-expired' });
    case 'failed':
      return failedWith({ kind: 'provider', detail: answer.detail });
    case 'reply': {
      const outcome = await decoded(route, model, new Response(JSON.stringify(answer.payload), { headers: { 'content-type': 'application/json' } }), signal, onText, keep, true);
      return [outcome, outcome.error];
    }
  }
}

// Where a reply's text goes: each chunk as it comes, and the trailing chars of a phase taken back when the thought
// scanner reads them as the other phase (connectors/thoughts), so every task keeps only the answer as its text.
export type TextSink = { text: (phase: Phase, chunk: string) => void; takeBack: (phase: Phase, chars: number) => void };

// A final GET replays the entire reply. Compare after thought scanning so split tags and the scanner's
// retractions cannot duplicate text or reach into a previous round of a continuation.
function tracked(target?: TextSink) {
  const value = { text: '', reasoning: '' };
  const sink: TextSink = {
    text(phase, text) {
      value[phase] += text;
      target?.text(phase, text);
    },
    takeBack(phase, chars) {
      value[phase] = value[phase].slice(0, -chars);
      target?.takeBack(phase, chars);
    },
  };
  function reconcile(final: typeof value) {
    for (const phase of ['reasoning', 'text'] as const) {
      const before = value[phase];
      const after = final[phase];
      let same = 0;
      while (same < before.length && before[same] === after[same]) same++;
      if (same < before.length) target?.takeBack(phase, before.length - same);
      if (same < after.length) target?.text(phase, after.slice(same));
    }
  }
  return { value, sink, reconcile };
}

const decoded = (route: Route, model: Model, response: Response | AsyncIterable<unknown>, signal: AbortSignal, { text, takeBack }: TextSink, keep: boolean | undefined, batched?: boolean) =>
  decodeStream(route, model, response, signal, text, { keep, takeBack }, batched);

// The answer's text. onText: told the whole text so far, not the chunk.
export function gather(onText?: (text: string) => void): TextSink & { value: () => string } {
  let text = '';
  const tell = (next: string) => {
    text = next;
    onText?.(text);
  };
  return {
    text: (phase, chunk) => phase === 'text' && tell(text + chunk),
    takeBack: (phase, chars) => phase === 'text' && tell(text.slice(0, text.length - chars)),
    value: () => text,
  };
}

// What a request would cache, as generate builds it; null where generate would refuse it before sending.
export function cacheViewOf(connection: Connection, model: Starred, settings: ModelSettings, messages: ChatMessage[]): CacheView | null {
  const route = connectionRoute(connection, model);
  return route && cacheView(route, { model, messages, settings });
}

// A call already running (its marker): on the server, read from its start, what came while no page read it, then the
// live rest; or a batch, asked about again. Its request is gone, its time to first text unknown, and its duration the
// server's, or for a batch the time until this page read its answer. turn: a reply's reader (Talk), told of each try
// sent again (StreamCall retrying), and whose 멈추기 cancels a batch (GenerateInput batching).
export async function resume({ store, credentials, log }: Caller, { id, parent, value }: Stored<'stream'>, signal: AbortSignal, onText: TextSink, keep?: boolean, turn?: { retrying: () => void; cancel: AbortSignal; waiting?: (stage: BatchStage) => void }): Promise<Reply> {
  let took = 0;
  let tries: number | null = null;
  let protocol = '';
  const who: Logged = { chat: parent!, purpose: value.for.kind, call: value.call };
  const reply = ([outcome, error]: Answered): Reply => logReply(log, who, value.at, true, { ...outcome, ...refusalFields(protocol, outcome, error, value.calibration), call: id, account: null, tries, error, firstTextMs: null, totalMs: took, request: null, response: null, cache: null });
  const route = routeOf(store, callRef(value.call));
  const resolved = 'kind' in route ? null : resolveConnection(route.connection.value);
  if ('kind' in route || !resolved) return reply(failedWith({ kind: 'refused', code: 'model-gone' }));
  const routed = resolveModel(resolved, route.model);
  protocol = routed.endpoint.protocol;
  if ('batch' in value) {
    const batches = batchProvider(routed);
    if (!batches) return reply(failedWith({ kind: 'refused', code: 'unknown-connection-type' }));
    const answered = await waitBatch({ route: routed, model: route.model, batches, credentials, secret: route.connection.value.accounts[0]!.secret, pulse: callLabel(PULSE_ROLE[who.purpose], route.connection.value, route.model.id), signal, cancel: turn?.cancel, streaming: value.streaming, waiting: turn?.waiting, onText, keep }, value.batch, id);
    took = Date.now() - value.at;
    return reply(answered);
  }
  const call: StreamCall = { id, key: value.key, retrying: turn?.retrying };
  const response = await stream(call, null, signal);
  took = call.took ?? 0;
  tries = call.tries ?? null;
  if (!(response instanceof Response)) return reply(response.kind === 'stopped' ? STOPPED : failedWith(response));
  const outcome = await decoded(routed, route.model, response, signal, onText, keep);
  if (outcome.cut === 'repeated') stopStream(call.id);
  took = call.took ?? 0;
  return reply([outcome, outcome.error]);
}

export function receiptOf(call: Stream['call'], answer: Reply): Receipt {
  return {
    id: answer.call,
    calibration: answer.calibration,
    ...call,
    ...(answer.account !== null && { account: answer.account }),
    ...(answer.tries !== null && answer.tries > 1 && { tries: answer.tries }),
    state: answer.state,
    cut: answer.cut,
    error: answer.error && receiptError(answer.error),
    finishReason: answer.finishReason,
    usage: answer.usage,
    cost: answer.cost,
    replyId: answer.replyId,
    firstTextMs: answer.firstTextMs,
    totalMs: answer.totalMs,
    cache: answer.cache?.cache ?? null,
    ...(answer.discount && { discount: answer.discount }),
    ...(answer.pdf && { pdf: answer.pdf }),
    ...(answer.webSearch && { webSearch: answer.webSearch }),
  };
}

// A task's call (a memory record's, a 삽화 scene's) is never settled later, so its receipt keeps no pending cost.
export const unsettled = (receipt: Receipt): Receipt & { cost: Exclude<Receipt['cost'], 'pending'> } => ({ ...receipt, cost: receipt.cost === 'pending' ? null : receipt.cost });

// Field by field, never the error itself: whatever a network error gains must not reach saved chats.
export function receiptError(error: NonNullable<Reply['error']>): ReceiptError {
  switch (error.kind) {
    case 'refused':
    case 'relay':
    case 'app':
      return { kind: error.kind, code: error.code };
    case 'provider':
      return 'status' in error ? { kind: 'provider', status: error.status, detail: error.detail } : { kind: 'provider', detail: error.detail };
    case 'bad-event':
    case 'network':
      return { kind: error.kind, detail: error.detail };
    case 'offline':
    case 'no-token':
      return { kind: error.kind };
    case 'pool':
      return { kind: 'pool', group: error.group };
  }
}
