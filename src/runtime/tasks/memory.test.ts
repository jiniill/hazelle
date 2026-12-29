import { describe, expect, it, vi } from 'vitest';
import { serverBackend } from '../store/backend';
import { fold, shown } from '../../model/chat';
import { TokenSnapshot } from '../models/token-calibration';
import { fingerprint } from '../../engine/memory';
import { Scripts } from '../../engine/regex/scripts';
import { memoryId, type Chapter, type MemoryRecord, type MemorySettings } from '../../model/memory';
import { appendUserMessage, editMessage, startChat } from '../chat/chat-log';
import { api } from '../api';
import { setDefaultModel } from '../models/assignment';
import { autoChat } from '../diagnostics/diagnostic-state';
import { EvaluationStuck } from '../evaluation/evaluation';
import * as retrieval from './retrieval';
import { chatMemory } from './memory-read';
import { editRecord, forgetRecord, removeFact, removeFacts, removeThread, restoreFacts, setDefaultMemory, setFact, setThread } from './memory';
import { addPrompt, editPrompt } from '../library/prompts';
import { ObjectStore } from '../store/store';
import { openSession, type Session } from '../session';
import { answerable, inTurn, saying, stubPage, stubRelay, testConnection, testModel, testServer } from '../testing';
import { leaving, memoryView } from './memory-view';
import { importRisuChats } from '../import/move';
import { wouldSend } from '../chat/turn-context';
import { takeTurn } from '../chat/turn';
import { readTool } from '../../engine/import/tool';
import { setModuleAlways } from '../library/modules';
import { noOutcome } from '../scripts/binding';
import { importTool } from '../tools/store';

const server = testServer();

const summary = (what: string, line: string) =>
  JSON.stringify({ records: [{ to: 1, when: null, where: 'the pier', who: ['Luna', 'jin'], what, lines: [{ speaker: 'jin', text: line }], outcome: '', state: [{ about: 'Luna', field: 'place', value: 'the pier' }], opens: ['They meet again tomorrow.'], closes: [] }] });

it('reads a memory panel in one process pass, keeping its counts when the request has no model or slot', () =>
  server.withSession(async (session) => {
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
    const messages = ['one', 'two', 'three', 'four'];
    for (const text of messages) await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text });
    await vi.waitFor(() => expect(session.memory.snapshot().running.has(chat)).toBe(false));
    const missing = await memoryView(session, chat);
    expect(missing?.slot).toBe(false);
    expect(missing?.tokens.recent).toBeGreaterThan(0);
    await answerable(session);
    const apply = vi.spyOn(Scripts.prototype, 'apply');
    try {
      const panel = await memoryView(session, chat);
      expect(panel?.slot).toBe(true);
      expect(panel?.tokens.recent).toBe(missing!.tokens.recent);
      expect(apply.mock.calls.flatMap(([stage, text]) => stage === 'process' ? [text] : [])).toEqual(messages);
    } finally { apply.mockRestore(); }
    await setDefaultMemory(session.store, { on: false });
    expect(await memoryView(session, chat)).toMatchObject({ slot: false, tokens: { recent: missing!.tokens.recent } });
  }));

it.each(['panel', 'chat'])('drops pending calibration when the %s closes before a memory read', (closing) =>
  server.withSession(async (session) => {
    await answerable(session);
    const chat = crypto.randomUUID();
    const lease = session.store.retainChat(chat);
    await lease.ready;
    await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
    const controller = new AbortController();
    const snapshot = session.tokens.snapshot.bind(session.tokens);
    vi.spyOn(session.tokens, 'snapshot').mockImplementationOnce(async (...args) => {
      const result = await snapshot(...args);
      if (closing === 'panel') controller.abort();
      else {
        lease.release();
        // The summary write following startChat holds its own lease until saved.
        await vi.waitFor(() => expect(session.store.scopeState(chat)).toBe('unloaded'));
      }
      return result;
    });
    const read = vi.spyOn(session.store.evaluation, 'read');
    const prompt = vi.spyOn(session.store.evaluation, 'prompt');
    expect(await memoryView(session, chat, controller.signal)).toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(prompt).not.toHaveBeenCalled();
    lease.release();
  }));

