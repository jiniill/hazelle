import type { CacheComparison } from '../../model/cache';
import { afterEach, expect, it, vi } from 'vitest';
import { display } from '../../engine/display';
import type { ChatScope } from '../../engine/render';
import { holdDiagnosis } from '../diagnostics/auto-diagnosis';
import { Evaluation, EvaluationFailed, EvaluationRefused, EvaluationStopped, EvaluationStuck, type Verdicts } from './evaluation';
import { Evaluator, type EvaluationDown, type EvaluationUp } from './evaluation-core';
import type { Sign } from '../worker';
import { changedTail, sameHistory } from './history-delta';
import { stubBrowser, stubPage } from '../testing';

const scope: ChatScope = { card: null, cast: [], packs: [], persona: null, prompt: null, promptOut: false, note: null, status: { definitions: [], state: {} }, lore: [], loreFolders: {}, loreScan: { scanDepth: 5, tokenBudget: 800, recursive: true, fullWordMatching: false }, messages: [], variables: [], greeting: null, toggles: new Map(), model: null, axModel: null, clock: { now: 0, timeZone: 'UTC' }, assets: [], inlays: [], textfiles: [], modules: [], faces: { char: null, user: null }, screen: null, pick: '' };
const message = (id: string, text: string) => ({ id, message: id, seed: id, role: 'user' as const, text, time: 0 });
const SPENT: Sign['spent'] = [{ kind: 'regex', stage: 'display', units: 1, ms: 400 }];
const SIGN: Sign = { unit: { kind: 'regex', stage: 'display', message: 0, script: 0, chars: 10 }, ended: 1, slow: null, spent: SPENT };
const SLOW = { ...SIGN.unit!, script: 7, ms: 400 };
const none: Verdicts = { verdict: () => false, judged: () => {} };
const screen = (chat = 'c') => ({ asker: 'screen', chat }) as const;

type Fake = { posted: EvaluationDown[]; ended: boolean; receive(data: EvaluationUp): void };
function fakeWorkers(log: string[] = []) {
  const workers: Fake[] = [];
  vi.stubGlobal('Worker', class implements Fake {
    onmessage: ((event: { data: EvaluationUp }) => void) | null = null;
    posted: EvaluationDown[] = [];
    ended = false;
    constructor() { workers.push(this); }
    postMessage(data: EvaluationDown) {
      this.posted.push(data);
      if ('input' in data) log.push(`posted ${data.input.lane}`);
    }
    terminate() { this.ended = true; }
    receive(data: EvaluationUp) { this.onmessage?.({ data }); }
  });
  const jobs = (worker: Fake) => worker.posted.flatMap((data) => 'input' in data ? [data] : []);
  return { workers, jobs };
}

