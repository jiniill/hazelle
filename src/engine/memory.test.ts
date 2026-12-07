import { describe, expect, it } from 'vitest';
import type { Chapter, Memory, MemoryRecord } from '../model/memory';
import { factKey, memoryBrought, memoryCarried, memoryThrough, placesOf, chapterFormat, fingerprint, memoryBefore, memoryBudget, memoryFormat, nextChapters, nextMerge, nextSpan, parseChapter, parseRecords, printOf, rawParts, recordsTarget, recordText, memoryWhole, standing, untilSpan, windowStart, type ChatRead, memoryShape } from './memory';

const span = ['Luna: "I will  wait\nfor you until spring."', 'jin leaves the lighthouse.', 'Spring comes. Luna lights the lamp.'];
const record = (to: number, lines: { speaker: string; text: string }[] = []) => ({
  to,
  when: null,
  where: 'the lighthouse',
  who: ['Luna', 'jin'],
  what: 'Luna promises to wait.',
  lines,
  outcome: '',
  state: [{ about: 'Luna', field: 'waiting for', value: 'jin' }],
  opens: ['Luna waits for jin until spring.'],
  closes: [],
});
const answer = (records: unknown[]) => JSON.stringify({ records });

describe('parseRecords', () => {
  it('reads records that cover the span in order, with key lines found word for word apart from spacing and a fact that no longer holds, inside a fenced answer', () => {
    const removed = { ...record(3), state: [{ about: 'Luna', field: 'waiting for', value: null }] };
    const parsed = parseRecords('```json\n' + answer([record(2, [{ speaker: 'Luna', text: 'I will wait for you until spring.' }]), removed]) + '\n```', span);
    expect(parsed).toMatchObject({ ok: true, records: [{ to: 2, lines: [{ speaker: 'Luna' }] }, { to: 3, state: [{ value: null }] }] });
  });

  it('reads a state value written as a number as its digits', () => {
    expect(parseRecords(answer([{ ...record(3), state: [{ about: 'Luna', field: 'age', value: 17 }] }]), span)).toMatchObject({ ok: true, records: [{ state: [{ value: '17' }] }] });
  });

  it('reads who written as one comma-separated string', () => {
    expect(parseRecords(answer([{ ...record(3), who: 'Luna, jin' }]), span)).toMatchObject({ ok: true, records: [{ who: ['Luna', 'jin'] }] });
  });

  it('keeps a key line quoted with other punctuation, or joining the sentences of one speech that narration separates, in order, and leaves out one the messages never said', () => {
    const said = ['Mira: "Meet me after school by the old bleachers," she says. *She turns.* "You\'re insane. So..." She smirks. "I like it."'];
    const line = (text: string) => answer([{ ...record(1), lines: [{ speaker: 'Mira', text }] }]);
    expect(parseRecords(line('Meet me after school by the old bleachers.'), said)).toMatchObject({ ok: true });
    expect(parseRecords(line("You're insane. So... I like it."), said)).toMatchObject({ ok: true });
    expect(parseRecords(line("I like it. You're insane."), said)).toMatchObject({ ok: true, records: [{ lines: [] }] });
  });

  it('refuses an answer that is not JSON, one with a field missing or a gap left, naming the check and keeping the records read before it, and a key line said by other messages', () => {
    expect(parseRecords('Here is the summary.', span)).toEqual({ ok: false, refusal: { reason: 'no-json' }, kept: [] });
    expect(parseRecords('{"records": [', span)).toEqual({ ok: false, refusal: { reason: 'unreadable' }, kept: [] });
    expect(parseRecords(answer([[]]), span)).toEqual({ ok: false, refusal: { reason: 'shape' }, kept: [] });
    expect(parseRecords(answer([{ ...record(3), opens: undefined }]), span)).toEqual({ ok: false, refusal: { reason: 'opens', wrong: { part: 'itself', was: 'missing' } }, kept: [] });
    expect(parseRecords(answer([{ ...record(3), outcome: null }]), span)).toEqual({ ok: false, refusal: { reason: 'outcome', wrong: { part: 'itself', was: 'null' } }, kept: [] });
    // Where the wrong thing stood and its kind, never the answer's own words.
    const wrong = (change: object) => {
      const read = parseRecords(answer([{ ...record(3), ...change }]), span);
      return !read.ok && 'wrong' in read.refusal ? [read.refusal.reason, read.refusal.wrong.part, read.refusal.wrong.was] : null;
    };
    expect(wrong({ state: { Luna: 'SECRET' } })).toEqual(['state', 'itself', 'object']);
    expect(wrong({ state: ['SECRET'] })).toEqual(['state', 'item', 'text']);
    expect(wrong({ state: [{ about: 'Luna', field: 'awake', value: true }] })).toEqual(['state', 'value', 'boolean']);
    expect(wrong({ state: [{ about: 'Luna', value: 'SECRET' }] })).toEqual(['state', 'field', 'missing']);
    expect(wrong({ who: [null] })).toEqual(['who', 'item', 'null']);
    expect(wrong({ who: null })).toEqual(['who', 'itself', 'null']);
    expect(wrong({ what: ' ' })).toEqual(['what', 'itself', 'blank']);
    expect(wrong({ lines: [{ speaker: 'Luna', text: '' }] })).toEqual(['lines', 'text', 'blank']);
    expect(wrong({ to: '3' })).toEqual(['to', 'itself', 'text']);
    expect(parseRecords(answer([record(2), record(1)]), span)).toMatchObject({ ok: false, refusal: { reason: 'order', record: 2, to: 1, after: 2, of: 3 }, kept: [{ to: 2 }] });
    expect(parseRecords(answer([record(1), record(1), record(3)]), span)).toMatchObject({ ok: false, refusal: { reason: 'order', record: 2, to: 1, after: 1, of: 3 }, kept: [{ to: 1 }] });
    expect(parseRecords(answer([record(4)]), span)).toEqual({ ok: false, refusal: { reason: 'order', record: 1, to: 4, after: 0, of: 3 }, kept: [] });
    expect(parseRecords(answer([record(2)]), span)).toMatchObject({ ok: false, refusal: { reason: 'short' }, kept: [{ to: 2 }] });
    expect(parseRecords(answer([record(1), record(3, [{ speaker: 'Luna', text: 'I will wait for you until spring.' }])]), span)).toMatchObject({ ok: true, records: [{ lines: [] }, { lines: [] }] });
  });
});

