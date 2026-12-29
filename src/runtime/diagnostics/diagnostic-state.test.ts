import { describe, expect, it } from 'vitest';
import { readTool } from '../../engine/import/tool';
import { appendUserMessage, startChat } from '../chat/chat-log';
import { readAutoReport } from '../../contracts/auto-diagnosis';
import { autoChat, stateFacts, cacheCause, cacheFacts, turnFacts } from './diagnostic-state';
import { setFact } from '../tasks/memory';
import { setModuleAlways } from '../library/modules';
import { answerable, testServer } from '../testing';
import { importTool } from '../tools/store';
import { forecastSend, type Sending } from '../chat/turn-context';

const server = testServer();

describe('the state a 문제 진단 reports', () => {
  it('names a plugin and counts the chat, its memory and its request, with none of what was written', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const parsed = readTool(new TextEncoder().encode('//@api 1\n//@name keeper\n//@author jin\n//@version 1.2.3'));
      if (!parsed.ok) throw new Error('fixture');
      const added = await importTool(session.store, session.files, parsed.tool);
      if (!added.ok) throw new Error(added.error);
      await setModuleAlways(session.store, added.data.id, true);
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: 'CANARY', character: null, models: {} }, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'CANARY' });
      await setFact(session.store, chat, { about: 'CANARY', field: 'CANARY', value: 'CANARY', record: null }, null);

      const facts = await stateFacts(session, { kind: 'chat', id: chat });
      const report = JSON.stringify(facts);
      expect(report).not.toContain('CANARY');
      expect(report).not.toContain(chat);
      expect(facts).toMatchObject({
        place: 'chat',
        account: { chats: 1, calls: 'server' },
        facts: {
          messages: 1,
          model: { id: 'm' },
          modules: { items: [{ tool: { name: 'keeper', version: '1.2.3' } }], more: 0 },
          memory: { facts: 1, records: 0 },
          request: { dropped: 0, missing: 0 },
        },
      });

      // Off its list a report would be dropped without a word, so a real request has to read as one.
      const sending = (await forecastSend(session, chat, { kind: 'answer' }, undefined, 'view')) as Sending;
      const auto = { event: 'memory-gap', detail: null, cause: null, version: null, browser: 'chrome', major: 1, os: 'linux', mobile: false, place: null, frames: null, origin: null, screen: 'chat', page: 1, online: true, visible: true, standalone: false, cores: null, memoryGb: null, width: 1, height: 1, language: null, dpr: 1, touch: false, reducedMotion: false, heapMb: null, heapLimitMb: null, net: null, saveData: null, discarded: false, entered: null, translated: false, dom: 1, shadow: 0, errors: 0, stalls: null, trail: [], chat: autoChat(session, chat, sending, session.memory.snapshot()), job: null, script: null, frame: null };
      expect(readAutoReport(auto)).toEqual(auto);
      expect(auto.chat).toMatchObject({ type: expect.any(String), messages: 1, stored: { facts: 1 }, request: { dropped: 0, missing: 0, records: { over: 0, stale: 0 }, shape: { chapters: [], status: {} }, tokens: expect.any(Object) } });
      const unindexed = autoChat(session, chat, null, { ...session.memory.snapshot(), indexFailed: new Map([[chat, { kind: 'embed', reason: 'flood', receipt: null }]]) });
      expect(unindexed?.work.index).toEqual({ kind: 'embed', reason: 'flood', wrong: null, refused: false, call: null });
      expect(JSON.stringify(auto)).not.toContain('CANARY');
      expect(JSON.stringify(auto)).not.toContain('keeper');
    }));
});

it("counts the rooms plugins keep under the chat's messages and the plugins keeping them, never another chat's", () =>
  server.withSession(async (session) => {
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
    const rooms = new Map([['maid', { chat, rows: new Map([['a', 40], ['b', 80]]) }], ['memo', { chat, rows: new Map([['a', 20]]) }], ['other', { chat: 'elsewhere', rows: new Map([['c', 10]]) }]]);
    expect(autoChat({ ...session, tools: { ...session.tools, rooms: () => rooms } }, chat, null, session.memory.snapshot())?.rooms).toEqual({ kept: 3, plugins: 2 });
  }));

it('names a failed turn by its api code, or by the kind of its step\'s own failure', () => {
  expect(turnFacts({ kind: 'unsent', failure: { ok: false, error: 'conflict' } })).toEqual({ reason: 'conflict', tokens: null, budget: null });
  expect(turnFacts({ kind: 'untranslated', failure: { kind: 'tokenizer' } })).toEqual({ reason: 'tokenizer', tokens: null, budget: null });
});

it('reports a cache break by what proves it, and leaves out one that only expired', () => {
  const made = (kind: string, read = 10) => ({ parts: [{ change: 'changed' }], removed: [], written: 5, tail: 1, prefix: false, against: { read, of: 20, broken: { kind } } }) as never;
  const causes = { missing: 0, parts: [{ causes: [{ kind: 'unknown' }, { kind: 'tag', tag: 'CANARY', before: 'CANARY', after: 'CANARY' }] }] } as never;
  expect(cacheCause(made('expired'), null)).toBeNull();
  expect(cacheCause(made('changed', 18), null)).toBeNull();
  expect(cacheCause(made('changed', 17), null)).toBe('changed');
  expect(cacheCause(made('changed'), null)).toBe('changed');
  expect(cacheCause(made('changed'), causes)).toBe('tag');
  for (const kind of ['model', 'account', 'reasoning', 'far']) {
    expect(cacheCause(made(kind), causes)).toBe(kind);
    expect(cacheFacts(made(kind), causes)).toMatchObject({ broken: kind, causes: { tag: 1 } });
  }
  expect(cacheCause(made('off'), causes)).toBeNull();
  const facts = cacheFacts(made('changed'), causes);
  expect(facts).toMatchObject({ broken: 'changed', read: 10, of: 20, changes: { changed: 1 }, causes: { tag: 1, unknown: 1 } });
  expect(JSON.stringify(facts)).not.toContain('CANARY');
});
