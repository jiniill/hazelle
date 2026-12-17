import { describe, expect, it, vi } from 'vitest';
import { scopeOf } from '../chat/chat-context';
import { EvaluationStuck } from '../evaluation/evaluation';
import type { ObjectStore } from './store';
import type { Write } from './object-writes';
import { saveSummaries, summaryId } from './summary';
import { memoryId } from '../../model/memory';
import { OPENING_MESSAGES, type Entry } from '../../model/chat';
import { testServer } from '../testing';

const server = testServer();

const message = (parent: string, text: string): Write => ({ type: 'create', kind: 'entry', id: crypto.randomUUID(), parent, value: { type: 'message', role: 'user', at: 0, text, receipt: null } });
const root = (id: string, persona?: string): Write => ({ type: 'create', kind: 'chat', id, parent: null, value: { title: null, character: null, models: {}, ...(persona && { persona }) } });

it('previews only the confirmed display of a long chat, until its history or display inputs change', async () => {
  const { store, open } = await server.account();
  const [chat, first, last, gone, persona] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const add = (value: Entry, id: string = crypto.randomUUID()): Write => ({ type: 'create', kind: 'entry', id, parent: chat, value });
  const text = { at: 0, receipt: null };
  const rows: Write[] = [
    { type: 'create', kind: 'persona', id: persona, parent: null, value: { name: 'Luna', description: '', picture: null } },
    root(chat, persona), ...Array.from({ length: OPENING_MESSAGES - 2 }, () => message(chat, 'earlier')),
    add({ ...text, type: 'message', role: 'user', text: 'before the edit' }, first),
    add({ ...text, type: 'version', message: first, replaces: first, edit: true, text: 'Hello {{user}}' }),
    add({ ...text, type: 'message', role: 'assistant', text: 'original' }, last),
    add({ ...text, type: 'version', message: last, replaces: null, edit: false, text: 'unselected' }),
    add({ type: 'select', message: last, version: last, at: 1 }),
    add({ ...text, type: 'translation', version: last, text: '번역된 답장' }),
    add({ ...text, type: 'message', role: 'user', text: 'removed' }, gone),
    add({ type: 'delete', message: gone, at: 2 }),
  ];
  expect((await store.batch(rows, undefined, { unheld: true })).ok).toBe(true);
  expect(await saveSummaries(store, [chat])).toBeNull();
  const phone = await open();
  await phone.pull();
  expect(phone.scopeState(chat)).toBe('unloaded');
  expect(phone.projections.opening(chat)).toMatchObject({
    count: OPENING_MESSAGES, preview: '번역된 답장',
    opening: { previousRole: 'user', previous: 'Hello Luna', lastRole: 'assistant' },
  });
  const head = phone.projections.opening(chat)!.head;
  expect(await phone.confirmEntryHead(chat, head, new AbortController().signal)).toBe(true);
  expect(await phone.confirmEntryHead(chat, head, AbortSignal.abort())).toBe(false);
  await phone.update('persona', persona, (value) => ({ ...value, name: 'Mina' }));
  expect(phone.projections.opening(chat)).toBeNull();
  expect(store.projections.opening(chat)).not.toBeNull();
  expect((await store.batch([add({ type: 'delete', message: last, at: 3 })], undefined, { unheld: true })).ok).toBe(true);
  expect(store.projections.opening(chat)).toBeNull();
});

it('withholds a stale preview on a new device when a deletion landed without its summary', async () => {
  const { store, open } = await server.account();
  const chat = crypto.randomUUID();
  const id = crypto.randomUUID();
  const last: Write = { type: 'create', id, kind: 'entry', parent: chat, value: { type: 'message', role: 'assistant', text: 'deleted', at: 1, receipt: null } };
  expect((await store.batch([root(chat), ...Array.from({ length: OPENING_MESSAGES }, () => message(chat, 'line')), last], undefined, { unheld: true })).ok).toBe(true);
  expect(await saveSummaries(store, [chat])).toBeNull();
  const gone: Write = { type: 'create', id: crypto.randomUUID(), kind: 'entry', parent: chat, value: { type: 'delete', message: id, at: 2 } };
  expect((await store.batch([gone], undefined, { unheld: true })).ok).toBe(true);
  const phone = await open();
  await phone.pull();
  const saved = phone.projections.opening(chat)!;
  expect(saved.preview).toBe('deleted');
  expect(phone.entryHead(chat)).toBe(0);
  expect(await phone.confirmEntryHead(chat, saved.head, new AbortController().signal)).toBe(false);
  expect(phone.scopeState(chat)).toBe('unloaded');
  const lease = phone.retainChat(chat);
  expect(await lease.ready).toBeNull();
  expect(phone.projections.get(chat)?.summary.preview).toBe('line');
  lease.release();
});

