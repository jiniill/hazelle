import type { AutoJob, EvaluationAsker } from '../../contracts/auto-diagnosis';
import type { CacheComparison, CacheDiagnosis } from '../../model/cache';
import { Runaway } from '../../engine/cbs/evaluate';
import type { DisplayPatch } from '../../engine/display';
import type { RegexScript } from '../../engine/import/types';
import type { Fired } from '../../engine/lorebook/activate';
import type { AgentInput, assembleAgent, assembleIllustration, assembleMascot, assembleMemory, assemblePreread, assembleStatus, assembleTranslation, IllustrationInput, MascotInput, MemoryTaskInput, PrereadInput, PromptInput, RanAway, StatusInput, TranslationInput } from '../../engine/pipeline';
import type { ChatScope, VariableInspection } from '../../engine/render';
import type { ApiFailure } from '../api';
import type { ChatTexts, Counted, DisplayEvaluation, EvaluatedPrompt, EvaluationDown, EvaluationInput, EvaluationJob, EvaluationResult, EvaluationUp, LuaResult, OnboardingPage, ToolState, TrialRead } from './evaluation-core';
import { autoDiagnose, noteStep } from '../diagnostics/auto-diagnosis';
import { noteProblem } from '../diagnostics/diagnostics';
import { changedTail, sameHistory } from './history-delta';
import { Heartbeat, moduleWorker, type Sign } from '../worker';
import workerUrl from './evaluation-worker?worker&url';

export class EvaluationStopped extends Error {}
export class EvaluationFailed extends Error {}
// Stuck means one started job exceeded STUCK_MS without progress, or a passive job was gated by that verdict, which
// is Refused. regex records whether retrying without bot regex may recover.
export class EvaluationStuck extends EvaluationFailed {
  constructor(message: string, readonly regex: boolean) {
    super(message);
  }
}
export class EvaluationRefused extends EvaluationStuck {
  constructor() {
    super('refused under a verdict', false);
  }
}

export function evaluationFailure(error: unknown): ApiFailure {
  if (error instanceof EvaluationStopped) return { ok: false, error: 'stopped' };
  if (error instanceof EvaluationStuck) return { ok: false, error: 'bot-stuck' };
  if (error instanceof EvaluationFailed) return { ok: false, error: 'evaluation-unavailable' };
  throw error;
}

export const evaluatingTask = <T>(work: Promise<T>): Promise<T | { kind: 'stopped' } | { kind: 'unsaved'; failure: ApiFailure }> =>
  work.catch((error: unknown) => {
    const failure = evaluationFailure(error);
    return failure.error === 'stopped' ? { kind: 'stopped' as const } : { kind: 'unsaved' as const, failure };
  });

// STUCK_MS bounds a unit (one regex script over a message, a lorebook entry's scan, a count), not a whole long-chat
// pass (engine/progress).
// Before started/tokenizer load, use LOAD_MS only for a worker that cannot answer.
const STUCK_MS = 3_000;
const LOAD_MS = 20_000;
// Give the completed screen a paint before prefetching; a requested count loads immediately, without this delay.
const WARM_MS = 250;
// A job that ran this long and ended is told to 자동 진단, as one that went silent is.
const SLOW_MS = 2_000;
const SLOWEST = 3;

// What a verdict on a job's chat (ChatProjections.verdict) does to it: a display runs without the bot's regex, a
// passive job is refused before it is posted, and a press runs as asked.
const GATES = {
  projection: 'display',
  screen: 'display',
  headless: 'display',
  forecast: 'passive',
  'cache-diagnosis': 'passive',
  memory: 'passive',
  view: 'passive',
  'auto-translation': 'passive',
  'auto-illustration': 'passive',
  mascot: 'passive',
  // 상태 written after a reply, on its own as the mascot's line is; 상태 다시 쓰기 is the user's press.
  status: 'passive',
  rewrite: 'press',
  // A post agent's, which runs on its own after a reply; a pre agent's runs within the send.
  polish: 'passive',
  agent: 'press',
  send: 'press',
  translation: 'press',
  illustration: 'press',
  lore: 'press',
  tool: 'press',
  export: 'press',
  carry: 'press',
  trial: 'press',
  onboarding: 'press',
} as const satisfies Record<EvaluationAsker, 'display' | 'passive' | 'press'>;
type Asker = keyof typeof GATES;
// One job per caller/chat lane: replacement cancels the prior job. Retain history for changed-tail transport.
export type Lane<A extends Asker = Asker> = { asker: A; chat: string; tool?: string };
export type Verdicts = { verdict(chat: string): boolean; judged(chat: string): void };

