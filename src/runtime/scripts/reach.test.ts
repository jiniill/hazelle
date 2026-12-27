import { afterEach, expect, it, vi } from 'vitest';
import { readTool } from '../../engine/import/tool';
import type { ChatScope } from '../../engine/render';
import { shown } from '../../model/chat';
import { appendUserMessage, startChat } from '../chat/chat-log';
import { setModuleAlways } from '../library/modules';
import type { Session } from '../session';
import { answerable, inTurn, saying, stubRelay, testServer } from '../testing';
import { importTool } from '../tools/store';
import { RELAY_HEADER } from '../../contracts/http';
import { LIMITS } from '../../tool-api/limits';
import { ScriptReach } from './reach';

const server = testServer();
afterEach(() => vi.unstubAllGlobals());

// A 1×1 PNG's header, which is all the app reads of a picture before the browser draws it.
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);

async function asking(session: Session, sees: boolean) {
  await answerable(session);
  const [connection] = session.store.list('connection');
  await session.store.update('connection', connection!.id, (current) => ({ ...current, starred: current.starred.map((model) => ({ ...model, input: sees ? ['text', 'image'] : ['text'] })) }));
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Go on' });
  const module = await session.store.create('module', { name: 'Looker', description: '', namespace: null, loreFolders: [], regex: [], triggers: [], toggles: [], botModels: true });
  if (!module.ok) throw new Error('fixture');
  const host = new ScriptReach(session, session.scriptInteractions, new AbortController().signal).host(chat, {} as ChatScope, undefined, false);
  return (messages: Hazelle.AskedMessage[]) => host.model('main', messages, { kind: 'module', id: module.data.id });
}

it("sends a plugin's pictures with its message to a model that reads them, and its cache point", () =>
  server.withSession(async (session) => {
    vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 1, height: 1, close: () => {} }));
    const ask = await asking(session, true);
    const log = stubRelay(inTurn([saying('a red coat')]));
    expect(await ask([{ role: 'system', content: 'Tag the outfit.', cache: true }, { role: 'user', content: 'This one.', pictures: [PNG] }])).toMatchObject({ success: true, result: 'a red coat' });
    expect(log[0]!.sent.body).toContain('data:image/png;base64,');
  }));

it("translates a plugin's text with the chat's 번역, into the language its replies are put into unless another is asked, and keeps the call in the chat", () =>
  server.withSession(async (session) => {
    await answerable(session);
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
    await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Go on' });
    const module = await session.store.create('module', { name: 'Looker', description: '', namespace: null, loreFolders: [], regex: [], triggers: [], toggles: [], botModels: true });
    if (!module.ok) throw new Error('fixture');
    const host = new ScriptReach(session, session.scriptInteractions, new AbortController().signal).host(chat, {} as ChatScope, undefined, false);
    const log = stubRelay(inTurn([saying('안녕'), saying('こんにちは')]));
    const heard: string[] = [];
    expect(await host.translate('Hello', null, { kind: 'module', id: module.data.id }, undefined, (text) => heard.push(text))).toMatchObject({ success: true, result: '안녕' });
    expect(heard.at(-1)).toBe('안녕');
    expect(await host.translate('Hello', 'Japanese', { kind: 'module', id: module.data.id })).toMatchObject({ success: true, result: 'こんにちは' });
    expect(log.map(({ sent }) => /Korean|Japanese/.exec(sent.body!)?.[0])).toEqual(['Korean', 'Japanese']);
    expect(shown(session.read.chat(chat).snapshot()!.messages.at(-1)!).calls).toHaveLength(2);
  }));

it('answers no-search before anything is sent where search is asked of a model that searches no web', () =>
  server.withSession(async (session) => {
    await answerable(session);
    const [connection] = session.store.list('connection');
    await session.store.update('connection', connection!.id, (current) => ({ ...current, type: 'groq' }));
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
    const module = await session.store.create('module', { name: 'Looker', description: '', namespace: null, loreFolders: [], regex: [], triggers: [], toggles: [], botModels: true });
    if (!module.ok) throw new Error('fixture');
    const log = stubRelay(inTurn([]));
    const host = new ScriptReach(session, session.scriptInteractions, new AbortController().signal).host(chat, {} as ChatScope, undefined, false);
    expect(await host.model('main', [{ role: 'user', content: 'news' }], { kind: 'module', id: module.data.id }, undefined, undefined, true)).toMatchObject({ success: false, reason: 'no-search' });
    expect(log).toHaveLength(0);
  }));