afterEach(() => {
  holdDiagnosis(false);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('prepares one idle worker while history opens and uses it for the first display', async () => {
  const { workers, jobs } = fakeWorkers();
  const evaluation = new Evaluation(none);
  evaluation.prepareDisplay();
  evaluation.prepareDisplay();
  expect(workers).toHaveLength(1);
  const worker = workers[0]!;
  expect(worker.posted).toEqual([]);
  const showing = evaluation.display(screen(), scope, new Set());
  const job = jobs(worker)[0]!;
  worker.receive({ id: job.id, result: await new Evaluator().run(job.input, () => {}) });
  await showing;
  evaluation.close();
  evaluation.prepareDisplay();
  expect(worker.ended).toBe(true);
  expect(workers).toHaveLength(1);
});

it('retries a failed worker start when there is a display to evaluate', async () => {
  const evaluation = new Evaluation(none);
  vi.stubGlobal('Worker', class { constructor() { throw new Error('unavailable'); } });
  evaluation.prepareDisplay();
  const { workers, jobs } = fakeWorkers();
  const showing = evaluation.display(screen(), scope, new Set());
  const worker = workers[0]!;
  const job = jobs(worker)[0]!;
  worker.receive({ id: job.id, result: await new Evaluator().run(job.input, () => {}) });
  await showing;
  evaluation.close();
});

it('defers tokenizer warming until a worker exists, warms once, and cancels on close', async () => {
  vi.useFakeTimers();
  const { workers, jobs } = fakeWorkers();
  const evaluation = new Evaluation(none);
  evaluation.warm();
  expect(workers).toHaveLength(0);
  const showing = evaluation.display(screen(), scope, new Set());
  const worker = workers[0]!;
  const job = jobs(worker)[0]!;
  worker.receive({ id: job.id, result: await new Evaluator().run(job.input, () => {}) });
  await showing;
  evaluation.warm();
  evaluation.warm();
  expect(worker.posted.filter((message) => 'warm' in message)).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(250);
  evaluation.warm();
  await vi.advanceTimersByTimeAsync(250);
  expect(worker.posted.filter((message) => 'warm' in message)).toHaveLength(1);
  evaluation.close();

  const abandoned = new Evaluation(none);
  const waiting = expect(abandoned.display(screen(), scope, new Set())).rejects.toBeInstanceOf(EvaluationStopped);
  abandoned.warm();
  abandoned.close();
  await waiting;
  await vi.advanceTimersByTimeAsync(250);
  expect(workers[1]!.posted.some((message) => 'warm' in message)).toBe(false);
});

it('replays old tail reads and forward variables after a history delta, and matches the engine', async () => {
  const evaluation = new Evaluation(none);
  const first = { ...scope, messages: [message('old', '{{setvar::hp::7}}tail={{lastmessage}}'), message('tail', '{{getvar::hp}} old')] };
  expect((await evaluation.display(screen(), first, new Set())).display).toEqual(display(first));
  const next = { ...first, messages: [first.messages[0]!, message('tail', '{{getvar::hp}} new')] };
  const result = await evaluation.display(screen(), next, new Set());
  expect(result.display).toEqual(display(next));
  expect(result.display.texts).toEqual(['tail=7 new', '7 new']);
  evaluation.close();
});

it('reads a draft after the chat, with the variables its messages leave', async () => {
  const evaluation = new Evaluation(none);
  const chat = { ...scope, variables: [['a', '1']], messages: [message('m', '{{setvar::a::2}}')] } satisfies ChatScope;
  expect(await evaluation.text({ asker: 'trial', chat: 'c' }, chat, 'a={{getvar::a}}', null)).toEqual({ read: 'a=2', steps: [{ at: 2, end: 15, depth: 0, result: '2', variable: 'a' }], omitted: 0 });
  evaluation.close();
});

it('runs a regex sample in the worker, as the engine would on the screen', async () => {
  const evaluation = new Evaluation(none);
  const script = { name: '', find: 'cat', replace: 'dog', stage: 'display' as const, flags: null, off: true as const };
  expect(await evaluation.sample('sample:a', script, 'a cat')).toBe('a dog');
  evaluation.close();
});

it('coalesces queued revisions, settles cancellations and retains the active slot until its reply', async () => {
  const { workers, jobs } = fakeWorkers();
  const engine = new Evaluator();
  const evaluation = new Evaluation(none);
  const stop = new AbortController();
  const first = evaluation.display(screen(), { ...scope, messages: [message('a', 'first')] }, new Set(), stop.signal);
  const cancelled = expect(first).rejects.toBeInstanceOf(EvaluationStopped);
  stop.abort();
  await cancelled;
  const old = evaluation.display(screen(), { ...scope, messages: [message('a', 'obsolete')] }, new Set());
  const obsolete = expect(old).rejects.toBeInstanceOf(EvaluationStopped);
  const latest = evaluation.display(screen(), { ...scope, messages: [message('a', 'latest')] }, new Set());
  await obsolete;
  const requests = () => jobs(workers[0]!);
  expect(requests()).toHaveLength(1);
  workers[0]!.receive({ id: requests()[0]!.id, result: await engine.run(requests()[0]!.input, () => {}) });
  expect(requests()).toHaveLength(2);
  workers[0]!.receive({ id: requests()[1]!.id, result: await engine.run(requests()[1]!.input, () => {}) });
  expect((await latest).display.texts).toEqual(['latest']);
  const closing = evaluation.display(screen(), scope, new Set());
  const closed = expect(closing).rejects.toBeInstanceOf(EvaluationStopped);
  evaluation.close();
  await closed;
});

it('does not let an older Lua patch cancel a newer whole-input revision', async () => {
  const evaluation = new Evaluation(none);
  const first = await evaluation.display(screen(), { ...scope, messages: [message('a', 'one')] }, new Set(), undefined, { revision: 1, generation: 1, waits: true });
  const item = first.work!.items[0]!;
  const next = evaluation.display(screen(), { ...scope, messages: [message('a', 'two')] }, new Set(), undefined, { revision: 2, generation: 2, waits: true });
  const old = evaluation.patch(screen(), 1, 1, [{ version: 'a', text: item.text, stamp: item.stamp, shown: 'obsolete', wrote: [] }]);
  expect((await next).display.texts).toEqual(['']);
  expect(await old).toBeNull();
  evaluation.close();
});

it('ends a worker that cannot answer before its job starts, failing every job and judging no chat', async () => {
  vi.useFakeTimers();
  const { workers } = fakeWorkers();
  const judged = vi.fn();
  const evaluation = new Evaluation({ verdict: () => false, judged });
  const loading = expect(evaluation.display(screen(), scope, new Set())).rejects.toBeInstanceOf(EvaluationFailed);
  const queued = expect(evaluation.display(screen('d'), scope, new Set())).rejects.toBeInstanceOf(EvaluationFailed);
  await vi.advanceTimersByTimeAsync(19_000);
  expect(workers[0]!.ended).toBe(false);
  await vi.advanceTimersByTimeAsync(6_000);
  await loading;
  await queued;
  expect(workers[0]!.ended).toBe(true);
  expect(judged).not.toHaveBeenCalled();
  evaluation.close();
});

it('keeps a started job alive while it gives signs of life, and through a beat that came late', async () => {
  vi.useFakeTimers();
  const { workers, jobs } = fakeWorkers();
  const evaluation = new Evaluation(none);
  const running = evaluation.display(screen(), scope, new Set());
  const worker = workers[0]!;
  const { id } = jobs(worker)[0]!;
  worker.receive({ started: id });
  for (let second = 0; second < 6; second++) {
    await vi.advanceTimersByTimeAsync(1_000);
    worker.receive({ progress: SIGN });
  }
  await vi.advanceTimersByTimeAsync(1_000);
  // The page held for five seconds: the answer to the ping it sent waits behind that, so it pings again, not judges.
  vi.setSystemTime(Date.now() + 5_000);
  await vi.advanceTimersByTimeAsync(1_000);
  worker.receive({ pong: true });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(worker.ended).toBe(false);
  worker.receive({ id, result: await new Evaluator().run(jobs(worker)[0]!.input, () => {}) });
  expect((await running).display.texts).toEqual([]);
  evaluation.close();
});

it('kills only a started job that goes silent, judges its chat before the next is posted, and goes on afresh', async () => {
  vi.useFakeTimers();
  const log: string[] = [];
  const { workers, jobs } = fakeWorkers(log);
  const engine = new Evaluator();
  const evaluation = new Evaluation({ verdict: () => false, judged: (chat) => log.push(`judged ${chat}`) });
  const messages = [message('a', 'one'), message('b', 'two')];
  const before = evaluation.display(screen('d'), { ...scope, messages }, new Set());
  const old = workers[0]!;
  old.receive({ id: jobs(old)[0]!.id, result: await engine.run(jobs(old)[0]!.input, () => {}) });
  await before;
  const stuck = expect(evaluation.display({ asker: 'projection', chat: 'c' }, scope, new Set())).rejects.toMatchObject({ constructor: EvaluationStuck, regex: true });
  old.receive({ started: jobs(old)[1]!.id });
  const next = { ...scope, messages: [...messages, message('c', 'three')] };
  const waiting = evaluation.display(screen('d'), next, new Set());
  await vi.advanceTimersByTimeAsync(5_000);
  await stuck;
  expect(old.ended).toBe(true);
  expect(log.slice(-2)).toEqual(['judged c', 'posted screen:d']);
  const fresh = workers[1]!;
  const job = jobs(fresh)[0]!;
  expect('history' in job.input && job.input.history).toEqual(changedTail([], next.messages, sameHistory));
  // Timed from its own start, not from the ping the killed job left unanswered.
  await vi.advanceTimersByTimeAsync(17_000);
  expect(fresh.ended).toBe(false);
  fresh.receive({ started: job.id });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(fresh.ended).toBe(false);
  fresh.receive({ id: job.id, result: await new Evaluator().run(job.input, () => {}) });
  expect((await waiting).display.texts).toEqual(['one', 'two', 'three']);
  evaluation.close();
});

it('judges a started job that goes silent in a hidden tab, whose every beat comes late', async () => {
  vi.useFakeTimers();
  stubPage('hidden');
  const { workers, jobs } = fakeWorkers();
  const evaluation = new Evaluation(none);
  const running = expect(evaluation.display(screen(), scope, new Set())).rejects.toBeInstanceOf(EvaluationStuck);
  const worker = workers[0]!;
  worker.receive({ started: jobs(worker)[0]!.id });
  await vi.advanceTimersByTimeAsync(1_000);
  vi.setSystemTime(Date.now() + 60_000);
  await vi.advanceTimersByTimeAsync(1_000);
  await running;
  expect(worker.ended).toBe(true);
  evaluation.close();
});

it('asks again on resume, not blaming a worker the page froze with it', async () => {
  vi.useFakeTimers();
  const page = stubPage('hidden');
  const { workers, jobs } = fakeWorkers();
  const evaluation = new Evaluation(none);
  const running = evaluation.display(screen(), scope, new Set());
  const worker = workers[0]!;
  const { id } = jobs(worker)[0]!;
  worker.receive({ started: id });
  await vi.advanceTimersByTimeAsync(1_000);
  vi.setSystemTime(Date.now() + 30_000);
  page.dispatchEvent(new Event('resume'));
  await vi.advanceTimersByTimeAsync(1_000);
  worker.receive({ pong: true });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(worker.ended).toBe(false);
  worker.receive({ id, result: await new Evaluator().run(jobs(worker)[0]!.input, () => {}) });
  expect((await running).display.texts).toEqual([]);
  evaluation.close();
});

it('says a display that went silent without the regex ran without it', async () => {
  vi.useFakeTimers();
  const { workers, jobs } = fakeWorkers();
  const evaluation = new Evaluation({ verdict: () => true, judged: () => {} });
  const running = expect(evaluation.display({ asker: 'projection', chat: 'c' }, scope, new Set())).rejects.toMatchObject({ constructor: EvaluationStuck, regex: false });
  const worker = workers[0]!;
  worker.receive({ started: jobs(worker)[0]!.id });
  await vi.advanceTimersByTimeAsync(5_000);
  await running;
  evaluation.close();
});

it.each([false, true])('confirms a silent display once before judging it and lets queued memory continue (sharing %s)', async (sharing) => {
  vi.useFakeTimers();
  stubBrowser('Mozilla/5.0');
  const sent = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', sent);
  holdDiagnosis(sharing);
  const { workers, jobs } = fakeWorkers();
  const judged = vi.fn();
  const evaluation = new Evaluation({ verdict: () => judged.mock.calls.length > 0, judged });
  const chat = { ...scope, messages: [message('a', 'one'), message('b', 'two')] };
  const running = evaluation.display(screen(), chat, new Set());
  const waiting = evaluation.read({ asker: 'memory', chat: 'c' }, chat, null);
  const old = workers[0]!;
  old.receive({ started: jobs(old)[0]!.id });
  old.receive({ progress: SIGN });
  await vi.advanceTimersByTimeAsync(5_000);
  expect(old.ended).toBe(true);
  const fresh = workers[1]!;
  const job = jobs(fresh)[0]!;
  expect(job.input).toEqual(jobs(old)[0]!.input);
  expect(job.dense).toBe(sharing ? 0 : undefined);
  expect(jobs(fresh)).toHaveLength(1);
  fresh.receive({ started: job.id });
  await vi.advanceTimersByTimeAsync(170);
  fresh.receive({ progress: { ...SIGN, unit: null } });
  const engine = new Evaluator();
  fresh.receive({ id: job.id, result: await engine.run(job.input, () => {}) });
  expect((await running).display.texts).toEqual(['one', 'two']);
  const memory = jobs(fresh)[1]!;
  expect(memory.input).toMatchObject({ lane: 'memory:c', job: { kind: 'read' } });
  fresh.receive({ id: memory.id, result: await engine.run(memory.input, () => {}) });
  expect(await waiting).toMatchObject({ texts: ['one', 'two'] });
  expect(judged).not.toHaveBeenCalled();
  const reports = sent.mock.calls.map(([, init]) => JSON.parse(init.body as string));
  expect(reports).toMatchObject(sharing ? [
    { event: 'evaluation-stuck', job: { waiting: 1 } },
    { event: 'evaluation-named', job: { jobs: 0, waiting: 1, ran: 170 } },
  ] : []);
  evaluation.close();
});

it('rebuilds the whole display from a stalled tail and keeps the pass for a later Lua patch', async () => {
  vi.useFakeTimers();
  const { workers, jobs } = fakeWorkers();
  const evaluation = new Evaluation(none);
  const first = { ...scope, messages: [message('a', 'one')] };
  const shown = evaluation.display(screen(), first, new Set());
  const old = workers[0]!;
  const before = jobs(old)[0]!;
  old.receive({ id: before.id, result: await new Evaluator().run(before.input, () => {}) });
  await shown;
  const next = { ...scope, messages: [...first.messages, message('b', 'two')] };
  const running = evaluation.display(screen(), next, new Set(), undefined, { revision: 2, generation: 1, waits: true });
  const tail = jobs(old)[1]!;
  expect(tail.input).toMatchObject({ history: { from: 1 } });
  old.receive({ started: tail.id });
  await vi.advanceTimersByTimeAsync(5_000);
  const fresh = workers[1]!;
  const engine = new Evaluator();
  const retry = jobs(fresh)[0]!;
  expect(retry.input).toMatchObject({ history: { from: 0, items: next.messages } });
  fresh.receive({ started: retry.id });
  fresh.receive({ id: retry.id, result: await engine.run(retry.input, () => {}) });
  const { work } = await running;
  const patch = evaluation.patch(screen(), 2, 1, work!.items.map(({ version, text, stamp }) => ({ version, text, stamp, shown: text.toUpperCase(), wrote: [] })));
  const edit = jobs(fresh)[1]!;
  fresh.receive({ id: edit.id, result: await engine.run(edit.input, () => {}) });
  expect((await patch)?.rows.map(({ text }) => text)).toEqual(['ONE', 'TWO']);
  evaluation.close();
});

it('does not judge a newer display when the abandoned recheck goes silent too', async () => {
  vi.useFakeTimers();
  const { workers, jobs } = fakeWorkers();
  const judged = vi.fn();
  const evaluation = new Evaluation({ verdict: () => false, judged });
  const chat = { ...scope, messages: [message('a', 'one')] };
  const old = expect(evaluation.display(screen(), chat, new Set())).rejects.toBeInstanceOf(EvaluationStopped);
  workers[0]!.receive({ started: jobs(workers[0]!)[0]!.id });
  await vi.advanceTimersByTimeAsync(5_000);
  const checking = workers[1]!;
  checking.receive({ started: jobs(checking)[0]!.id });
  const next = evaluation.display(screen(), scope, new Set());
  await old;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(judged).not.toHaveBeenCalled();
  const fresh = workers[2]!;
  const job = jobs(fresh)[0]!;
  fresh.receive({ id: job.id, result: await new Evaluator().run(job.input, () => {}) });
  expect((await next).display.texts).toEqual([]);
  evaluation.close();
});

it('reports a job that went silent by closed words and sizes, once with the regex and once without, and no refusal', async () => {
  vi.useFakeTimers();
  const sent = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', sent);
  stubBrowser('Mozilla/5.0 (Linux; Android 14) Chrome/141.0.0.0 Mobile');
  holdDiagnosis(true);
  const { workers, jobs } = fakeWorkers();
  const judged = new Set<string>();
  const evaluation = new Evaluation({ verdict: (chat) => judged.has(chat), judged: (chat) => judged.add(chat) });
  const packs = [{ regex: [{ id: 'x', name: 'SECRET', find: 'SECRET', replace: 'b', stage: 'display' as const, flags: null }], triggers: [], toggles: [] }];
  const chat = { ...scope, packs, messages: [message('a', 'SECRET'), message('b', 'two')] };
  const lane = { asker: 'projection', chat: 'reported-chat' } as const;
  const ahead = evaluation.display(screen('ahead'), scope, new Set());
  workers[0]!.receive({ id: jobs(workers[0]!)[0]!.id, result: null });
  await ahead;
  const silence = async () => {
    const running = expect(evaluation.display(lane, chat, new Set())).rejects.toBeInstanceOf(EvaluationStuck);
    const worker = workers.at(-1)!;
    worker.receive({ started: jobs(worker).at(-1)!.id });
    worker.receive({ progress: { ...SIGN, slow: SLOW } });
    await vi.advanceTimersByTimeAsync(5_000);
    if (!judged.has(lane.chat)) {
      const checking = workers.at(-1)!;
      checking.receive({ started: jobs(checking)[0]!.id });
      checking.receive({ progress: SIGN });
      await vi.advanceTimersByTimeAsync(5_000);
    }
    await running;
  };
  await silence();
  await silence();
  await silence();
  // Three displays, one recheck, one diagnostic pass for the stall without regex.
  expect(workers).toHaveLength(5);
  await expect(evaluation.read({ asker: 'memory', chat: 'reported-chat' }, chat, null)).rejects.toBeInstanceOf(EvaluationRefused);
  const reports = sent.mock.calls.map(([, init]) => JSON.parse(init.body as string) as { job: { ran: number; quiet: number } });
  expect(reports).toMatchObject([
    { event: 'evaluation-stuck', detail: 'display', chat: null, job: { asker: 'projection', regex: true, scope: { regex: 1, messages: 2, chars: 9, longest: 6, lore: 0, packs: 1 }, waiting: 0, jobs: 1, signs: 1, units: 1, unit: SIGN.unit, slow: [SLOW], spent: SPENT } },
    { event: 'evaluation-named', detail: 'display', job: { regex: true, unit: SIGN.unit } },
    { event: 'evaluation-stuck', detail: 'display', chat: null, job: { asker: 'projection', regex: false, scope: { regex: 0, messages: 2, chars: 9, lore: 0 }, jobs: 0 } },
  ]);
  expect(reports).toHaveLength(3);
  expect(reports[0]!.job.ran).toBeGreaterThanOrEqual(3_000);
  expect(reports[0]!.job.quiet).toBeGreaterThanOrEqual(3_000);
  expect(JSON.stringify(reports)).not.toMatch(/SECRET|reported-chat/);
  evaluation.close();
});

it('runs a silent job again in a worker of its own, signing every unit from the message it last named, and reports where that run went silent or that it ended', async () => {
  vi.useFakeTimers();
  const sent = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', sent);
  stubBrowser('Mozilla/5.0 (Linux; Android 14) Chrome/141.0.0.0 Mobile');
  holdDiagnosis(true);
  const { workers, jobs } = fakeWorkers();
  const evaluation = new Evaluation(none);
  const chat = { ...scope, messages: [message('a', 'one'), message('b', 'two')] };
  const heard = { ...SIGN.unit!, message: 1 };
  const again = async (name: string) => {
    const running = expect(evaluation.read({ asker: 'memory', chat: name }, chat, null)).rejects.toBeInstanceOf(EvaluationStuck);
    const worker = workers.at(-1)!;
    worker.receive({ started: jobs(worker).at(-1)!.id });
    worker.receive({ progress: { ...SIGN, unit: heard } });
    await vi.advanceTimersByTimeAsync(5_000);
    await running;
    const namer = workers.at(-1)!;
    expect(namer).not.toBe(worker);
    expect(jobs(namer)).toMatchObject([{ dense: 1, input: { lane: `memory:${name}`, history: changedTail([], chat.messages, sameHistory), job: { kind: 'read' } } }]);
    namer.receive({ started: jobs(namer)[0]!.id });
    return namer;
  };
  const silent = await again('named-silent');
  const unit = { ...heard, kind: 'write' as const, script: 4 };
  silent.receive({ progress: { ...SIGN, unit } });
  await vi.advanceTimersByTimeAsync(6_000);
  expect(silent.ended).toBe(true);
  const ended = await again('named-ended');
  ended.receive({ progress: { ...SIGN, unit: null } });
  ended.receive({ id: jobs(ended)[0]!.id, result: null });
  expect(ended.ended).toBe(true);
  const reports = sent.mock.calls.map(([, init]) => JSON.parse(init.body as string) as { event: string; job: { quiet: number } });
  expect(reports).toMatchObject([
    { event: 'evaluation-stuck', job: { unit: heard } },
    { event: 'evaluation-named', detail: 'read', job: { asker: 'memory', regex: true, scope: { messages: 2 }, waiting: 0, jobs: 0, signs: 1, unit } },
    { event: 'evaluation-stuck', job: { unit: heard } },
    { event: 'evaluation-named', detail: 'read', job: { unit: null } },
  ]);
  expect(reports[1]!.job.quiet).toBeGreaterThanOrEqual(3_000);
  expect(reports[3]!.job.quiet).toBeLessThan(3_000);
  // Only a display gets a recheck independent of reporting.
  holdDiagnosis(false);
  const untold = expect(evaluation.read({ asker: 'memory', chat: 'named-untold' }, chat, null)).rejects.toBeInstanceOf(EvaluationStuck);
  const last = workers.at(-1)!;
  last.receive({ started: jobs(last).at(-1)!.id });
  last.receive({ progress: { ...SIGN, unit: heard } });
  await vi.advanceTimersByTimeAsync(5_000);
  await untold;
  expect(workers.at(-1)).toBe(last);
  evaluation.close();
});

it('holds a job to its chat\'s verdict as it is posted: a passive one is refused, a display leaves the regex out, a press runs', async () => {
  const { workers, jobs } = fakeWorkers();
  const stuck = new Set<string>();
  const evaluation = new Evaluation({ verdict: (chat) => stuck.has(chat), judged: () => {} });
  const packs = [{ regex: [{ id: 'x', name: 'x', find: 'a', replace: 'b', stage: 'display' as const, flags: null }], triggers: [], toggles: [] }];
  const ahead = evaluation.display(screen('x'), scope, new Set());
  const queued = evaluation.display({ asker: 'projection', chat: 'c' }, { ...scope, packs }, new Set());
  const asked = evaluation.read({ asker: 'view', chat: 'c' }, scope, null);
  stuck.add('c');
  const worker = workers[0]!;
  worker.receive({ id: jobs(worker)[0]!.id, result: null });
  await ahead;
  const posted = jobs(worker);
  expect('scope' in posted[1]!.input && posted[1]!.input.scope.packs).toEqual([{ ...packs[0], regex: [] }]);
  worker.receive({ id: posted[1]!.id, result: null });
  await queued;
  await expect(asked).rejects.toBeInstanceOf(EvaluationStuck);
  const translation = { scope, of: undefined, take: new Set<number>(), prompt: { name: '', blocks: [], toggles: [], task: 'translate' as const }, translations: [], notes: '', request: { kind: 'input' as const, text: 'hi' }, language: 'Korean', seed: 's' };
  await expect(evaluation.translation({ asker: 'auto-translation', chat: 'c' }, translation)).rejects.toBeInstanceOf(EvaluationStuck);
  const pressed = evaluation.translation({ asker: 'translation', chat: 'c' }, translation);
  expect(jobs(worker).map(({ input }) => input.lane)).toEqual(['screen:x', 'projection:c', expect.stringMatching(/^translation:/)]);
  evaluation.close();
  await expect(pressed).rejects.toBeInstanceOf(EvaluationStopped);
});

it('reads tool state lazily from the prompt replay, filters its namespace, and replays changed tails', async () => {
  const evaluation = new Evaluation(none);
  const prefix = 'tool:jin/notes:';
  const first = { ...scope, messages: [message('a', '{{setvar::tool:jin/notes:count::1}}hello {{getvar::tool:jin/notes:count}}')], variables: [['private', 'secret'], ['tool:other/tool:key', 'hidden']] as [string, string][] };
  const lane = { asker: 'tool', chat: 'c', tool: 'm' } as const;
  const read = await evaluation.state(lane, first, prefix);
  expect(read).toMatchObject({ texts: ['hello 1'], variables: [[`${prefix}count`, '1']] });
  const next = { ...first, messages: [...first.messages, message('b', '{{setvar::tool:jin/notes:count::2}}next')], pending: [[`${prefix}pending`, '3']] as [string, string][] };
  expect(await evaluation.state(lane, next, prefix)).toMatchObject({ texts: ['hello 1', 'next'], variables: [[`${prefix}count`, '2'], [`${prefix}pending`, '3']] });
  evaluation.close();
});

it('logs state read timing over a 1000-message history without asserting a wall-clock budget', async () => {
  const evaluation = new Evaluation(none);
  const history = { ...scope, messages: Array.from({ length: 1000 }, (_, index) => message(String(index), `Message ${index}. {{setvar::tool:jin/memory:turn::${index}}} ${'A traveler walks toward the old lighthouse. '.repeat(12)}`)) };
  const lane = { asker: 'tool', chat: 'timing', tool: 'memory' } as const;
  const samples: number[] = [];
  for (let read = 0; read < 15; read++) {
    const start = performance.now();
    await evaluation.state(lane, history, 'tool:jin/memory:');
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  console.info(JSON.stringify({ measurement: 'tool-state', fixture: 'synthetic-1000-message-CBS-history', messages: history.messages.length, reads: samples.length, p50Ms: samples[7], p95Ms: samples[14] }));
  evaluation.close();
});

it('returns provenance only for an explicitly requested variables job', async () => {
  const evaluation = new Evaluation(none);
  try {
    const history = { ...scope, variables: [['n', '0']] as [string, string][], messages: [message('v', '{{addvar::n::1}}')], pending: [['n', '2']] as [string, string][] };
    const state = await evaluation.state({ asker: 'tool', chat: 'c', tool: 'tool' }, history, 'n');
    expect(state).not.toHaveProperty('history');
    const inspected = await evaluation.variables({ asker: 'view', chat: 'c' }, history, 'n');
    expect(inspected.variables[0]!.history.map(({ writer, value }) => [writer.kind, value])).toEqual([['chat', '0'], ['cbs', '1'], ['pending', '2']]);
    expect(inspected.variables[0]!.last.value).toBe('2');
  } finally { evaluation.close(); }
});

it('runs diagnosis on one disposable worker lane and aborts it with the forecast controller', async () => {
  const { workers } = fakeWorkers();
  const evaluation = new Evaluation(none);
  const controller = new AbortController();
  const input: CacheComparison = { forecast: { parts: [], removed: [], written: 0, tail: 0, against: { read: 0, of: 10, broken: { kind: 'expired' } }, prefix: false }, before: null, after: { prompt: { messages: [], parts: [], lore: null, silent: null, invalidKeys: [], loreBudget: 0, memory: null, memoryShape: null, dropped: 0, problems: { found: [], omitted: 0 }, unseen: 0 }, wire: [] } };
  const diagnosis = evaluation.cacheDiagnosis('c', scope, input, controller.signal);
  expect(workers[0]!.posted.filter((data) => 'input' in data).map(({ input }) => 'job' in input && input.job.kind)).toEqual(['cache-diagnosis']);
  controller.abort();
  await expect(diagnosis).rejects.toBeInstanceOf(EvaluationStopped);
  expect(workers[0]!.posted.some((message) => 'forget' in message)).toBe(true);
  evaluation.close();
});

it('reports a job that ran long and ended, as it does one that went silent', async () => {
  vi.useFakeTimers();
  const sent = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', sent);
  stubBrowser('Mozilla/5.0 (Linux; Android 14) Chrome/141.0.0.0 Mobile');
  holdDiagnosis(true);
  const { workers, jobs } = fakeWorkers();
  const evaluation = new Evaluation(none);
  const running = evaluation.display({ asker: 'screen', chat: 'slow-chat' }, { ...scope, messages: [message('a', 'SECRET')] }, new Set());
  const { id } = jobs(workers[0]!)[0]!;
  workers[0]!.receive({ started: id });
  for (let beat = 0; beat < 5; beat++) {
    await vi.advanceTimersByTimeAsync(500);
    workers[0]!.receive({ progress: SIGN });
  }
  workers[0]!.receive({ id, result: null });
  await running;
  const reports = sent.mock.calls.map(([, init]) => JSON.parse(init.body as string) as { job: { ran: number } });
  expect(reports).toMatchObject([{ event: 'evaluation-slow', detail: 'display', job: { asker: 'screen', signs: 5, units: 5, unit: SIGN.unit, slow: [] } }]);
  expect(reports[0]!.job.ran).toBeGreaterThanOrEqual(2_500);
  expect(JSON.stringify(reports)).not.toMatch(/SECRET|slow-chat/);
  evaluation.close();
});