type LooseJob =
  | { kind: 'patch'; owner: string; revision: number; generation: number; items: LuaResult[] }
  | { kind: 'count'; texts: string[] }
  | { kind: 'sample'; script: Omit<RegexScript, 'id'>; text: string };
type Work = { key: string; on: Lane | null; scope: ChatScope | null; regex: boolean; job: EvaluationJob | LooseJob; resolve: (result: EvaluationResult) => void; reject: (error: Error) => void; stop: () => void; signal?: AbortSignal };

// What a worker is posted for a work: a chat's as the tail past the history the worker holds of its lane.
function inputOf({ key, scope, job }: Work, held: ChatScope['messages']): EvaluationInput {
  if (job.kind === 'patch') return { lane: job.owner, patch: { revision: job.revision, generation: job.generation, items: job.items } };
  if (job.kind === 'count') return { lane: key, count: job.texts };
  if (job.kind === 'sample') return { lane: key, sample: { script: job.script, text: job.text } };
  const { messages, ...basis } = scope!;
  return { lane: key, scope: basis, history: changedTail(held, messages, sameHistory), job };
}

const keyOf = ({ asker, chat, tool }: Lane) => `${asker}:${chat}${tool === undefined ? '' : `:${tool}`}`;
const bare = (scope: ChatScope): ChatScope => ({ ...scope, packs: scope.packs.map((pack) => ({ ...pack, regex: [] })) });
// started: when its pass began, null before. signs: the signs of life it has posted, signed: when the last came, and
// what they told (worker Sign): the units begun, the last one named, the slowest that ended.
type Active = { id: number; work: Work; started: number | null; signs: number; signed: number; units: number; unit: AutoJob['unit']; slow: AutoJob['slow']; spent: AutoJob['spent']; discarded?: true; recheck?: { dense?: number } };
const begun = (id: number, work: Work): Active => ({ id, work, started: null, signs: 0, signed: 0, units: 0, unit: null, slow: [], spent: [] });

// 자동 진단's read of a job that went silent or ran long: its sizes and closed words, nothing a chat or a bot wrote or is named.
const jobFacts = ({ work: { on, scope, regex }, started, signs, signed, units, unit, slow, spent }: Active, jobs: number, waiting: number, now: number): AutoJob => ({
  asker: on?.asker ?? null,
  regex,
  scope: scope && {
    regex: scope.packs.reduce((sum, pack) => sum + pack.regex.length, 0),
    messages: scope.messages.length,
    chars: scope.messages.reduce((sum, { text }) => sum + text.length, 0),
    longest: scope.messages.reduce((most, { text }) => Math.max(most, text.length), 0),
    lore: scope.lore.length,
    packs: scope.packs.length,
    assets: scope.assets.length,
    variables: scope.variables.length,
  },
  waiting,
  jobs,
  ran: now - started!,
  signs,
  units,
  unit,
  quiet: now - signed,
  slow,
  spent,
});

export class Evaluation {
  private worker: Worker | null = null;
  private warming: ReturnType<typeof setTimeout> | null = null;
  private warmed: Worker | null = null;
  // answered: the jobs this worker has answered.
  private active: Active | null = null;
  private answered = 0;
  private readonly waiting = new Map<string, Work>();
  private readonly histories = new Map<string, ChatScope['messages']>();
  private readonly heart = new Heartbeat(() => this.worker?.postMessage({ ping: true } satisfies EvaluationDown), () => this.silent());
  // The job a verdict came from, run again to name its unit (name), and the worker that runs it.
  private named: Active | null = null;
  private namer: Worker | null = null;
  private readonly naming = new Heartbeat(() => this.namer?.postMessage({ ping: true } satisfies EvaluationDown), () => this.unname(true));
  private ids = 0;
  private closed = false;

  constructor(private readonly verdicts: Verdicts) {}

  display(lane: Lane<'projection' | 'screen' | 'headless'>, scope: ChatScope, take: ReadonlySet<number>, signal?: AbortSignal, lua?: Extract<EvaluationJob, { kind: 'display' }>['lua']): Promise<DisplayEvaluation> {
    return this.run(keyOf(lane), lane, scope, { kind: 'display', take, ...(lua && { lua }) }, signal) as Promise<DisplayEvaluation>;
  }