describe('Rememberer', () => {
  it('summarizes what a request cannot hold though it is inside the window, in few calls, until nothing leaves and the last message stays raw', () =>
    server.withSession(async (session) => {
      const connection = await session.store.create('connection', { ...testConnection, starred: [{ ...testModel, contextLength: 1600 }] });
      if (!connection.ok) throw new Error(connection.error);
      await setDefaultModel(session.store, 'main', { connection: connection.data.id, model: testModel.id });
      await setDefaultMemory(session.store, { window: 100_000, batch: 300 });
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      for (let index = 0; index < 40; index++) await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: `${index} ${'word '.repeat(40)}` });
      const before = await wouldSend(session, chat, { kind: 'answer' }, undefined, 'view');
      expect(before!.prompt.dropped).toBeGreaterThan(0);
      const log = stubRelay(({ body }) => saying(JSON.stringify({ records: [{ to: String(body).match(/\[#\d+ /g)!.length, when: null, where: null, who: [], what: 'They talk.', lines: [], outcome: '', state: [], opens: [], closes: [] }] })));
      session.memory.check(chat);
      await vi.waitFor(async () => {
        expect(session.memory.snapshot().running.has(chat)).toBe(false);
        expect(leaving((await wouldSend(session, chat, { kind: 'answer' }, undefined, 'view'))!.prompt)).toBe(0);
      }, { timeout: 5000 });
      expect(log.length).toBeLessThanOrEqual(3);
      const messages = fold(session.store.children('entry', chat));
      const covered = chatMemory(session.store, chat).records.flatMap(({ sources }) => sources.map(({ message }) => message));
      expect(covered).not.toContain(messages.at(-1)!.id);
      expect(covered.length).toBeGreaterThanOrEqual(before!.prompt.dropped);
    }));

  it('uses one history pass for a plan, its forecast of dropped messages and the summary it sends', () =>
    server.withSession(async (session) => {
      const connection = await session.store.create('connection', { ...testConnection, starred: [{ ...testModel, contextLength: 1500 }] });
      if (!connection.ok) throw new Error(connection.error);
      await setDefaultModel(session.store, 'main', { connection: connection.data.id, model: testModel.id });
      await setDefaultMemory(session.store, { window: 100_000, batch: 300 });
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      for (let index = 0; index < 40; index++) await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: `${index} ${'word '.repeat(40)}` });
      await vi.waitFor(() => expect(session.memory.snapshot().running.has(chat)).toBe(false));
      const [plans, requests] = [vi.spyOn(session.store.evaluation, 'read'), vi.spyOn(session.store.evaluation, 'prompt')];
      const apply = vi.spyOn(Scripts.prototype, 'apply');
      const log = stubRelay(() => saying(JSON.stringify({ records: [{ to: 1, when: null, where: null, who: [], what: 'They talk.', lines: [], outcome: '', state: [], opens: [], closes: [] }] })));
      try {
        session.memory.check(chat);
        await vi.waitFor(() => expect(log).toHaveLength(1), { timeout: 5000 });
        const reads = plans.mock.calls.filter(([{ asker }]) => asker === 'memory');
        expect(reads[0]?.[2]?.forecast).toBeDefined();
        expect(requests.mock.calls.some(([{ asker }]) => asker === 'memory')).toBe(false);
        expect(apply.mock.calls.filter(([stage]) => stage === 'process')).toHaveLength(40 * reads.length);
      } finally { apply.mockRestore(); }
    }));

  it('summarizes the messages past the window once a reply is saved, and drops a result whose messages changed while it was written, then summarizes them as they are now', () =>
    server.withSession(async (session) => {
      await answerable(session);
      // A window of one token holds only the last message, and a batch of one token summarizes one message at a time.
      await setDefaultMemory(session.store, { window: 1, batch: 1 });
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      const said = crypto.randomUUID();
      await appendUserMessage(session.store, chat, { id: said, text: 'We meet at the pier.' });
      const stream = new TransformStream<Uint8Array, Uint8Array>();
      const writer = stream.writable.getWriter();
      const log = stubRelay(inTurn([saying('Luna waves.'), new Response(stream.readable, { headers: { 'x-relay': 'upstream' } }), saying(summary('jin and Luna meet at the pier at dawn.', 'We meet at the pier at dawn.'))]));
      expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
      await vi.waitFor(() => expect(log).toHaveLength(2));
      expect(session.memory.snapshot().running.get(chat)).toMatchObject({ model: 'M' });

      const message = () => fold(session.store.children('entry', chat))[0]!;
      await editMessage(session.store, chat, message(), 'We meet at the pier at dawn.', null);
      const chunk = { choices: [{ delta: { content: summary('jin and Luna meet at the pier.', 'We meet at the pier.') }, finish_reason: 'stop' }] };
      await writer.write(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`));
      await writer.close();

      await vi.waitFor(() => expect(chatMemory(session.store, chat).records).toHaveLength(1));
      expect(log).toHaveLength(3);
      const memory = chatMemory(session.store, chat);
      expect(memory.records[0]).toMatchObject({ what: 'jin and Luna meet at the pier at dawn.', sources: [{ message: said, version: shown(message()).id }], receipt: { state: 'done', model: 'm' } });
      expect(memory.state).toEqual([{ about: 'Luna', field: 'place', value: 'the pier', record: memory.records[0]!.id }]);
      expect(memory.threads.map(({ text, opened }) => [text, opened])).toEqual([['They meet again tomorrow.', memory.records[0]!.id]]);
      await vi.waitFor(() => expect(session.memory.snapshot().running.size).toBe(0));
      await vi.waitFor(() => expect(session.store.list('stream')).toEqual([]));
      expect(session.store.get('memory', memoryId(chat))?.parent).toBe(chat);
    }));
  it('removes a fact that no longer holds and closes threads named by label and text or by text alone, as changes the new record keeps, never by a silent cut', () =>
    server.withSession(async (session) => {
      await answerable(session);
      await setDefaultMemory(session.store, { window: 1, batch: 1 });
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      const said = crypto.randomUUID();
      const text = 'Luna waits at the pier.';
      await appendUserMessage(session.store, chat, { id: said, text });
      const earlier = { id: 'r0', sources: [{ message: said, version: said }], print: fingerprint([{ role: 'user', text }]), when: null, where: 'the pier', who: ['Luna'], what: 'Luna waits.', lines: [], outcome: '', state: [], opens: ['Luna waits for jin.'], closes: [], receipt: null, at: 0 };
      const thread = { id: crypto.randomUUID(), text: 'Luna waits for jin.', opened: 'r0' };
      const lamp = { id: crypto.randomUUID(), text: 'Luna wants a new lamp.', opened: 'r0' };
      await session.store.create(
        'memory',
        { records: [earlier], chapters: [], state: [{ about: 'Luna', field: 'place', value: 'the pier', record: 'r0' }, { about: 'Luna', field: 'mood', value: 'calm', record: 'r0' }], threads: [thread, lamp] },
        { id: memoryId(chat), parent: chat },
      );
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'jin arrives, and they leave the pier together.' });
      const answer = JSON.stringify({
        records: [{ to: 1, when: null, where: 'the pier', who: ['Luna', 'jin'], what: 'jin arrives and they leave together.', lines: [], outcome: '', state: [{ about: 'Luna', field: 'place', value: null }], opens: [], closes: [`T-${thread.id.slice(0, 8)}: Luna waits for jin.`, 'Luna wants a new lamp.'] }],
      });
      stubRelay(inTurn([saying('Luna smiles.'), saying(answer)]));
      expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
      await vi.waitFor(() => expect(chatMemory(session.store, chat).records).toHaveLength(2));
      const memory = chatMemory(session.store, chat);
      expect(memory.state).toEqual([{ about: 'Luna', field: 'mood', value: 'calm', record: 'r0' }]);
      expect(memory.threads).toEqual([]);
      expect(memory.records[1]).toMatchObject({ state: [{ about: 'Luna', field: 'place', value: null }], closes: ['Luna waits for jin.', 'Luna wants a new lamp.'] });
    }));
  it('keeps the records read before a refused one, leaves the rest of the span raw under the failure, and summarizes from there on 다시 시도', () =>
    server.withSession(async (session) => {
      await answerable(session);
      await setDefaultMemory(session.store, { window: 1, batch: 140 });
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      const ids = Array.from({ length: 7 }, () => crypto.randomUUID());
      for (const [index, id] of ids.entries()) await appendUserMessage(session.store, chat, { id, text: `Scene ${index}. ${'word '.repeat(40)}` });
      const record = (to: number, what: string) => ({ to, when: null, where: null, who: [], what, lines: [], outcome: '', state: [{ about: 'Luna', field: 'place', value: what }], opens: [], closes: [] });
      const bodies: string[] = [];
      stubRelay(({ body }) => {
        bodies.push(String(body));
        const count = bodies.at(-1)!.match(/\[#\d+ /g)!.length;
        return saying(JSON.stringify({ records: bodies.length === 1 ? [record(1, 'first'), record(1, 'again'), record(count, 'rest')] : [record(count, 'rest')] }));
      });
      session.memory.check(chat);
      await vi.waitFor(() => expect(session.memory.snapshot().failed.get(chat)).toMatchObject({ kind: 'invalid', reason: 'order', record: 2, to: 1, after: 1 }));
      const covered = () => chatMemory(session.store, chat).records.map(({ sources }) => sources.map(({ message }) => message));
      expect(covered()).toEqual([[ids[0]]]);
      expect(chatMemory(session.store, chat).state).toMatchObject([{ value: 'first' }]);
      expect(bodies).toHaveLength(1);
      session.memory.retry(chat);
      await vi.waitFor(() => expect(covered()).toHaveLength(2));
      expect(covered()[1]![0]).toBe(ids[1]);
      expect(bodies[1]).not.toContain('Scene 0.');
      expect(session.memory.snapshot().failed.has(chat)).toBe(false);
    }));
  it("summarizes nothing while the chat's prompt holds no 장기 기억 slot, so no message leaves the request for a memory never sent", () =>
    server.withSession(async (session) => {
      await answerable(session);
      await setDefaultMemory(session.store, { window: 1, batch: 1 });
      const made = await addPrompt(session.store, 'no memory', 'conversation');
      if (!made.ok) throw new Error('not saved');
      await editPrompt(session.store, made.data.id, { blocks: made.data.value.blocks.filter((block) => !(block.kind === 'slot' && block.slot === 'memory')) });
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {}, prompt: made.data.id, sendsPrompt: true }, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'We meet at the pier.' });
      const log = stubRelay(inTurn([saying('Luna waves.')]));
      expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
      // A call the saved reply's check or this one planned would be in the log well within a second.
      session.memory.check(chat);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect(log).toHaveLength(1);
      expect(chatMemory(session.store, chat).records).toEqual([]);
    }));
  it('summarizes nothing in a chat whose memory slot a tool holds', () =>
    server.withSession(async (session) => {
      await answerable(session);
      await setDefaultMemory(session.store, { window: 1, batch: 1 });
      const parsed = readTool(new TextEncoder().encode('//@api 1\n//@name keeper\n//@author jin\n//@uses memory'));
      if (!parsed.ok) throw new Error('fixture');
      const added = await importTool(session.store, session.files, parsed.tool);
      if (!added.ok) throw new Error(added.error);
      await setModuleAlways(session.store, added.data.id, true);
      await session.store.update('module', added.data.id, (current) => ({ ...current, takesMemory: true }));
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'We meet at the pier.' });
      const log = stubRelay(inTurn([saying('Luna waves.')]));
      expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
      session.memory.check(chat);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect(log).toHaveLength(1);
      expect(chatMemory(session.store, chat).records).toEqual([]);
    }, { run: async () => noOutcome(), close: () => {} }));

  it("leaves a stale record as it is while the chat's prompt holds no 장기 기억 slot, and still summarizes it again when the user asks", () =>
    server.withSession(async (session) => {
      await answerable(session);
      const made = await addPrompt(session.store, 'no memory', 'conversation');
      if (!made.ok) throw new Error('not saved');
      await editPrompt(session.store, made.data.id, { blocks: made.data.value.blocks.filter((block) => !(block.kind === 'slot' && block.slot === 'memory')) });
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {}, prompt: made.data.id, sendsPrompt: true }, null);
      const said = crypto.randomUUID();
      await appendUserMessage(session.store, chat, { id: said, text: 'We meet at the pier.' });
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Luna waves.' });
      const stale = { id: 'r0', sources: [{ message: said, version: 'older' }], print: 'another text', when: null, where: null, who: [], what: 'They meet.', lines: [], outcome: '', state: [], opens: [], closes: [], receipt: null, at: 0 };
      await session.store.create('memory', { records: [stale], chapters: [], state: [], threads: [] }, { id: memoryId(chat), parent: chat });
      const log = stubRelay(inTurn([saying(summary('jin and Luna meet at the pier.', 'We meet at the pier.'))]));
      session.memory.check(chat);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect(log).toHaveLength(0);

      session.memory.rebuild(chat, 'r0');
      await vi.waitFor(() => expect(chatMemory(session.store, chat).records[0]).toMatchObject({ what: 'jin and Luna meet at the pier.' }));
      expect(log).toHaveLength(1);
    }));
  it('pays for no new summary of a record whose messages only read differently, and makes it again when the user asks', () =>
    server.withSession(async (session) => {
      await answerable(session);
      await setDefaultMemory(session.store, { window: 1, batch: 1 });
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      const said = crypto.randomUUID();
      await appendUserMessage(session.store, chat, { id: said, text: 'We meet at the pier.' });
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Luna waves.' });
      const reread = { id: 'r0', sources: [{ message: said, version: said }], print: 'another text', when: null, where: null, who: [], what: 'They meet.', lines: [], outcome: '', state: [], opens: [], closes: [], receipt: null, at: 0 };
      await session.store.create('memory', { records: [reread], chapters: [], state: [], threads: [] }, { id: memoryId(chat), parent: chat });
      const log = stubRelay(inTurn([saying(summary('jin and Luna meet at the pier.', 'We meet at the pier.'))]));
      session.memory.check(chat);
      await vi.waitFor(() => expect(session.memory.snapshot().running.size).toBe(0));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect([log.length, chatMemory(session.store, chat).records[0]!.what]).toEqual([0, 'They meet.']);

      session.memory.rebuild(chat, 'r0');
      await vi.waitFor(() => expect(chatMemory(session.store, chat).records[0]).toMatchObject({ what: 'jin and Luna meet at the pier.' }));
      expect(log).toHaveLength(1);
    }));
  it("tells a run the evaluation refused under the chat's verdict from one whose own job went silent, under the same bot-stuck, and clears a verdict that stands on 다시 시도, whatever failed", () =>
    server.withSession(async (session) => {
      await answerable(session);
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
      const failed = () => autoChat(session, chat, null, session.memory.snapshot())?.work.failed;
      session.store.projections.judge(chat);
      session.memory.check(chat);
      await vi.waitFor(() => expect(session.memory.snapshot().failed.get(chat)).toEqual({ kind: 'unsaved', failure: { ok: false, error: 'bot-stuck' }, refused: true }));
      expect(failed()).toEqual({ kind: 'unsaved', reason: 'bot-stuck', wrong: null, refused: true, call: null });
      const read = vi.spyOn(session.store.evaluation, 'read').mockRejectedValue(new EvaluationStuck('Evaluation worker stuck', true));
      try {
        expect(session.store.projections.verdict(chat)).not.toBeNull();
        session.memory.retry(chat);
        expect(session.store.projections.verdict(chat)).toBeNull();
        await vi.waitFor(() => expect(failed()).toEqual({ kind: 'unsaved', reason: 'bot-stuck', wrong: null, refused: false, call: null }));
        const clear = vi.spyOn(session.store.projections, 'clear');
        session.store.projections.judge(chat);
        session.memory.retry(chat);
        expect(session.store.projections.verdict(chat)).toBeNull();
        session.memory.retry(chat);
        expect(clear).toHaveBeenCalledTimes(1);
        await vi.waitFor(() => expect(failed()).toEqual({ kind: 'unsaved', reason: 'bot-stuck', wrong: null, refused: false, call: null }));
      } finally { read.mockRestore(); }
    }));

  it('keeps a thread said again as the one thread already open', () =>
    server.withSession(async (session) => {
      await answerable(session);
      await setDefaultMemory(session.store, { window: 1, batch: 1 });
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      const said = crypto.randomUUID();
      const text = 'Luna waits at the pier.';
      await appendUserMessage(session.store, chat, { id: said, text });
      const earlier = { id: 'r0', sources: [{ message: said, version: said }], print: fingerprint([{ role: 'user', text }]), when: null, where: null, who: ['Luna'], what: 'Luna waits.', lines: [], outcome: '', state: [], opens: ['Luna waits for jin.'], closes: [], receipt: null, at: 0 };
      await session.store.create('memory', { records: [earlier], chapters: [], state: [], threads: [{ id: crypto.randomUUID(), text: 'Luna waits for jin.', opened: 'r0' }] }, { id: memoryId(chat), parent: chat });
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'jin is late again.' });
      const answer = JSON.stringify({ records: [{ to: 1, when: null, where: null, who: ['jin'], what: 'jin is late.', lines: [], outcome: '', state: [], opens: ['Luna waits  for jin. '], closes: [] }] });
      stubRelay(inTurn([saying('Luna sighs.'), saying(answer)]));
      expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
      await vi.waitFor(() => expect(chatMemory(session.store, chat).records).toHaveLength(2));
      expect(chatMemory(session.store, chat).threads.map(({ opened }) => opened)).toEqual(['r0']);
    }));
});

describe('a deletion from memory', () => {
  it('answers what it deleted when its first try landed unanswered, so 되돌리기 has it', async () => {
    const { accountId, vaultKey } = await server.account();
    let drop = false;
    const request = async <T,>(...args: Parameters<typeof api>) => {
      const result = await api<T>(...args);
      if (!drop || args[1] !== 'objects/batch') return result;
      drop = false;
      return { ok: false as const, error: 'offline' };
    };
    const store = await ObjectStore.open(accountId, vaultKey, serverBackend(request));
    const chat = crypto.randomUUID();
    await server.hold(store, chat);
    await startChat(store, chat, { title: null, character: null, models: {} }, null);
    const record = { id: 'r0', sources: [], print: 'p', when: null, where: null, who: [], what: 'Luna waits.', lines: [], outcome: '', state: [], opens: [], closes: [], receipt: null, at: 0 };
    const fact = { about: 'Luna', field: 'place', value: 'the pier', record: 'r0' };
    await store.create('memory', { records: [record], chapters: [], state: [fact], threads: [] }, { id: memoryId(chat), parent: chat });

    const unanswered = async <T,>(write: () => Promise<T>) => {
      drop = true;
      const writing = write();
      await vi.waitFor(() => expect(store.waiting()).toBe(true));
      await vi.advanceTimersByTimeAsync(1500);
      return writing;
    };
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      expect(await unanswered(() => removeFact(store, chat, fact))).toEqual({ ok: true, data: fact });
      expect(await unanswered(() => forgetRecord(store, chat, 'r0'))).toEqual({ ok: true, data: record });
      expect(chatMemory(store, chat)).toEqual({ records: [{ ...record, forgotten: true }], chapters: [], state: [], threads: [] });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the state 로어북에 추가 takes', () => {
  it('leaves memory together and comes back under its records, but for a fact set again meanwhile', async () => {
    const { store } = await server.account();
    const chat = crypto.randomUUID();
    await server.hold(store, chat);
    await startChat(store, chat, { title: null, character: null, models: {} }, null);
    const [place, vow, coat] = [{ about: 'Luna', field: 'place', value: 'the pier', record: 'r0' }, { about: 'Luna', field: 'vow', value: 'to wait', record: null }, { about: 'jin', field: 'coat', value: 'grey', record: null }];
    await store.create('memory', { records: [], chapters: [], state: [place, coat, vow], threads: [] }, { id: memoryId(chat), parent: chat });
    const taken = await removeFacts(store, chat, [place, vow]);
    expect(taken).toEqual({ ok: true, data: [place, vow] });
    expect(chatMemory(store, chat).state).toEqual([coat]);
    await setFact(store, chat, { ...vow, value: 'to leave' }, null);
    if (!taken.ok) throw new Error(taken.error);
    expect(await restoreFacts(store, chat, taken.data)).toMatchObject({ ok: true });
    expect(chatMemory(store, chat).state).toEqual([coat, { ...vow, value: 'to leave' }, place]);
    expect(await removeFacts(store, chat, [{ about: 'none', field: 'none' }])).toMatchObject({ ok: false });
  });
});

describe('an edit of memory', () => {
  it('does not bring back a fact or a thread another device deleted meanwhile', async () => {
    const { store, open } = await server.account();
    const chat = crypto.randomUUID();
    await server.hold(store, chat);
    await startChat(store, chat, { title: null, character: null, models: {} }, null);
    const fact = { about: 'Luna', field: 'place', value: 'the pier', record: null };
    const thread = { id: 't0', text: 'They meet again tomorrow.', opened: null };
    await store.create('memory', { records: [], chapters: [], state: [fact], threads: [thread] }, { id: memoryId(chat), parent: chat });
    const other = await open();
    await server.hold(other, chat);
    await removeFact(other, chat, fact);
    await removeThread(other, chat, thread.id);

    expect(await setFact(store, chat, { ...fact, value: 'the lighthouse' }, fact)).toEqual({ ok: false, error: 'gone' });
    expect(await setThread(store, chat, { ...thread, text: 'Tomorrow, at noon.' }, true)).toEqual({ ok: false, error: 'gone' });
    expect(chatMemory(store, chat)).toEqual({ records: [], chapters: [], state: [], threads: [] });
  });
});

describe('a summary picked up after a reload', () => {
  it('is dropped when its messages render differently than the call read them, though their versions are the same', async () => {
    vi.stubGlobal('window', new EventTarget());
    stubPage('hidden');
    const { accountId, vaultKey } = await server.account();
    const open = async () => {
      const opened = await openSession(accountId, vaultKey, 'jin', new AbortController().signal);
      if (!opened.ok) throw new Error(opened.error);
      opened.data.startBackground();
      return opened.data;
    };
    const first = await open();
    await answerable(first);
    await setDefaultMemory(first.store, { window: 1, batch: 1 });
    const chat = crypto.randomUUID();
    await server.hold(first.store, chat);
    await startChat(first.store, chat, { title: null, character: null, models: {}, variables: [['place', 'the pier']] }, null);
    await appendUserMessage(first.store, chat, { id: crypto.randomUUID(), text: 'We meet at {{getvar::place}}.' });
    const provider = new TransformStream<Uint8Array, Uint8Array>();
    const writer = provider.writable.getWriter();
    const log = stubRelay(inTurn([saying('Luna waves.'), new Response(provider.readable, { headers: { 'x-relay': 'upstream' } })]));
    expect(await takeTurn(first, chat, { kind: 'answer' })).toBeNull();
    await vi.waitFor(() => expect(first.store.list('stream').map(({ value, pending }) => [value.for.kind, pending])).toEqual([['memory', undefined]]));
    await vi.waitFor(() => expect(log).toHaveLength(2));
    first.close();

    const second = await open();
    try {
      await server.hold(second.store, chat);
      await vi.waitFor(() => expect(second.memory.snapshot().running.has(chat)).toBe(true));
      await second.store.update('chat', chat, (current) => ({ ...current, variables: [['place', 'the harbor']] }));
      // No key line, so nothing but the print tells the answer from one made of the text as it renders now.
      const answer = JSON.stringify({ records: [{ to: 1, when: null, where: 'the pier', who: ['jin'], what: 'They meet at the pier.', lines: [], outcome: '', state: [], opens: [], closes: [] }] });
      await writer.write(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: answer }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`));
      await writer.close();
      await vi.waitFor(() => expect(second.store.list('stream')).toEqual([]));
      expect(chatMemory(second.store, chat).records).toEqual([]);
    } finally {
      second.close();
    }
  });
});

describe('chapters', () => {
  const said = ['We meet at the pier.', 'Luna waves at jin.', 'jin promises to return.'];
  const chapterAnswer = JSON.stringify({ chapter: { when: null, where: 'the pier', who: ['Luna', 'jin'], what: 'They meet, and jin promises to return.', lines: [{ speaker: 'jin', text: 'jin promises to return.' }], outcome: '' } });
  const fact = { about: 'Luna', field: 'place', value: 'the pier', record: 'r0' };
  const thread = { id: crypto.randomUUID(), text: 'jin returns.', opened: 'r2' };

  // Three records, one message each, under a setting the state and threads fit in and the records only once consolidated.
  async function recorded(session: Session, settings: Partial<MemorySettings>, chapters: (ids: string[]) => Chapter[] = () => [], stale = false) {
    await answerable(session);
    await setDefaultMemory(session.store, { window: 1, batch: 1000, budget: 40, ...settings });
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
    const ids: string[] = [];
    for (const text of said) {
      const id = crypto.randomUUID();
      ids.push(id);
      await appendUserMessage(session.store, chat, { id, text });
    }
    const records = said.map((text, index) => ({ id: `r${index}`, sources: [{ message: ids[index]!, version: stale && index === 0 ? 'older' : ids[index]! }], print: fingerprint([{ role: 'user', text }]), when: null, where: 'the pier', who: ['Luna'], what: `Event ${index}.`, lines: [], outcome: '', state: [], opens: [], closes: [], receipt: null, at: 0 }));
    await session.store.create('memory', { records, chapters: chapters(ids), state: [fact], threads: [thread] }, { id: memoryId(chat), parent: chat });
    await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Will you wait?' });
    return { chat, records };
  }

  it('makes a chapter once memory passes the budget a small model shrinks it to, however large the setting', () =>
    server.withSession(async (session) => {
      const { chat } = await recorded(session, { budget: 100_000 });
      const [small, large] = await Promise.all([session.store.create('connection', { ...testConnection, starred: [{ ...testModel, contextLength: 120 }] }), session.store.create('connection', testConnection)]);
      if (!small.ok || !large.ok) throw new Error('connection');
      await setDefaultModel(session.store, 'main', { connection: small.data.id, model: testModel.id });
      await setDefaultModel(session.store, 'aux', { connection: large.data.id, model: testModel.id });
      const log = stubRelay(inTurn([saying(chapterAnswer)]));
      session.memory.check(chat);
      await vi.waitFor(() => expect(chatMemory(session.store, chat).chapters).toHaveLength(1));
      expect(log).toHaveLength(1);
    }));

  it('summarizes the oldest records again into one chapter from their messages once memory passes its setting, leaving records, state and threads as they are', () =>
    server.withSession(async (session) => {
      const { chat, records } = await recorded(session, {});
      const log = stubRelay(inTurn([saying('Luna smiles.'), saying(chapterAnswer)]));
      expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
      await vi.waitFor(() => expect(chatMemory(session.store, chat).chapters).toHaveLength(1));
      const memory = chatMemory(session.store, chat);
      expect(memory.chapters[0]).toMatchObject({ what: 'They meet, and jin promises to return.', records: [{ id: 'r0', at: 0 }, { id: 'r1', at: 0 }, { id: 'r2', at: 0 }], sources: records.flatMap(({ sources }) => sources) });
      expect([memory.records, memory.state, memory.threads]).toEqual([records, [fact], [thread]]);
      expect(log[1]!.sent.body).toContain('Write no state and no threads');
      await vi.waitFor(() => expect(session.store.list('stream')).toEqual([]));
      expect(log).toHaveLength(2);
    }));

  it('merges chapters that fill the budget into one from their own text, and takes a merged chapter too long to read apart when made again', () =>
    server.withSession(async (session) => {
      const made = (ids: string[]) =>
        ids.map((message, index): Chapter => ({ id: `c${index}`, sources: [{ message, version: message }], print: fingerprint([{ role: 'user', text: said[index]! }]), when: null, where: null, who: [], what: `Chapter ${index}. `.repeat(10), lines: [], outcome: '', receipt: null, at: 0, records: [{ id: `r${index}`, at: 0 }] }));
      const { chat } = await recorded(session, {}, made);
      const merging = stubRelay(inTurn([saying(chapterAnswer)]));
      session.memory.check(chat);
      await vi.waitFor(() => expect(chatMemory(session.store, chat).chapters).toHaveLength(1));
      await vi.waitFor(() => expect(session.store.list('stream')).toEqual([]));
      const merged = chatMemory(session.store, chat).chapters[0]!;
      expect(merged.records.map(({ id }) => id)).toEqual(['r0', 'r1', 'r2']);
      expect(merged.lines).toEqual([{ speaker: 'jin', text: 'jin promises to return.' }]);
      expect(merging[0]!.sent.body).toContain('earlier chapters');
      expect(merging[0]!.sent.body).toContain('Chapter 2.');
      expect(merging[0]!.sent.body).not.toContain('We meet at the pier.');
      expect(merged.print).toBe(fingerprint(said.map((text) => ({ role: 'user', text }))));

      await setDefaultMemory(session.store, { batch: 1, budget: 100_000 });
      session.memory.rebuild(chat, merged.id);
      await vi.waitFor(() => expect(chatMemory(session.store, chat).chapters).toEqual([]));
      expect(chatMemory(session.store, chat).records.map(({ id }) => id)).toEqual(['r0', 'r1', 'r2']);
    }));

  it('makes a chapter of carried records from their own texts, holding no message, and keeps them when the whole memory is made again from the chat', () =>
    server.withSession(async (session) => {
      await answerable(session);
      await setDefaultMemory(session.store, { window: 1, batch: 1000, budget: 40 });
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      const carried = ['Event 0.', 'Event 1.', 'jin promises to return.'].map((what, index): MemoryRecord => ({ id: `c${index}`, sources: [], print: fingerprint([]), when: null, where: 'the pier', who: ['Luna'], what, lines: [], outcome: '', state: [], opens: [], closes: [], receipt: null, at: 0, carried: { name: '등대', span: [index + 1, index + 1] } }));
      const brought = { about: 'jin', field: 'vow', value: 'to return', record: 'c0' };
      await session.store.create('memory', { records: carried, chapters: [], state: [brought], threads: [{ ...thread, opened: 'c2' }] }, { id: memoryId(chat), parent: chat });
      const log = stubRelay(inTurn([saying(chapterAnswer)]));
      session.memory.check(chat);
      await vi.waitFor(() => expect(chatMemory(session.store, chat).chapters).toHaveLength(1));
      await vi.waitFor(() => expect(session.store.list('stream')).toEqual([]));
      const [chapter] = chatMemory(session.store, chat).chapters;
      expect(chapter).toMatchObject({ sources: [], print: fingerprint([]), records: [{ id: 'c0', at: 0 }, { id: 'c1', at: 0 }, { id: 'c2', at: 0 }], lines: [{ speaker: 'jin', text: 'jin promises to return.' }] });
      expect(log[0]!.sent.body).toContain('earlier chapters');
      expect(log[0]!.sent.body).toContain('Event 1.');
      expect(log).toHaveLength(1);

      for (const text of said) await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text });
      await setDefaultMemory(session.store, { batch: 1, budget: 100_000 });
      stubRelay(inTurn([saying(summary('They meet.', 'We meet at the pier.'))]));
      session.memory.rebuild(chat, null);
      await vi.waitFor(() => expect(chatMemory(session.store, chat).records.length).toBeGreaterThan(3));
      const again = chatMemory(session.store, chat);
      expect([again.records.slice(0, 3), again.chapters, again.state.find(({ record }) => record === 'c0')]).toEqual([carried, [chapter], brought]);
    }));

  it('keeps sending a chapter whose message changed, spending nothing on it until the user asks', () =>
    server.withSession(async (session) => {
      const made = (ids: string[]): Chapter[] => [{ id: 'c0', sources: ids.map((message, index) => ({ message, version: index === 0 ? 'older' : message })), print: fingerprint(said.map((text) => ({ role: 'user', text }))), when: null, where: null, who: [], what: 'They meet.', lines: [], outcome: '', receipt: null, at: 0, records: [0, 1, 2].map((index) => ({ id: `r${index}`, at: 0 })) }];
      const { chat } = await recorded(session, { budget: 100_000 }, made, true);
      const log = stubRelay(inTurn([saying(summary('They meet.', 'We meet at the pier.'))]));
      const planned = vi.spyOn(session.tokens, 'snapshot');
      session.memory.check(chat);
      await vi.waitFor(() => expect(planned.mock.calls.some((args) => args[3] === 'memory')).toBe(true));
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(log).toEqual([]);
      const view = await memoryView(session, chat);
      expect([view!.records.get('c0'), view!.stale.get('c0')]).toEqual(['sent', 'changed']);
      expect(leaving((await wouldSend(session, chat, { kind: 'answer' }, undefined, 'view'))!.prompt)).toBe(0);
    }));

  it('merges no chapters under a budget a small model shrinks, since the merge outlives the model', () =>
    server.withSession(async (session) => {
      const made = (ids: string[]) =>
        ids.map((message, index): Chapter => ({ id: `c${index}`, sources: [{ message, version: message }], print: fingerprint([{ role: 'user', text: said[index]! }]), when: null, where: null, who: [], what: `Chapter ${index}. `.repeat(10), lines: [], outcome: '', receipt: null, at: 0, records: [{ id: `r${index}`, at: 0 }] }));
      const { chat } = await recorded(session, { budget: 100_000 }, made);
      const [small, large] = await Promise.all([session.store.create('connection', { ...testConnection, starred: [{ ...testModel, contextLength: 120 }] }), session.store.create('connection', testConnection)]);
      if (!small.ok || !large.ok) throw new Error('connection');
      await setDefaultModel(session.store, 'main', { connection: small.data.id, model: testModel.id });
      await setDefaultModel(session.store, 'aux', { connection: large.data.id, model: testModel.id });
      const log = stubRelay(inTurn([saying(chapterAnswer)]));
      const planned = vi.spyOn(session.tokens, 'snapshot');
      session.memory.check(chat);
      await vi.waitFor(() => expect(planned.mock.calls.some((args) => args[3] === 'memory')).toBe(true));
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(log).toEqual([]);
      expect(chatMemory(session.store, chat).chapters).toHaveLength(3);
    }));

  it('limits chapter source spans by the memory route calibrated allowance, not its native window', () =>
    server.withSession(async (session) => {
      const { chat } = await recorded(session, {});
      const snapshot = session.tokens.snapshot.bind(session.tokens);
      const decisions = vi.spyOn(session.tokens, 'snapshot').mockImplementation(async (...args) => {
        if (args[3] !== 'memory') return snapshot(...args);
        return { ok: true, data: new TokenSnapshot('memory-route', chat, { hard: 40, user: null, output: 0 }, [], { source: 'chat', evidence: 10, centre: 2, lower: 1.5, upper: 2, cold: false }) };
      });
      const log = stubRelay(inTurn([saying('Luna smiles.'), saying(chapterAnswer)]));
      expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
      await vi.waitFor(() => expect(decisions.mock.calls.some((args) => args[3] === 'memory')).toBe(true));
      expect(chatMemory(session.store, chat).chapters).toEqual([]);
      expect(log).toHaveLength(1);
    }));

  it('holds a failed chapter apart and checks again when requested while the previous pass is finishing', () =>
    server.withSession(async (session) => {
      const { chat } = await recorded(session, {});
      let release!: () => void;
      const held = new Promise<void>((resolve) => { release = resolve; });
      let paused = false;
      const snapshot = session.tokens.snapshot.bind(session.tokens);
      vi.spyOn(session.tokens, 'snapshot').mockImplementation(async (...args) => {
        const result = await snapshot(...args);
        // This plan already read the old batch size; it will find no work after the failed chapter.
        if (args[3] === 'memory' && session.memory.snapshot().chapterFailed.has(chat)) {
          paused = true;
          await held;
        }
        return result;
      });
      try {
        stubRelay(inTurn([saying('Luna smiles.'), saying('No chapter today.')]));
        expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
        await vi.waitFor(() => expect(paused).toBe(true));
        expect(session.memory.snapshot().chapterFailed.get(chat)).toMatchObject({ kind: 'invalid', reason: 'no-json' });
        expect(session.memory.snapshot().failed.has(chat)).toBe(false);

        await setDefaultMemory(session.store, { batch: 1, budget: 1_000_000 });
        const log = stubRelay(inTurn([saying(summary('jin asks Luna to wait.', 'Will you wait?'))]));
        session.memory.check(chat);
        session.memory.check(chat);
        release();
        await vi.waitFor(() => expect(chatMemory(session.store, chat).records).toHaveLength(4));
        await vi.waitFor(() => expect(session.memory.snapshot().running.has(chat)).toBe(false));
        expect(chatMemory(session.store, chat).chapters).toEqual([]);
        expect(log).toHaveLength(1);
      } finally { release(); }
    }));

  it('coalesces checks during indexing into another pass without starting a concurrent summary', () =>
    server.withSession(async (session) => {
      const { chat } = await recorded(session, { budget: 1_000_000 });
      const connection = session.store.list('connection')[0]!.id;
      await setDefaultModel(session.store, 'embed', { connection, model: 'm' });
      let release!: () => void;
      const held = new Promise<void>((resolve) => { release = resolve; });
      const indexing = vi.spyOn(retrieval, 'indexRecords').mockImplementation(async () => {
        await held;
        return { ok: true };
      });
      try {
        const log = stubRelay(inTurn([saying('Luna smiles.'), saying(summary('jin asks Luna to wait.', 'Will you wait?'))]));
        expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
        await vi.waitFor(() => expect(indexing).toHaveBeenCalledTimes(1));
        await setDefaultMemory(session.store, { batch: 1 });
        session.memory.check(chat);
        session.memory.check(chat);
        expect(log).toHaveLength(1);
        release();
        await vi.waitFor(() => expect(chatMemory(session.store, chat).records).toHaveLength(4));
        await vi.waitFor(() => expect(indexing).toHaveBeenCalledTimes(2));
        await vi.waitFor(() => expect(session.memory.snapshot().indexing.size).toBe(0));
        await vi.waitFor(() => expect(session.memory.snapshot().running.size).toBe(0));
        expect(log).toHaveLength(2);
      } finally {
        release();
        indexing.mockRestore();
      }
    }));

  it('drops a chapter whose record the user edited while it was written', () =>
    server.withSession(async (session) => {
      const { chat } = await recorded(session, {});
      const stream = new TransformStream<Uint8Array, Uint8Array>();
      const writer = stream.writable.getWriter();
      const log = stubRelay(inTurn([saying('Luna smiles.'), new Response(stream.readable, { headers: { 'x-relay': 'upstream' } })]));
      expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
      await vi.waitFor(() => expect(log).toHaveLength(2));
      await editRecord(session.store, chat, 'r1', { what: 'jin waves back.' });
      await writer.write(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: chapterAnswer }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`));
      await writer.close();
      await vi.waitFor(() => expect(session.store.list('stream')).toEqual([]));
      await vi.waitFor(() => expect(session.memory.snapshot().running.size).toBe(0));
      expect([chatMemory(session.store, chat).chapters, session.memory.snapshot().chapterFailed.size, log.length]).toEqual([[], 0, 2]);
    }));

  const meeting = (ids: string[]): Chapter[] => [
    { id: 'c0', sources: ids.slice(0, 2).map((id) => ({ message: id, version: id })), print: fingerprint(said.slice(0, 2).map((text) => ({ role: 'user', text }))), when: null, where: null, who: [], what: 'They meet.', lines: [], outcome: '', receipt: null, at: 0, records: [{ id: 'r0', at: 0 }, { id: 'r1', at: 0 }] },
  ];

  it('names the records a record inside a chapter is summarized again into when the user asks, and leaves the chapter for the user to make again', () =>
    server.withSession(async (session) => {
      const chapter = meeting;
      const { chat } = await recorded(session, { budget: 1_000_000 }, chapter, true);
      const log = stubRelay(inTurn([saying(summary('jin and Luna meet.', 'We meet at the pier.'))]));
      session.memory.rebuild(chat, 'r0');
      await vi.waitFor(() => expect(chatMemory(session.store, chat).records[0]).toMatchObject({ what: 'jin and Luna meet.' }));
      const memory = chatMemory(session.store, chat);
      expect(memory.chapters[0]!.records).toEqual([{ id: memory.records[0]!.id, at: 0 }, { id: 'r1', at: 0 }]);
      await vi.waitFor(() => expect(session.memory.snapshot().running.size).toBe(0));
      expect(log).toHaveLength(1);
    }));

  it('makes a chapter the user asks for again after its stale records, so their new summaries do not outdate it', () =>
    server.withSession(async (session) => {
      const { chat } = await recorded(session, { budget: 1_000_000 }, meeting, true);
      const again = JSON.stringify({ chapter: { when: null, where: 'the pier', who: ['Luna', 'jin'], what: 'They meet again.', lines: [{ speaker: 'jin', text: 'We meet at the pier.' }], outcome: '' } });
      const log = stubRelay(inTurn([saying(summary('jin and Luna meet.', 'We meet at the pier.')), saying(again)]));
      session.memory.rebuild(chat, 'c0');
      await vi.waitFor(() => expect(chatMemory(session.store, chat).chapters[0]).toMatchObject({ what: 'They meet again.' }));
      const memory = chatMemory(session.store, chat);
      expect(memory.chapters[0]!.records).toEqual([memory.records[0]!, memory.records[1]!].map(({ id, at }) => ({ id, at })));
      expect([memory.records[0]!.what, log.length]).toEqual(['jin and Luna meet.', 2]);
    }));

  it('plans again, with no failure said, a call picked up after a reload that the server holds no longer', async () => {
    vi.stubGlobal('window', new EventTarget());
    stubPage('hidden');
    const { accountId, vaultKey } = await server.account();
    const open = async () => {
      const opened = await openSession(accountId, vaultKey, 'jin', new AbortController().signal);
      if (!opened.ok) throw new Error(opened.error);
      opened.data.startBackground();
      return opened.data;
    };
    const first = await open();
    const { chat } = await recorded(first, {});
    const provider = new TransformStream<Uint8Array, Uint8Array>();
    const log = stubRelay(inTurn([saying('Luna smiles.'), new Response(provider.readable, { headers: { 'x-relay': 'upstream' } }), saying(chapterAnswer)]));
    expect(await takeTurn(first, chat, { kind: 'answer' })).toBeNull();
    await vi.waitFor(() => expect(first.store.list('stream')).toHaveLength(1));
    await vi.waitFor(() => expect(log).toHaveLength(2));
    first.close();

    const served = fetch;
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => (url.includes('/streams/') && (init.method ?? 'GET') === 'GET' ? Promise.resolve(Response.json({ error: 'stream-gone' }, { status: 404 })) : served(url, init)));
    const second = await open();
    try {
      await server.hold(second.store, chat);
      await vi.waitFor(() => expect(chatMemory(second.store, chat).chapters).toHaveLength(1));
      expect(log).toHaveLength(3);
      expect([second.memory.snapshot().failed.has(chat), second.memory.snapshot().chapterFailed.has(chat)]).toEqual([false, false]);
    } finally {
      second.close();
    }
  });

  it('commits a chapter call picked up after a reload as a chapter', async () => {
    vi.stubGlobal('window', new EventTarget());
    stubPage('hidden');
    const { accountId, vaultKey } = await server.account();
    const open = async () => {
      const opened = await openSession(accountId, vaultKey, 'jin', new AbortController().signal);
      if (!opened.ok) throw new Error(opened.error);
      opened.data.startBackground();
      return opened.data;
    };
    const first = await open();
    const { chat } = await recorded(first, {});
    const provider = new TransformStream<Uint8Array, Uint8Array>();
    const writer = provider.writable.getWriter();
    const log = stubRelay(inTurn([saying('Luna smiles.'), new Response(provider.readable, { headers: { 'x-relay': 'upstream' } })]));
    expect(await takeTurn(first, chat, { kind: 'answer' })).toBeNull();
    await vi.waitFor(() => expect(first.store.list('stream').map(({ value, pending }) => [value.for, pending])).toEqual([[expect.objectContaining({ kind: 'memory', chapter: ['r0', 'r1', 'r2'] }), undefined]]));
    await vi.waitFor(() => expect(log).toHaveLength(2));
    const result = first.store.list('stream')[0]!.value.result;
    first.close();

    const second = await open();
    try {
      await server.hold(second.store, chat);
      await vi.waitFor(() => expect(second.memory.snapshot().running.has(chat)).toBe(true));
      await writer.write(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: chapterAnswer }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`));
      await writer.close();
      await vi.waitFor(() => expect(second.store.list('stream')).toEqual([]));
      expect(chatMemory(second.store, chat).chapters.map(({ id, records }) => [id, records.map(({ id }) => id)])).toEqual([[result, ['r0', 'r1', 'r2']]]);
    } finally {
      second.close();
    }
  });

  it('keeps the words of a chapter the user edits while a call making it again is picked up after a reload', async () => {
    vi.stubGlobal('window', new EventTarget());
    stubPage('hidden');
    const { accountId, vaultKey } = await server.account();
    const open = async () => {
      const opened = await openSession(accountId, vaultKey, 'jin', new AbortController().signal);
      if (!opened.ok) throw new Error(opened.error);
      opened.data.startBackground();
      return opened.data;
    };
    const first = await open();
    const { chat } = await recorded(first, { budget: 1_000_000 }, meeting);
    const provider = new TransformStream<Uint8Array, Uint8Array>();
    const writer = provider.writable.getWriter();
    stubRelay(inTurn([new Response(provider.readable, { headers: { 'x-relay': 'upstream' } })]));
    first.memory.rebuild(chat, 'c0');
    await vi.waitFor(() => expect(first.store.list('stream').map(({ pending }) => pending)).toEqual([undefined]));
    first.close();

    const second = await open();
    try {
      await server.hold(second.store, chat);
      await editRecord(second.store, chat, 'c0', { what: 'My own words.' });
      await vi.waitFor(() => expect(second.memory.snapshot().running.has(chat)).toBe(true));
      await writer.write(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: chapterAnswer }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`));
      await writer.close();
      await vi.waitFor(() => expect(second.store.list('stream')).toEqual([]));
      expect(chatMemory(second.store, chat).chapters[0]).toMatchObject({ what: 'My own words.', edited: true });
    } finally {
      second.close();
    }
  });

  it('shows vector storage failures through the existing unsaved indexing failure path', () => server.withSession(async (session) => {
    const { chat } = await recorded(session, { budget: 1_000_000 });
    const connection = session.store.list('connection')[0]!.id;
    const failure = { ok: false, error: 'storage-full' } as const;
    const indexing = vi.spyOn(retrieval, 'indexRecords').mockResolvedValue({ ok: false, failure });
    try {
      await setDefaultModel(session.store, 'embed', { connection, model: 'm' });
      session.memory.check(chat);
      await vi.waitFor(() => expect(session.memory.snapshot().indexFailed.get(chat)).toEqual({ kind: 'unsaved', failure }));
    } finally { indexing.mockRestore(); }
  }));
});

describe('memory moved from Risu', () => {
  it('covers the chat through the last summary, each record from where the one before ended, sent on as Risu sent it', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const said = ['We meet at the pier.', 'Luna waves.', 'jin promises to return.', 'They part.', 'Morning comes.'];
      const messages = said.map((text, index) => ({ role: index % 2 ? ('assistant' as const) : ('user' as const), text, at: index + 1 }));
      const memory = [{ text: 'They meet.', through: 1 }, { text: 'jin promises to return, and they part.', through: 3 }];
      const made = await importRisuChats(session.store, null, [{ title: 'pier', note: null, persona: null, greeting: 0, variables: [], inlays: [], lore: [], loreFolders: [], messages, memory, folder: null }]);
      const chat = made.ok ? made.data[0]! : '';
      await server.hold(session.store, chat);
      const view = (await memoryView(session, chat))!;
      expect(view.setup.on).toBe(true);
      expect(view.memory.records.map(({ what, sources, from }) => [what, sources.length, from])).toEqual([['They meet.', 2, 'risu'], ['jin promises to return, and they part.', 2, 'risu']]);
      expect([...view.records.values()]).toEqual(['sent', 'sent']);
      expect([...view.stale]).toEqual([]);
      const { prompt } = (await wouldSend(session, chat, { kind: 'answer' }, undefined, 'view'))!;
      expect(prompt.memory?.covered).toBe(4);
      expect(leaving(prompt)).toBe(0);
    }));
});
