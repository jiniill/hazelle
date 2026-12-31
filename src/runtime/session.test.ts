import { describe, expect, it, vi } from 'vitest';
import { resolveConnection } from '../connectors/registry';
import type { Connection } from '../connectors/types';
import { STARTER_CHARACTER_ID } from '../model/library';
import { openSession } from './session';
import { firstTurns } from '../model/turns';
import { appendUserMessage, startChat } from './chat/chat-log';
import { fetchApi } from './api';
import { accountSettings } from './account-settings';
import { editPersona } from './library/personas';
import { autoDiagnose, setDiagnosisSharing } from './diagnostics/auto-diagnosis';
import { setPulseSharing } from './service/pulse';
import { answerable, saying, stubBrowser, stubPage, stubRelay, testServer, upstream } from './testing';
import { fold, shown } from '../model/chat';
import { takeTurn } from './chat/turn';
import { setCallRoute } from './models/relay';

const server = testServer();

const copilot: Connection = { type: 'copilot', label: 'Copilot', baseUrl: null, protocol: null, accounts: [{ id: 'key', secret: 'gho_x', name: 'jin' }], turns: firstTurns('group', 'key'), starred: [] };
const USER = 'https://api.github.com/copilot_internal/user';
const EXCHANGE = 'https://api.github.com/copilot_internal/v2/token';
const MODELS = 'https://api.githubcopilot.com/models';
const unlimited = { quota_snapshots: { premium_interactions: { unlimited: true } } };