  patch(lane: Lane<'screen'>, revision: number, generation: number, items: LuaResult[], signal?: AbortSignal): Promise<DisplayPatch | null> {
    return this.run(`patch:${keyOf(lane)}`, lane, null, { kind: 'patch', owner: keyOf(lane), revision, generation, items }, signal) as Promise<DisplayPatch | null>;
  }

  prompt(lane: Lane<'send' | 'forecast' | 'memory' | 'view'>, input: Omit<PromptInput, 'countTokens'>, signal?: AbortSignal): Promise<EvaluatedPrompt> {
    const { scope, ...rest } = input;
    return this.run(keyOf(lane), lane, scope, { kind: 'prompt', input: rest }, signal) as Promise<EvaluatedPrompt>;
  }

  cacheDiagnosis(chat: string, scope: ChatScope, input: CacheComparison, signal?: AbortSignal): Promise<CacheDiagnosis> {
    return this.once('cache-diagnosis', { asker: 'cache-diagnosis', chat }, scope, { kind: 'cache-diagnosis', input }, signal) as Promise<CacheDiagnosis>;
  }

  rewrite(lane: Lane<'send'>, scope: ChatScope, input: Omit<Extract<EvaluationJob, { kind: 'rewrite' }>, 'kind'>, signal?: AbortSignal): Promise<EvaluatedPrompt> {
    return this.run(keyOf(lane), lane, scope, { kind: 'rewrite', ...input }, signal) as Promise<EvaluatedPrompt>;
  }

  // On the send's own lane, after its rewrite: the worker holds the turn's history already.
  preread(lane: Lane<'send'>, input: Omit<PrereadInput, 'countTokens'>, signal?: AbortSignal): Promise<Counted<ReturnType<typeof assemblePreread>>> {
    const { scope, ...rest } = input;
    return this.run(keyOf(lane), lane, scope, { kind: 'preread', input: rest }, signal) as Promise<Counted<ReturnType<typeof assemblePreread>>>;
  }

  memory(lane: Lane<'memory'>, input: Omit<MemoryTaskInput, 'countTokens'>): Promise<Counted<ReturnType<typeof assembleMemory>>> {
    const { scope, ...rest } = input;
    return this.run(keyOf(lane), lane, scope, { kind: 'memory', input: rest }) as Promise<Counted<ReturnType<typeof assembleMemory>>>;
  }

  read(lane: Lane<'memory' | 'view' | 'carry'>, scope: ChatScope, memory: Extract<EvaluationJob, { kind: 'read' }>['memory'], signal?: AbortSignal): Promise<Counted<ChatTexts>> {
    return this.run(keyOf(lane), lane, scope, { kind: 'read', memory }, signal) as Promise<Counted<ChatTexts>>;
  }

  state(lane: Lane<'tool' | 'export' | 'carry'>, scope: ChatScope, prefix: string, signal?: AbortSignal): Promise<ToolState | RanAway> {
    return this.run(keyOf(lane), lane, scope, { kind: 'state', prefix }, signal) as Promise<ToolState | RanAway>;
  }

  variables(lane: Lane<'view' | 'trial'>, scope: ChatScope, prefix: string, signal?: AbortSignal): Promise<VariableInspection> {
    return this.run(keyOf(lane), lane, scope, { kind: 'variables', prefix }, signal) as Promise<VariableInspection>;
  }

  // A draft read after the chat (시험해 보기), on a lane of its own so it never stops 점검's.
  text(lane: Lane<'trial'>, scope: ChatScope, text: string, language: string | null, signal?: AbortSignal): Promise<TrialRead | RanAway> {
    return this.run(keyOf(lane), lane, scope, { kind: 'text', text, language }, signal) as Promise<TrialRead | RanAway>;
  }

  // A new chat's 시작 전 설문 page, read with the chat's start.
  onboarding(lane: Lane<'onboarding'>, scope: ChatScope, html: string, signal?: AbortSignal): Promise<OnboardingPage> {
    return this.run(keyOf(lane), lane, scope, { kind: 'onboarding', html }, signal) as Promise<OnboardingPage>;
  }

  // A tool's (Hazelle.Chat.cbs), beside its other reads on its lane, which this never replaces.
  toolText(lane: Lane<'tool'>, scope: ChatScope, text: string, signal?: AbortSignal): Promise<TrialRead | RanAway> {
    return this.once('tool', lane, scope, { kind: 'text', text, language: null }, signal) as Promise<TrialRead | RanAway>;
  }