it('asks for every field the parser reads as an array as a list, written [] when empty', () => {
  const lists = (format: string) => [...format.matchAll(/"(\w+)" \(a list of /g)].map(([, field]) => field);
  const records = memoryFormat(3, 100);
  const chapter = chapterFormat(3, 100, false);
  expect(lists(records)).toEqual(['who', 'lines', 'state', 'opens', 'closes']);
  expect(lists(chapter)).toEqual(['who', 'lines']);
  for (const format of [records, chapter]) expect(format).toContain('A list with nothing in it is written [], never null.');
});

describe('recordsTarget', () => {
  it('asks for a fifth of the messages, within a quarter of the budget', () => {
    expect(recordsTarget(13_000, 25_000)).toBe(2600);
    expect(recordsTarget(100_000, 25_000)).toBe(6250);
  });
});

describe('fingerprint', () => {
  it('is the same for the same messages and differs for one changed letter or role', () => {
    const messages = [{ role: 'user', text: 'Hello.' }, { role: 'assistant', text: 'Hi.' }];
    expect(fingerprint(messages)).toBe(fingerprint(structuredClone(messages)));
    expect(fingerprint(messages)).not.toBe(fingerprint([messages[0]!, { role: 'assistant', text: 'Hi!' }]));
    expect(fingerprint(messages)).not.toBe(fingerprint([{ role: 'assistant', text: 'Hello.' }, messages[1]!]));
  });
});

describe('the window and the next span', () => {
  it('keeps raw the messages partly inside the window and always the last, and summarizes about batch tokens past it once they reach batch', () => {
    const tokens = [300, 300, 300, 300, 300, 300, 500, 200];
    expect(windowStart(tokens, 600)).toBe(6);
    expect(windowStart([5000], 600)).toBe(0);
    const settings = { window: 600, batch: 1000 };
    expect(nextSpan(tokens, 0, settings, 0)).toEqual({ from: 0, to: 3 });
    expect(nextSpan(tokens, 3, settings, 0)).toBeNull();
    expect(nextSpan([2000, 300], 0, { window: 300, batch: 1000 }, 0)).toEqual({ from: 0, to: 1 });
  });

  it('takes messages the request drops, inside the window too, with up to half of what it still holds, and never the last', () => {
    const tokens = [300, 300, 300, 300, 300, 300, 500, 200];
    const settings = { window: 600, batch: 1000 };
    expect(nextSpan(tokens, 3, settings, 1)).toEqual({ from: 3, to: 6 });
    expect(nextSpan(tokens, 6, settings, 1)).toEqual({ from: 6, to: 7 });
    expect(nextSpan(tokens, 7, settings, 0)).toBeNull();
    const long = Array<number>(20).fill(600);
    expect(nextSpan(long, 10, { window: 6000, batch: 12_000 }, 2)).toEqual({ from: 10, to: 16 });
  });

  it('splits what is sent as written into the messages waiting for a summary and the window, the window starting at covered once a record reaches into it', () => {
    const tokens = [300, 300, 300, 300, 300, 300, 500, 200];
    expect(rawParts(tokens, 2, 600)).toEqual({ end: 6, waiting: 1200, recent: 700 });
    expect(rawParts(tokens, 7, 600)).toEqual({ end: 7, waiting: 0, recent: 200 });
  });

  it('counts what a short chat still has to fill of the window before any of it waits', () => {
    const settings = { window: 24_000, batch: 12_000 };
    expect(untilSpan({ waiting: 0, recent: 19 }, settings)).toBe(35_981);
    expect(untilSpan({ waiting: 8000, recent: 24_100 }, settings)).toBe(4000);
    expect(untilSpan({ waiting: 13_000, recent: 24_000 }, settings)).toBe(0);
  });

  it('shrinks a memory budget past half of what the model can take, for that request only', () => {
    expect([memoryBudget(25_000, 30_000), memoryBudget(25_000, 100_000), memoryBudget(25_000, null)]).toEqual([15_000, 25_000, 25_000]);
  });
});

describe('memoryBefore', () => {
  it("tells a memory task the state's size against its limit, and that it is over, with each thread's label", () => {
    const memory = { records: [], chapters: [], state: [{ about: 'Luna', field: 'mood', value: 'calm', record: null }], threads: [{ id: '1a2b3c4d-0000-4000-8000-000000000000', text: 'jin will come back.', opened: null }] };
    const text = memoryBefore(memory, null, 5, (each) => each.length);
    expect(text).toMatch(/^Current state \(\d+ of at most 5 tokens; over the limit, so remove or merge facts\):\n- Luna, mood: calm/);
    expect(text).toContain('- [T-1a2b3c4d] jin will come back.');
  });
});

it('writes all of a memory as text: state, threads and every record not deleted, chapters left out', () => {
  const written = (id: string, what: string, more: object = {}) => ({ id, sources: [], print: '', when: null, where: null, who: [], what, lines: [], outcome: '', receipt: null, at: 0, ...more });
  const memory: Memory = {
    records: [{ ...written('r0', 'Luna waits.'), state: [], opens: [], closes: [] }, { ...written('r1', 'jin leaves.', { forgotten: true }), state: [], opens: [], closes: [] }],
    chapters: [{ ...written('c0', 'A winter passes.'), records: [{ id: 'r0', at: 0 }] }],
    state: [{ about: 'Luna', field: 'mood', value: 'calm', record: null }],
    threads: [{ id: 't0', text: 'jin will come back.', opened: null }],
  };
  expect(memoryWhole(memory)).toBe('Current state:\n- Luna, mood: calm\n\nOpen threads:\n- jin will come back.\n\nWhat happened, in the order of the chat:\n\n[When: unknown · Where: unknown]\nLuna waits.');
  expect(memoryWhole({ records: [], chapters: [], state: [], threads: [] })).toBe('');
});

describe('chapters and recall in what memory sends', () => {
  const texts = ['We reach the old lighthouse on the cliff, at last.', 'Luna opens the door.', 'I promise to come back.', 'Luna nods.', 'Morning comes.', 'Luna waits.'];
  const read: ChatRead = {
    shown: texts.map((_, index) => ({ message: `m${index}`, version: `v${index}` })),
    roles: texts.map((_, index) => (index % 2 ? 'assistant' : 'user')),
    speakers: texts.map((_, index) => (index % 2 ? 'Luna' : 'jin')),
    texts,
  };
  const count = (text: string) => text.length;
  const written = (id: string, indices: number[], what: string) => ({ id, sources: indices.map((index) => read.shown[index]!), print: printOf(read, indices), when: null, where: null, who: [], what, lines: [], outcome: '', receipt: null, at: 1 });
  const record = (id: string, indices: number[], what: string, over: Partial<MemoryRecord> = {}): MemoryRecord => ({ ...written(id, indices, what), state: [], opens: [], closes: [], ...over });
  const chapter = (id: string, records: MemoryRecord[], what: string, over: Partial<Chapter> = {}): Chapter => ({
    ...written(id, records.flatMap(({ sources }) => sources.map(({ message }) => Number(message.slice(1)))), what),
    records: records.map(({ id, at }) => ({ id, at })),
    ...over,
  });
  const memoryOf = (records: MemoryRecord[], chapters: Chapter[] = []): Memory => ({ records, chapters, state: [], threads: [] });

  it('counts a message put among recorded ones, which no record holds, apart from a forgotten record’s', () => {
    const memory = memoryOf([record('r1', [0, 1], 'They arrive.'), record('r2', [3], 'Morning.'), record('r3', [4], 'Night.', { forgotten: true })]);
    const sent = standing(memory, read, 10_000, count);
    expect([sent.covered, sent.held, sent.unrecorded]).toEqual([5, 3, 1]);
  });

  it('sends a chapter in its records’ place, a pinned record in it beside it, and its records again once one changed, but not when only a message under it did', () => {
    const [r1, r2, r3] = [record('r1', [0, 1], 'They arrive.'), record('r2', [2, 3], 'jin promises.', { pinned: true }), record('r3', [4], 'Morning.')];
    const c1 = chapter('c1', [r1, r2], 'jin and Luna arrive, and jin promises to come back.');
    const sent = standing(memoryOf([r1, r2, r3], [c1]), read, 10_000, count);
    expect([sent.sent, sent.status.get('r1'), sent.status.get('r2'), sent.held]).toEqual([['c1', 'r2', 'r3'], 'chaptered', 'sent', 5]);
    expect(sent.text.indexOf('jin and Luna arrive')).toBeLessThan(sent.text.indexOf('Morning.'));
    expect(sent.text).not.toContain('They arrive.');

    const edited = standing(memoryOf([{ ...r1, edited: true, at: 2 }, r2, r3], [c1]), read, 10_000, count);
    expect([edited.sent, edited.status.get('c1'), edited.stale.get('c1')]).toEqual([['r1', 'r2', 'r3'], 'stale', 'records']);
    const changed = standing(memoryOf([r1, r2, r3], [{ ...c1, print: 'rendered before' }]), read, 10_000, count);
    expect([changed.sent, changed.status.get('c1'), changed.stale.get('c1')]).toEqual([['c1', 'r2', 'r3'], 'sent', 'rendered']);
    const switched = standing(memoryOf([r1, r2, r3], [{ ...c1, sources: [{ ...c1.sources[0]!, version: 'older' }, ...c1.sources.slice(1)] }]), read, 10_000, count);
    expect([switched.sent, switched.status.get('c1'), switched.stale.get('c1'), switched.held]).toEqual([['c1', 'r2', 'r3'], 'sent', 'changed', 5]);

    const tight = standing(memoryOf([r1, r2, r3], [c1]), read, sent.costs.get('r2')! + sent.costs.get('r3')!, count);
    expect([tight.sent, tight.status.get('c1'), tight.status.get('r1'), tight.crowded]).toEqual([['r2', 'r3'], 'over', 'over', false]);
    expect([standing(memoryOf([r1, r2, r3]), read, 1, count).crowded, standing(memoryOf([r2]), read, 1, count).crowded, standing(memoryOf([r1, r3]), read, 1, count).crowded]).toEqual([true, false, false]);
  });

  it("sends a recalled record's messages with their speakers in its place, and its summary when they do not fit", () => {
    const [r1, r3] = [record('r1', [0, 1], 'They arrive.', { recalled: true }), record('r3', [4], 'Morning.')];
    const roomy = standing(memoryOf([r1, r3]), read, 10_000, count);
    expect([roomy.sent, roomy.status.get('r1')]).toEqual([['r1', 'r3'], 'sent']);
    expect(roomy.text).toContain('jin: We reach the old lighthouse on the cliff, at last.\nLuna: Luna opens the door.');
    expect(roomy.text).not.toContain('They arrive.');
    const tight = standing(memoryOf([r1, r3]), read, roomy.costs.get('r1')! + roomy.costs.get('r3')!, count);
    expect([tight.sent, tight.status.get('r1')]).toEqual([['r1', 'r3'], 'recall-over']);
    expect(tight.text).toContain('They arrive.');
  });

  it('merges up to four of the oldest chapters side by side once chapters fill the saved setting, reading their texts, and past one the user holds', () => {
    const records = texts.map((_, index) => record(`r${index}`, [index], `Event ${index} happens.`));
    const told = (over: Partial<Chapter> = {}, pinned = false) =>
      memoryOf(
        pinned ? records.map((each) => (each.id === 'r1' ? { ...each, pinned: true as const } : each)) : records,
        records.map((each, index) => chapter(`c${index}`, [each], `Chapter ${index}. `.repeat(20), index === 1 ? over : {})),
      );
    const tokensFor = (memory: Memory) => {
      const { fixed, free } = standing(memory, read, 10, count);
      return fixed + free;
    };
    const full = (memory: Memory) => standing(memory, read, tokensFor(memory), count);
    const plain = told();
    const merge = nextMerge(plain, full(plain), read.shown, tokensFor(plain), new Set());
    expect(merge).toMatchObject({ from: 0, to: 4, records: ['r0', 'r1', 'r2', 'r3'], merged: plain.chapters.slice(0, 4).map(recordText) });
    expect(merge!.target).toBe(Math.ceil(['c0', 'c1', 'c2', 'c3'].reduce((sum, id) => sum + full(plain).costs.get(id)!, 0) / 4));

    const edited = told({ edited: true });
    expect(nextMerge(edited, full(edited), read.shown, tokensFor(edited), new Set())).toMatchObject({ from: 2, to: 6 });
    const rewritten = told({ sources: [{ message: 'm1', version: 'older' }] });
    expect(nextMerge(rewritten, full(rewritten), read.shown, tokensFor(rewritten), new Set())).toMatchObject({ from: 2, to: 6 });
    const pinning = told({}, true);
    expect(nextMerge(pinning, full(pinning), read.shown, tokensFor(pinning), new Set())).toMatchObject({ from: 2, to: 6 });
    expect(nextMerge(plain, full(plain), read.shown, tokensFor(plain), new Set(['r1']))).toMatchObject({ from: 2, to: 6 });
    expect(nextMerge(plain, full(plain), read.shown, 2 * tokensFor(plain), new Set())).toBeNull();
  });

  it('takes the oldest run of loose records against the budget the request sends under, within its read cap, and counts the chapters of the pass', () => {
    const records = texts.map((_, index) => record(`r${index}`, [index], `Event ${index} happens.`, index === 2 ? { pinned: true } : {}));
    const memory = memoryOf(records);
    const tokens = texts.map(count);
    const under = (budget: number, of = memory) => standing(of, read, budget, count);
    const { fixed, free, costs } = under(10);
    const budget = fixed + free;
    expect(nextChapters(memory, under(2 * budget), read.shown, tokens, Infinity, new Set())).toEqual([]);
    expect(nextChapters(memory, under(budget), read.shown, tokens, Infinity, new Set())).toEqual([
      { from: 0, to: 2, records: ['r0', 'r1'], target: Math.ceil((costs.get('r0')! + costs.get('r1')!) / 4) },
      expect.objectContaining({ records: ['r3', 'r4'] }),
    ]);
    expect(nextChapters(memory, under(budget), read.shown, tokens, tokens[3]! + tokens[4]!, new Set())).toEqual([expect.objectContaining({ from: 3, to: 5, records: ['r3', 'r4'] })]);
    expect(nextChapters(memory, under(budget), read.shown, tokens, Infinity, new Set(['r0']))).toEqual([expect.objectContaining({ from: 3, records: ['r3', 'r4', 'r5'] })]);
    const reread = memoryOf(records.map((each) => (each.id === 'r0' ? { ...each, print: 'rendered before' } : each)));
    expect(nextChapters(reread, under(budget, reread), read.shown, tokens, Infinity, new Set())[0]).toMatchObject({ records: expect.arrayContaining(['r0']) });
  });

  it('starts again past a record that pairs with none in its read cap, leaves chapters and recalled messages out of what it can shrink, and makes no chapter once those fill the budget', () => {
    const records = texts.map((_, index) => record(`r${index}`, [index], `Event ${index} happens.`));
    const tokens = texts.map(count);
    const plain = memoryOf(records);
    const flat = standing(plain, read, 10, count);
    expect(nextChapters(plain, standing(plain, read, flat.fixed + flat.free, count), read.shown, tokens, tokens[0]! + 10, new Set())[0]).toMatchObject({ records: ['r1', 'r2', 'r3'] });

    const told = memoryOf(records, [chapter('c0', records.slice(0, 3), 'They travel. '.repeat(200))]);
    const held = standing(told, read, 10, count);
    const loose = held.free - held.costs.get('c0')!;
    const heldUnder = (budget: number) => standing(told, read, budget, count);
    expect(nextChapters(told, heldUnder(held.fixed + held.costs.get('c0')! + 2 * loose), read.shown, tokens, Infinity, new Set())).toEqual([]);
    expect(nextChapters(told, heldUnder(held.fixed + held.costs.get('c0')!), read.shown, tokens, Infinity, new Set())).toEqual([]);
    expect(nextChapters(told, heldUnder(held.fixed + held.costs.get('c0')! + loose), read.shown, tokens, Infinity, new Set())).toEqual([expect.objectContaining({ records: ['r3', 'r4', 'r5'] })]);

    const recalled = memoryOf(records.map((each) => (each.id === 'r0' ? { ...each, recalled: true as const } : each)));
    const recalling = standing(recalled, read, 10, count);
    const room = recalling.fixed + recalling.recalls[0]! + recalling.free;
    expect(nextChapters(recalled, standing(recalled, read, room, count), read.shown, tokens, Infinity, new Set())).toEqual([expect.objectContaining({ records: ['r1', 'r2', 'r3', 'r4'] })]);
  });
  it('carries the picked memory into a chat that holds none of its messages, where it reads as fresh, survives a branch and outlives a rebuild', () => {
    const [r0, r1, r2, r3] = [record('r0', [0, 1], 'They arrive.', { recalled: true }), record('r1', [2], 'jin promises.'), record('r2', [3], 'Luna nods.'), record('r3', [4], 'Morning.')];
    const origin: Memory = {
      records: [r0, r1, r2, r3],
      chapters: [chapter('c0', [r0, r1], 'They arrive, and jin promises.'), chapter('c1', [r2, r3], 'Luna nods at morning.')],
      state: [{ about: 'Luna', field: 'place', value: 'lighthouse', record: 'r0' }, { about: 'jin', field: 'vow', value: 'return', record: 'r3' }, { about: 'jin', field: 'coat', value: 'grey', record: null }],
      threads: [{ id: 't1', text: 'The promise.', opened: 'r1' }, { id: 't2', text: 'The lamp.', opened: null }],
    };
    const picked = { facts: new Set([factKey({ about: 'Luna', field: 'place' }), factKey({ about: 'jin', field: 'vow' })]), threads: new Set(['t1']), records: new Set(['r0', 'r1', 'r2']) };
    const carried = memoryCarried(origin, picked, 'Lighthouse', placesOf(read.shown));
    expect(carried.records.map(({ id, sources, carried: from, recalled }) => [id, sources, from, recalled])).toEqual([
      ['r0', [], { name: 'Lighthouse', span: [1, 2] }, undefined],
      ['r1', [], { name: 'Lighthouse', span: [3, 3] }, undefined],
      ['r2', [], { name: 'Lighthouse', span: [4, 4] }, undefined],
    ]);
    expect(carried.chapters.map(({ id, sources }) => [id, sources])).toEqual([['c0', []]]);
    expect([carried.state.map(({ record: from }) => from), carried.threads.map(({ id }) => id)]).toEqual([['r0', 'r3'], ['t1']]);
    expect(memoryCarried(carried, picked, 'Lighthouse · 이어서', new Map()).records[0]!.carried).toEqual({ name: 'Lighthouse', span: [1, 2] });

    const here: ChatRead = { shown: [{ message: 'n0', version: 'w0' }], roles: ['user'], speakers: ['jin'], texts: ['Later, far away.'] };
    const sent = standing(carried, here, 10_000, count);
    expect([sent.covered, sent.sent, [...sent.stale]]).toEqual([0, ['c0', 'r2'], []]);
    expect(memoryThrough(carried, carried.records).state).toEqual(carried.state);

    const own: MemoryRecord = { ...record('o1', [], 'Later.'), sources: here.shown, print: printOf(here, [0]) };
    const grown: Memory = {
      ...carried,
      records: [...carried.records, own],
      state: [carried.state[0]!, { about: 'jin', field: 'vow', value: 'kept', record: 'o1' }],
      threads: [...carried.threads, { id: 't3', text: 'A letter.', opened: 'o1' }, { id: 't4', text: 'A debt.', opened: null }],
    };
    expect(memoryBrought(grown)).toEqual({ ...carried, state: [carried.state[0]] });
    expect(memoryBrought(origin)).toEqual({ records: [], chapters: [], state: [], threads: [] });
  });

  it('makes chapters of carried records from their own texts, and merges their chapters, apart from the chat’s own', () => {
    const from = { name: 'Lighthouse', span: null };
    const brought = ['a', 'b', 'c'].map((id) => record(id, [], `Old event ${id} happens.`, { carried: from }));
    const own = [record('r0', [0], 'Event 0 happens.'), record('r1', [1], 'Event 1 happens.')];
    const tokens = texts.map(count);
    const loose = memoryOf([...brought, ...own]);
    const flat = standing(loose, read, 10, count);
    const made = nextChapters(loose, standing(loose, read, flat.fixed + flat.free, count), read.shown, tokens, Infinity, new Set());
    expect(made[0]).toEqual({ from: 0, to: 0, records: ['a', 'b', 'c'], target: Math.ceil(brought.reduce((sum, { id }) => sum + flat.costs.get(id)!, 0) / 4), merged: brought.map(recordText) });
    expect(made.slice(1)).toEqual([expect.objectContaining({ from: 0, to: 2, records: ['r0', 'r1'] })]);
    expect(made[1]).not.toHaveProperty('merged');
    const small = flat.costs.get('a')! + flat.costs.get('b')!;
    expect(nextChapters(loose, standing(loose, read, flat.fixed + flat.free, count), read.shown, tokens, small, new Set())[0]).toMatchObject({ records: ['a', 'b'] });

    const told = memoryOf([...brought.slice(0, 2), ...own], [...brought.slice(0, 2), ...own].map((each) => chapter(`c${each.id}`, [each], `Chapter ${each.id}. `.repeat(20))));
    const held = standing(told, read, 10, count);
    const full = held.fixed + held.free;
    expect(nextMerge(told, standing(told, read, full, count), read.shown, full, new Set())).toMatchObject({ from: 0, to: 0, records: ['a', 'b'], merged: told.chapters.slice(0, 2).map(recordText) });
    const later = memoryOf([brought[0]!, ...own], [brought[0]!, ...own].map((each) => chapter(`c${each.id}`, [each], `Chapter ${each.id}. `.repeat(20))));
    const laterHeld = standing(later, read, 10, count);
    const laterFull = laterHeld.fixed + laterHeld.free;
    expect(nextMerge(later, standing(later, read, laterFull, count), read.shown, laterFull, new Set())).toMatchObject({ from: 0, to: 2, records: ['r0', 'r1'] });
  });
});

describe('parseChapter', () => {
  const span = ['Luna: "I will  wait\nfor you until spring."', 'jin leaves the lighthouse.'];
  const scene = { when: null, where: 'the lighthouse', who: ['Luna', 'jin'], what: 'Luna promises to wait, and jin leaves.', lines: [{ speaker: 'Luna', text: 'I will wait for you until spring.' }], outcome: '' };

  it('reads one chapter over the whole span and refuses a missing field or a key line the messages never said', () => {
    expect(parseChapter(JSON.stringify({ chapter: { ...scene, state: [{ about: 'Luna' }] } }), span)).toEqual({ ok: true, chapter: scene });
    expect(parseChapter(JSON.stringify({ chapter: { ...scene, outcome: undefined } }), span)).toEqual({ ok: false, refusal: { reason: 'outcome', wrong: { part: 'itself', was: 'missing' } } });
    expect(parseChapter(JSON.stringify({ chapter: { ...scene, lines: [{ speaker: 'Luna', text: 'I will always wait.' }] } }), span)).toEqual({ ok: true, chapter: { ...scene, lines: [] } });
  });
});

it('sizes a memory: each chapter beside what its records take, and what the fixed part holds', () => {
  const shape = memoryShape(
    { records: [{ id: 'r1', pinned: true }, { id: 'r2' }], chapters: [{ id: 'c1', records: [{ id: 'r1' }, { id: 'r2' }, { id: 'gone' }] }], state: [], threads: [{ text: 'open' }] } as never,
    { tokens: { used: 30, budget: 100, state: 0, stateLimit: 20 }, costs: new Map([['r1', 40], ['r2', 10], ['c1', 25]]), fixed: 40, free: 25, status: new Map([['r1', 'sent'], ['r2', 'chaptered'], ['c1', 'sent']]) },
    (text) => text.length,
  );
  expect(shape).toMatchObject({ chapters: [25], sources: [50], records: { tokens: 50, largest: 40 }, status: { sent: 2, chaptered: 1 }, pinned: 1, edited: 0, fixed: 40, free: 25 });
  expect(shape.threads).toBeGreaterThan(0);
});