it('never stores half an emoji where a preview line ends', async () => {
  const { store } = await server.account();
  const chat = crypto.randomUUID();
  const before = '가'.repeat(94);
  const last = '나'.repeat(255);
  const rows = [
    root(chat), ...Array.from({ length: OPENING_MESSAGES - 2 }, () => message(chat, 'line')),
    message(chat, before + '🌲!'), message(chat, last + '🌲!'),
  ];
  expect((await store.batch(rows, undefined, { unheld: true })).ok).toBe(true);
  expect(await saveSummaries(store, [chat])).toBeNull();
  expect(store.projections.opening(chat)).toMatchObject({ preview: last, opening: { previous: before + '…' } });
});

it('leaves short chats out of the opening preview', async () => {
  const { store } = await server.account();
  const chat = crypto.randomUUID();
  expect((await store.batch([root(chat), message(chat, 'one'), message(chat, 'two')], undefined, { unheld: true })).ok).toBe(true);
  expect(await saveSummaries(store, [chat])).toBeNull();
  expect(store.get('summary', summaryId(chat))!.value).not.toHaveProperty('opening');
  expect(store.projections.opening(chat)).toBeNull();
});

// As the worker does on a stall: the chat is judged before the job fails.
function stickOnce(store: ObjectStore, chat: string) {
  const display = store.evaluation.display.bind(store.evaluation);
  return vi.spyOn(store.evaluation, 'display').mockImplementation(async (lane, ...rest) => {
    if (lane.chat !== chat || store.projections.verdict(chat)) return display(lane, ...rest);
    store.projections.judge(chat);
    throw new EvaluationStuck('stuck', true);
  });
}

describe('a chat whose bot does not end', () => {
  it('is summarized from its display without the regex, carries the verdict to another device, and backfill goes past it', async () => {
    const { store, open } = await server.account();
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
    expect((await store.batch([root(a), root(b), message(a, 'one'), message(b, 'two')], undefined, { unheld: true })).ok).toBe(true);
    const displayed = stickOnce(store, a);
    expect(await saveSummaries(store, [a, b])).toBeNull();
    expect(displayed.mock.calls.filter(([lane]) => lane.chat === a)).toHaveLength(2);
    expect(store.get('summary', summaryId(a))!.value).toMatchObject({ preview: 'one', stuck: { dependencies: expect.any(Array) } });
    expect(store.get('summary', summaryId(b))!.value).toMatchObject({ preview: 'two' });
    expect(store.get('summary', summaryId(b))!.value.stuck).toBeUndefined();
    const phone = await open();
    await phone.pull();
    expect(phone.projections.verdict(a)).not.toBeNull();
    expect(phone.projections.verdict(b)).toBeNull();
  });

  it("keeps its verdict out of the reads of the display that asked for a job", async () => {
    const { store } = await server.account();
    const a = crypto.randomUUID();
    const scope = scopeOf({ store }, a, { title: null, character: null, models: {} }, []);
    const { value, reads } = store.capture(() => store.evaluation.display({ asker: 'headless', chat: a }, scope, new Set()));
    await value;
    expect(reads).toEqual([]);
  });

  it('fails as bot-stuck, once, when even its display without the regex does not end', async () => {
    const { store } = await server.account();
    const a = crypto.randomUUID();
    expect((await store.batch([root(a), message(a, 'one')], undefined, { unheld: true })).ok).toBe(true);
    const lease = store.retainChat(a);
    expect(await lease.ready).toBeNull();
    const displayed = vi.spyOn(store.evaluation, 'display').mockRejectedValue(new EvaluationStuck('stuck', false));
    store.projections.judge(a);
    await vi.waitFor(() => expect(store.scopeError(a)).toEqual({ ok: false, error: 'bot-stuck' }));
    expect(displayed).toHaveBeenCalledTimes(1);
    lease.release();
  });

  it('is shown with the regex again once what it was judged on changes, or 다시 시도 clears it, and its summary drops the verdict', async () => {
    const { store } = await server.account();
    const [a, persona] = [crypto.randomUUID(), crypto.randomUUID()];
    expect((await store.create('persona', { name: 'Mina', description: '', picture: null }, { id: persona })).ok).toBe(true);
    expect((await store.batch([root(a, persona), message(a, 'one')], undefined, { unheld: true })).ok).toBe(true);
    const lease = store.retainChat(a);
    expect(await lease.ready).toBeNull();
    expect(store.get('summary', summaryId(a))!.value.stuck).toBeUndefined();
    expect(store.projections.verdict(a)).toBeNull();
    store.projections.judge(a);
    await vi.waitFor(() => expect(store.get('summary', summaryId(a))!.value.stuck).toBeDefined());
    await store.update('persona', persona, (value) => ({ ...value, name: 'Luna' }));
    expect(store.projections.verdict(a)).toBeNull();
    store.projections.judge(a);
    expect(store.projections.verdict(a)).not.toBeNull();
    store.projections.clear(a);
    expect(store.projections.verdict(a)).toBeNull();
    await vi.waitFor(() => expect(store.get('summary', summaryId(a))!.value.stuck).toBeUndefined());
    expect(store.projections.get(a)!.summary.stuck).toBeUndefined();
    lease.release();
  });

  it("is no longer judged once the chat's own prompt changes", async () => {
    const { store } = await server.account();
    const a = crypto.randomUUID();
    expect((await store.batch([root(a), message(a, 'one')], undefined, { unheld: true })).ok).toBe(true);
    const lease = store.retainChat(a);
    expect(await lease.ready).toBeNull();
    store.projections.judge(a);
    await vi.waitFor(() => expect(store.get('summary', summaryId(a))!.value.stuck).toBeDefined());
    await store.update('chat', a, (value) => ({ ...value, prompt: crypto.randomUUID() }));
    expect(store.projections.verdict(a)).toBeNull();
    lease.release();
  });

  it('takes 다시 시도 on another device over the verdict this device holds, and never writes it back', async () => {
    const { store, open } = await server.account();
    const a = crypto.randomUUID();
    expect((await store.batch([root(a), message(a, 'one')], undefined, { unheld: true })).ok).toBe(true);
    const lease = store.retainChat(a);
    expect(await lease.ready).toBeNull();
    store.projections.judge(a);
    await vi.waitFor(() => expect(store.get('summary', summaryId(a))!.value.stuck).toBeDefined());
    const phone = await open();
    await phone.pull();
    const held = phone.retainChat(a);
    expect(await held.ready).toBeNull();
    expect(phone.projections.verdict(a)).not.toBeNull();
    phone.projections.clear(a);
    await vi.waitFor(() => expect(phone.get('summary', summaryId(a))!.value.stuck).toBeUndefined());
    await store.pull();
    expect(store.projections.verdict(a)).toBeNull();
    expect((await store.batch([message(a, 'two')])).ok).toBe(true);
    await vi.waitFor(() => expect(store.get('summary', summaryId(a))!.value.preview).toBe('two'));
    expect(store.get('summary', summaryId(a))!.value.stuck).toBeUndefined();
    held.release();
    lease.release();
  });

  it('is passed over by backfill when even its display without the regex does not end', async () => {
    const { store } = await server.account();
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
    expect((await store.batch([root(a), root(b), message(a, 'one'), message(b, 'two')], undefined, { unheld: true })).ok).toBe(true);
    const display = store.evaluation.display.bind(store.evaluation);
    vi.spyOn(store.evaluation, 'display').mockImplementation(async (lane, ...rest) => {
      if (lane.chat !== a) return display(lane, ...rest);
      const regex = !store.projections.verdict(a);
      store.projections.judge(a);
      throw new EvaluationStuck('stuck', regex);
    });
    expect(await saveSummaries(store, [a, b])).toBeNull();
    expect(store.get('summary', summaryId(a))).toBeNull();
    expect(store.get('summary', summaryId(b))!.value).toMatchObject({ preview: 'two' });
  });
});