it('answers no-vision before anything is sent where the model reads no pictures, and failed for one the browser cannot draw', () =>
  server.withSession(async (session) => {
    const ask = await asking(session, false);
    const log = stubRelay(inTurn([]));
    expect(await ask([{ role: 'user', content: 'This one.', pictures: [PNG] }])).toMatchObject({ success: false, reason: 'no-vision' });
    const [connection] = session.store.list('connection');
    await session.store.update('connection', connection!.id, (current) => ({ ...current, starred: current.starred.map((model) => ({ ...model, input: ['text', 'image'] })) }));
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('undecodable')));
    expect(await ask([{ role: 'user', content: 'This one.', pictures: [PNG] }])).toMatchObject({ success: false, reason: 'failed' });
    expect(log).toHaveLength(0);
  }));

it("counts a plugin's calls to a service on the user's device among none of the chat's calls a minute", () =>
  server.withSession(async (session) => {
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
    const module = await session.store.create('module', { name: 'Editor', description: '', namespace: null, loreFolders: [], regex: [], triggers: [], toggles: [], network: true });
    if (!module.ok) throw new Error('fixture');
    const device = vi.spyOn(session.localServices, 'fetch').mockImplementation(() => Promise.resolve(new Response('ok')));
    stubRelay(() => new Response('ok', { headers: { [RELAY_HEADER]: 'upstream' } }));
    const host = new ScriptReach(session, session.scriptInteractions, new AbortController().signal).host(chat, {} as ChatScope, undefined, false);
    const call = (url: string) => host.fetch({ url, method: 'GET', headers: {}, body: null }, module.data.id, undefined, 'file');
    for (let i = 0; i <= LIMITS.modelCallsAMinute.value; i++) expect(await call('http://127.0.0.1:6020/health')).toMatchObject({ ok: true });
    expect(device).toHaveBeenCalledTimes(LIMITS.modelCallsAMinute.value + 1);
    for (let i = 0; i < LIMITS.modelCallsAMinute.value; i++) expect(await call('https://example.org/')).toMatchObject({ ok: true });
    expect(await call('https://example.org/')).toEqual({ ok: false, reason: 'flood' });
  }));

it("holds a plugin that has the chat's 삽화 to a count of its own, so it calls on once the chat's shared calls are spent", () =>
  server.withSession(async (session) => {
    await answerable(session);
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
    const parsed = readTool(new TextEncoder().encode('//@api 1\n//@name atelier\n//@author jin\n//@uses illustrate\n//@uses model'));
    if (!parsed.ok) throw new Error('fixture');
    const holder = await importTool(session.store, session.files, parsed.tool);
    if (!holder.ok) throw new Error(holder.error);
    await setModuleAlways(session.store, holder.data.id, true);
    await session.store.update('module', holder.data.id, (current) => ({ ...current, takesIllustrate: true, botModels: true }));
    const other = await session.store.create('module', { name: 'Looker', description: '', namespace: null, loreFolders: [], regex: [], triggers: [], toggles: [], botModels: true });
    if (!other.ok) throw new Error('fixture');
    stubRelay(() => saying('ok'));
    const host = new ScriptReach(session, session.scriptInteractions, new AbortController().signal).host(chat, {} as ChatScope, undefined, false);
    const ask = (module: string) => host.model('main', [{ role: 'user', content: 'hi' }], { kind: 'module', id: module });
    for (let i = 0; i < LIMITS.modelCallsAMinute.value; i++) expect(await ask(other.data.id)).toMatchObject({ success: true });
    expect(await ask(other.data.id)).toMatchObject({ success: false, reason: 'flood' });
    expect(await ask(holder.data.id)).toMatchObject({ success: true, result: 'ok' });
  }));