  // A translation's, and a bot's lorebook read, may run beside others of the same chat: each has a lane of its own,
  // forgotten once it answers.
  translation(lane: Lane<'translation' | 'auto-translation'> | null, input: Omit<TranslationInput, 'countTokens'>, signal?: AbortSignal): Promise<Counted<ReturnType<typeof assembleTranslation>>> {
    const { scope, ...rest } = input;
    return this.once(lane?.asker ?? 'translation', lane, scope, { kind: 'translation', input: rest }, signal) as Promise<Counted<ReturnType<typeof assembleTranslation>>>;
  }

  // Each its own lane, as a translation's: several messages' scenes may be written at once.
  illustration(lane: Lane<'illustration' | 'auto-illustration'>, input: Omit<IllustrationInput, 'countTokens'>, signal?: AbortSignal): Promise<Counted<ReturnType<typeof assembleIllustration>>> {
    const { scope, ...rest } = input;
    return this.once(lane.asker, lane, scope, { kind: 'illustration', input: rest }, signal) as Promise<Counted<ReturnType<typeof assembleIllustration>>>;
  }

  // Each its own lane, as a mascot's.
  status(lane: Lane<'status' | 'rewrite'>, input: Omit<StatusInput, 'countTokens'>, signal?: AbortSignal): Promise<Counted<ReturnType<typeof assembleStatus>>> {
    const { scope, ...rest } = input;
    return this.once(lane.asker, lane, scope, { kind: 'status', input: rest }, signal) as Promise<Counted<ReturnType<typeof assembleStatus>>>;
  }

  // Each its own lane, as an illustration's.
  mascot(lane: Lane<'mascot'>, input: Omit<MascotInput, 'countTokens'>, signal?: AbortSignal): Promise<Counted<ReturnType<typeof assembleMascot>>> {
    const { scope, ...rest } = input;
    return this.once(lane.asker, lane, scope, { kind: 'mascot', input: rest }, signal) as Promise<Counted<ReturnType<typeof assembleMascot>>>;
  }

  // Each its own lane, as a translation's: a turn's pre agents run at once.
  agent(lane: Lane<'agent' | 'polish'>, input: Omit<AgentInput, 'countTokens'>, signal?: AbortSignal): Promise<Counted<ReturnType<typeof assembleAgent>>> {
    const { scope, ...rest } = input;
    return this.once(lane.asker, lane, scope, { kind: 'agent', input: rest }, signal) as Promise<Counted<ReturnType<typeof assembleAgent>>>;
  }

  lore(lane: Lane<'lore'>, scope: ChatScope, seed: string, limit: number): Promise<Counted<{ role: 'system' | 'user' | 'assistant'; text: string }[] | RanAway>> {
    return this.once(lane.asker, lane, scope, { kind: 'lore', seed, limit }) as Promise<Counted<{ role: 'system' | 'user' | 'assistant'; text: string }[] | RanAway>>;
  }

  fired(lane: Lane<'lore'>, scope: ChatScope, seed: string): Promise<Counted<Fired[] | RanAway>> {
    return this.once(lane.asker, lane, scope, { kind: 'fired', seed }) as Promise<Counted<Fired[] | RanAway>>;
  }

  count(texts: string[]): Promise<Counted<number[]>> {
    return this.run(`count:${++this.ids}`, null, null, { kind: 'count', texts }) as Promise<Counted<number[]>>;
  }

  sample(key: string, script: Omit<RegexScript, 'id'>, text: string, signal?: AbortSignal): Promise<string> {
    return (this.run(key, null, null, { kind: 'sample', script, text }, signal) as Promise<{ sampled: string }>).then(({ sampled }) => sampled);
  }

  // Fetch the display engine alongside a chat's encrypted history. Tokenization can wait until after display.
  prepareDisplay() {
    if (this.closed || this.worker) return;
    try { this.open(); }
    catch { /* Dispatch retries and reports failures when there is a job to answer. */ }
  }

  warm() {
    const worker = this.worker;
    if (this.closed || !worker || this.warmed === worker || this.warming !== null) return;
    this.warming = setTimeout(() => {
      this.warming = null;
      if (this.worker !== worker) return;
      this.warmed = worker;
      worker.postMessage({ warm: true } satisfies EvaluationDown);
    }, WARM_MS);
  }

  forget(lane: Lane) {
    this.drop(keyOf(lane));
  }

  close() {
    this.closed = true;
    this.unname(false);
    this.end(new EvaluationStopped());
  }