describe('session', () => {
  it('drops its tokens and model lists on close, and keeps none from a trade answered after it', () =>
    server.withSession(async (session) => {
      // The session closes while the second trade is on its way, so its answer arrives after close.
      const log = stubRelay(({ url, headers }) => {
        if (headers.authorization === 'Bearer gho_other') session.close();
        return url === EXCHANGE ? upstream(200, { token: 'tid', expires_at: Math.floor(Date.now() / 1000) + 1800 }) : upstream(200, url === USER ? unlimited : { data: [] });
      });
      const resolved = resolveConnection(copilot)!;
      expect(await session.credentials.get(resolved, copilot.accounts[0]!.secret)).toEqual({ ok: true, credential: 'tid' });
      expect(await session.catalogs.load(copilot)).toEqual({ ok: true, models: [] });

      const trading = session.credentials.get(resolved, 'gho_other');
      const stopped = { ok: false, failure: { kind: 'stopped' } };
      expect(await trading).toEqual(stopped);
      expect(await session.credentials.get(resolved, copilot.accounts[0]!.secret)).toEqual(stopped);
      expect(await session.catalogs.load(copilot)).toEqual(stopped);
      expect(log.map((call) => call.sent.url)).toEqual([EXCHANGE, USER, MODELS, EXCHANGE]);
    }));

  it('reports the starter only to the open that added her', async () => {
    vi.stubGlobal('window', new EventTarget());
    stubPage('hidden');
    const { accountId, vaultKey } = await server.account();
    const starter = { name: '아린', description: '', greeting: '안녕', picture: async () => new Uint8Array() };
    for (const expected of [STARTER_CHARACTER_ID, null]) {
      const opened = await openSession(accountId, vaultKey, 'jin', new AbortController().signal, undefined, undefined, { starter });
      if (!opened.ok) throw new Error(opened.error);
      try {
        expect(opened.data.addedStarter).toBe(expected);
        expect(opened.data.store.get('character', STARTER_CHARACTER_ID)?.value.card.name).toBe('아린');
      } finally {
        opened.data.close();
      }
    }
  });

  it('begins a new account with every offer’s switch on and none left to answer', () =>
    server.withSession(async (session) => {
      expect(accountSettings(session.store)).toMatchObject({ ink: true, seen: { offers: ['ink'] } });
    }));

  it('opens with each sort’s default prompt', () =>
    server.withSession(async (session) => {
      const prompts = session.read.kind('prompt').snapshot();
      const settings = session.read.settings.snapshot();
      const named = (id: string | undefined) => prompts.find((prompt) => prompt.id === id)?.value.name;
      expect([prompts.length, named(settings.prompt), named(settings.translatePrompt), named(settings.memoryPrompt), named(settings.illustratePrompt), named(settings.mascotPrompt)]).toEqual([5, '기본 대화', '기본 번역', '기본 기억', '기본 삽화', '기본 마스코트']);
    }));

  it('gives the same summaries until the store changes', () =>
    server.withSession(async (session) => {
      const first = session.read.chats.snapshot();
      expect(session.read.chats.snapshot()).toBe(first);
      const chat = await session.store.create('chat', { title: null, character: null, models: {} });
      const next = session.read.chats.snapshot();
      expect(next).not.toBe(first);
      expect(next.map((item) => item.id)).toEqual([chat.ok && chat.data.id]);
      expect(session.read.chats.snapshot()).toBe(next);
    }));

  it("updates a chat's preview when its messages or its persona dependency change", () =>
    server.withSession(async (session) => {
      const { store } = session;
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(store, chat, { title: null, character: null, models: {} }, null);
      await appendUserMessage(store, chat, { id: crypto.randomUUID(), text: '{{user}}, hello' });
      expect(session.read.chat(chat).snapshot()?.preview).toBe('jin, hello');
      await editPersona(store, store.get('chat', chat)!.value.persona!, { name: 'Mina' });
      expect(session.read.chat(chat).snapshot()?.preview).toBe('Mina, hello');
      await appendUserMessage(store, chat, { id: crypto.randomUUID(), text: 'bye, {{user}}' });
      expect(session.read.chat(chat).snapshot()?.preview).toBe('bye, Mina');
    }));

  it('sends the page-load mark once and labels calls only while the account’s switch is on, and none once closed', async () => {
    const label = { kind: 'call', role: 'chat', type: 'openai', model: 'gpt-5' } as const;
    const sent: (string | undefined)[] = [];
    const call = () => fetchApi('objects?since=0', { pulse: label });
    await server.withSession(async (session) => {
      const fetch = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
        sent.push((init.headers as Record<string, string>)['x-hazelle-pulse']);
        return fetch(url, init);
      });
      await session.store.pull();
      await session.store.pull();
      await setPulseSharing(session.store, false);
      await call();
      await setPulseSharing(session.store, true);
      await call();
    });
    await call();
    expect(sent).toEqual(['seen', undefined, undefined, undefined, undefined, 'chat openai gpt-5', undefined]);
  });

  it('sends an automatic report only while an account’s switch is on, and none once closed', async () => {
    const sent: string[] = [];
    const reported = () => sent.filter((url) => url === '/api/diagnoses').length;
    await server.withSession(async (session) => {
      const fetch = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
        sent.push(url);
        return fetch(url, init);
      });
      stubBrowser('test');
      await setDiagnosisSharing(session.store, false);
      autoDiagnose({ event: 'turn-failed', detail: 'gone' });
      expect(reported()).toBe(0);
      await setDiagnosisSharing(session.store, true);
      autoDiagnose({ event: 'turn-failed', detail: 'gone' });
      expect(reported()).toBe(1);
    });
    autoDiagnose({ event: 'turn-failed', detail: 'unsent' });
    expect(reported()).toBe(1);
  });
});

it('sends an account’s turn from the browser under 직접 요청, through no stream and with no marker', () =>
  server.withSession(async (session) => {
    await answerable(session);
    await setCallRoute(session.store, 'browser');
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
    await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
    const relayed = globalThis.fetch;
    const sent: string[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      sent.push(url);
      return url.startsWith('https://') ? Promise.resolve(saying('안녕')) : relayed(url, init);
    });
    await takeTurn(session, chat, { kind: 'answer' });
    expect(shown(fold(session.store.children('entry', chat))[1]!)).toMatchObject({ text: '안녕', receipt: { state: 'done' } });
    expect(sent.filter((url) => url.startsWith('https://'))).toHaveLength(1);
    expect(sent.filter((url) => url.startsWith('/api/streams') || url === '/api/relay')).toEqual([]);
    expect(session.store.list('stream')).toEqual([]);
  }));