it('displays a held chat again only for a write that changes what its display was made from, or once the minute has turned', async () => {
  // From the top of the next minute, so none turns under the writes before the one that is stepped to.
  let from = Math.ceil(Date.now() / 60_000) * 60_000;
  const started = performance.now();
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => Math.floor(from + performance.now() - started));
  const { store } = await server.account();
  const a = crypto.randomUUID();
  expect((await store.batch([root(a), message(a, 'one')], undefined, { unheld: true })).ok).toBe(true);
  const lease = store.retainChat(a);
  expect(await lease.ready).toBeNull();
  const before = store.projections.get(a)!;
  const displayed = vi.spyOn(store.evaluation, 'display');
  expect((await store.create('memory', { records: [], chapters: [], state: [], threads: [] }, { id: memoryId(a), parent: a })).ok).toBe(true);
  const after = (await store.projections.evaluate(a))!;
  expect(displayed).not.toHaveBeenCalled();
  expect(after.shown).not.toBe(before.shown);
  expect(after.model.display).toBe(before.model.display);
  // An entry is displayed as it is shown, and not again when the server takes it as shown.
  expect((await store.batch([message(a, 'two')])).ok).toBe(true);
  await vi.waitFor(() => expect(store.get('summary', summaryId(a))!.value.preview).toBe('two'));
  expect((await store.projections.evaluate(a))!.model.display.texts).toEqual(['one', 'two']);
  expect(displayed).toHaveBeenCalledTimes(1);
  from += 60_000;
  const shown = store.projections.get(a)!.shown;
  expect((await store.update('memory', memoryId(a), (value) => ({ ...value, threads: [...value.threads] }))).ok).toBe(true);
  await vi.waitFor(() => expect(store.projections.get(a)!.shown).not.toBe(shown));
  expect(displayed).toHaveBeenCalledTimes(2);
  clock.mockRestore();
  lease.release();
});