  private discard(key: string) {
    if (this.active?.work.key !== key) return;
    this.active.discarded = true;
    this.active.work.stop();
    this.active.work.reject(new EvaluationStopped());
  }

  private drop(owner: string) {
    for (const key of [owner, `patch:${owner}`]) {
      const waiting = this.waiting.get(key);
      if (waiting) { this.waiting.delete(key); waiting.stop(); waiting.reject(new EvaluationStopped()); }
      this.discard(key);
      this.histories.delete(key);
    }
    this.worker?.postMessage({ forget: owner } satisfies EvaluationDown);
  }

  private once(asker: Asker, on: Work['on'], scope: ChatScope, job: EvaluationJob, signal?: AbortSignal): Promise<EvaluationResult> {
    const key = `${asker}:${++this.ids}`;
    return this.run(key, on, scope, job, signal).finally(() => this.drop(key));
  }

  private run(key: string, on: Work['on'], scope: ChatScope | null, job: Work['job'], signal?: AbortSignal): Promise<EvaluationResult> {
    return new Promise((resolve, reject) => {
      if (this.closed || signal?.aborted) return reject(new EvaluationStopped());
      this.discard(key);
      const old = this.waiting.get(key);
      if (old) { old.stop(); old.reject(new EvaluationStopped()); }
      const abort = () => {
        if (this.waiting.get(key) === work) this.waiting.delete(key);
        reject(new EvaluationStopped());
      };
      const work: Work = { key, on, scope, regex: true, job, resolve, reject, signal, stop: () => signal?.removeEventListener('abort', abort) };
      signal?.addEventListener('abort', abort, { once: true });
      this.waiting.set(key, work);
      this.dispatch();
    });
  }

  private open(): Worker {
    if (this.worker) return this.worker;
    const worker = moduleWorker(workerUrl);
    worker.onmessage = ({ data }: MessageEvent<EvaluationUp>) => { if (this.worker === worker) this.receive(data); };
    worker.onerror = worker.onmessageerror = () => { if (this.worker === worker) this.end(new EvaluationFailed('Evaluation worker failed')); };
    this.worker = worker;
    this.answered = 0;
    return worker;
  }

  private dispatch() {
    // Cancelling an executing synchronous pass cannot preempt it; keep its slot until the worker answers.
    if (this.active || this.closed) return;
    const work = this.next();
    if (!work) return this.heart.rest();
    this.post(work);
  }

  private post(work: Work, recheck?: Active['recheck']) {
    const id = ++this.ids;
    this.active = begun(id, work);
    this.active.recheck = recheck;
    try {
      const worker = this.open();
      const input = inputOf(work, this.histories.get(work.key) ?? []);
      if (work.scope) this.histories.set(work.key, work.scope.messages);
      // Before posting: a worker in this realm (tests) may say it started before postMessage returns.
      this.heart.start(LOAD_MS);
      worker.postMessage({ id, input, ...recheck } satisfies EvaluationDown);
    } catch (error) { this.end(new EvaluationFailed(String(error))); }
  }

  // The verdict is read as a job is posted, not as it is asked for, so one queued before its chat was judged is held
  // to it too.
  private next(): Work | undefined {
    for (;;) {
      const work = [...this.waiting.values()].find((work) => work.key.startsWith('send:')) ?? this.waiting.values().next().value;
      if (!work) return undefined;
      this.waiting.delete(work.key);
      if (!work.on || !this.verdicts.verdict(work.on.chat)) return work;
      const gate = GATES[work.on.asker];
      if (gate === 'press') return work;
      if (gate === 'display') return work.scope ? { ...work, scope: bare(work.scope), regex: false } : work;
      work.stop();
      work.reject(new EvaluationRefused());
    }
  }

  private receive(data: EvaluationUp) {
    if ('progress' in data && this.active) this.signed(this.active, data.progress);
    if ('pong' in data || 'progress' in data) return this.heart.answered();
    if ('trouble' in data) {
      noteStep('worker-trouble');
      autoDiagnose({ event: 'worker-trouble' });
      return noteProblem(data.trouble);
    }
    if ('probed' in data) return;
    const active = this.active;
    if ('started' in data) {
      if (active?.id !== data.started) return;
      active.started = active.signed = Date.now();
      this.heart.answered();
      this.heart.start(STUCK_MS);
      return;
    }
    if (!active || data.id !== active.id) return;
    this.active = null;
    active.work.stop();
    if (active.recheck?.dense !== undefined) {
      if ('result' in data && active.started !== null) this.report('evaluation-named', active);
    } else if (active.started !== null && Date.now() - active.started >= SLOW_MS) this.report('evaluation-slow', active);
    this.answered++;
    if ('error' in data) active.work.reject(new EvaluationFailed(data.error));
    else {
      // Structured cloning preserves Error but not a custom prototype; callers classify the engine's Runaway.
      if (data.result && 'stopped' in data.result && data.result.stopped) data.result.stopped = new Runaway();
      if (data.result && 'display' in data.result && data.result.display.stopped) data.result.display.stopped = new Runaway();
      active.work.resolve(data.result);
    }
    this.dispatch();
  }

  private signed(active: Active, { unit, ended, slow, spent }: Sign) {
    active.signs++;
    active.spent = spent;
    active.signed = Date.now();
    active.units += ended;
    active.unit = unit;
    if (slow) active.slow = [...active.slow, slow].sort((a, b) => b.ms - a.ms).slice(0, SLOWEST);
  }

  // One report for a chat's asker with the regex and one without it, so a verdict's rerun that stalls too is seen.
  private report(event: 'evaluation-stuck' | 'evaluation-slow' | 'evaluation-named', active: Active, jobs = this.answered, waiting = this.waiting.size) {
    const { on, job, regex } = active.work;
    const facts = jobFacts(active, jobs, waiting, Date.now());
    noteStep(event, facts.ran);
    return autoDiagnose({ event, detail: job.kind, job: { id: [on?.chat, on?.asker, regex].join(':'), facts } });
  }

  // A started job held the worker. Resolve its verdict before dispatching the queue on a fresh worker.
  private silent() {
    const active = this.active;
    if (!active || active.started === null) return this.end(new EvaluationFailed('Evaluation worker stuck'));
    const { work, recheck, unit } = active;
    const { on, regex } = work;
    const told = !recheck && this.report('evaluation-stuck', active);
    if (recheck?.dense !== undefined) this.report('evaluation-named', active);
    this.retire();
    if (active.discarded || work.signal?.aborted) return this.dispatch();
    // One fresh pass before a display can block memory or put a verdict in a shared summary. Keep the
    // original promise and the worker that answers it (later Lua patches need that exact display).
    if (!recheck && regex && work.job.kind === 'display' && work.scope?.messages.length) {
      return this.post(work, told && typeof unit?.message === 'number' ? { dense: unit.message } : {});
    }
    work.stop();
    work.reject(new EvaluationStuck('Evaluation worker stuck', regex));
    if (on) this.verdicts.judged(on.chat);
    if (told) this.name(active);
    this.dispatch();
  }

  // Displays sign every unit from the last named message on their own recheck. For other reported stalls
  // one independent diagnostic worker can do so, provided the job named a message.
  private name({ id, work, unit }: Active) {
    if (this.named || !work.scope || typeof unit?.message !== 'number') return;
    const active = begun(id, work);
    this.named = active;
    const worker = (this.namer = moduleWorker(workerUrl));
    worker.onmessage = ({ data }: MessageEvent<EvaluationUp>) => {
      if ('progress' in data) this.signed(active, data.progress);
      if ('pong' in data || 'progress' in data) return this.naming.answered();
      if ('started' in data) {
        active.started = active.signed = Date.now();
        this.naming.answered();
        return this.naming.start(STUCK_MS);
      }
      if ('id' in data) this.unname('result' in data);
    };
    worker.onerror = worker.onmessageerror = () => this.unname(false);
    this.naming.start(LOAD_MS);
    worker.postMessage({ id, input: inputOf(work, []), dense: unit.message } satisfies EvaluationDown);
  }

  private unname(tell: boolean) {
    const named = this.named;
    this.namer?.terminate();
    this.namer = null;
    this.naming.rest();
    this.named = null;
    if (tell && named && named.started !== null) this.report('evaluation-named', named, 0, 0);
  }

  private retire() {
    this.worker?.terminate();
    this.worker = null;
    this.cancelWarm();
    this.heart.rest();
    this.active = null;
    this.histories.clear();
  }

  private end(error: Error) {
    const work = [...this.waiting.values(), ...(this.active ? [this.active.work] : [])];
    this.retire();
    this.waiting.clear();
    for (const each of work) { each.stop(); each.reject(error); }
  }

  private cancelWarm() {
    if (this.warming !== null) clearTimeout(this.warming);
    this.warming = null;
    this.warmed = null;
  }
}
