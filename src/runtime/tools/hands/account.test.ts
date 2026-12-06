import { expect, it, vi } from 'vitest';
import { blankCard } from '../../../engine/import/card';
import { readTool } from '../../../engine/import/tool';
import { appendUserMessage, startChat } from '../../chat/chat-log';
import { keepAttachments } from '../../files/attachments';
import { setRoles, setSpeech, setTranslate, setTranslatorNote, setVoices } from '../../library/characters';
import { createFolder } from '../../library/folders';
import { setModuleAlways } from '../../library/modules';
import { setGrant } from '../../library/pack';
import { addPersona } from '../../library/personas';
import { scopeFor } from '../../scripts/selection';
import type { Session } from '../../session';
import { setFeatureAt } from '../../tasks/features';
import { answerable, testServer } from '../../testing';
import { inProcessTools } from '../../testing/tool-transport';
import { ToolHost } from '../host';
import { importTool } from '../store';
import { account, setupOf } from './account';

const server = testServer();
const made = async (result: Promise<{ ok: true; data: { id: string } } | { ok: false; error: string }>) => {
  const saved = await result;
  if (!saved.ok) throw new Error(saved.error);
  return saved.data.id;
};
async function plugin(session: Session) {
  const read = readTool(new TextEncoder().encode('//@api 1\n//@name test\n//@author jin\n//@version 1\n//@description Notes\n//@uses chats\n//@uses modules\n//@page Open'));
  if (!read.ok) throw new Error(read.failure.kind);
  const module = await made(importTool(session.store, session.files, read.tool).then((saved) => (saved.ok ? { ok: true as const, data: saved.data } : saved)));
  await setModuleAlways(session.store, module, true);
  return module;
}
async function chatWith(session: Session, value: Partial<Parameters<typeof startChat>[2]>) {
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {}, ...value }, null);
  return chat;
}
// A page of the plugin on chat, its api once loaded.
async function opened(session: Session, module: string, chat: string) {
  const transport = inProcessTools(() => {});
  const host = new ToolHost(session, { pages: session.scriptPages, journal: session.scriptJournal, turn: () => null, drawings: { landed: () => {} } }, transport.open);
  const close = host.page(module, { window: {} as Window, chat, theme: 'dark', colors: { page: '', surface: '', line: '', text: '', muted: '', accent: '', onAccent: '', current: '', warn: '' }, close: () => {} });
  await vi.waitFor(() => expect(transport.frames[0]?.api).not.toBeNull());
  return { api: transport.frames[0]!.api!, close: () => { close(); host.close(); } };
}

it('tells a persona\'s 별명, modules and shelf, a character\'s 별명, picture and 고정 페르소나, and where each plugin is on', () => server.withSession(async (session) => {
  const { store } = session;
  const module = await plugin(session);
  const sea = await made(createFolder(store, 'persona', 'Sea', null));
  const jin = await made(addPersona(store, { name: 'Jin', alias: ' 학원 ', description: '', picture: 'data:jin', modules: [module, 'gone'], folder: sea }));
  const ann = await made(addPersona(store, { name: 'Ann', description: '', picture: null }));
  const mira = await made(store.create('character', { card: blankCard('Mira'), folder: null, loreFolders: [], alias: 'Sailor', persona: jin, modules: [module] }));
  const file = await session.files.save([new Uint8Array([1])]);
  if (!file.ok) throw new Error(file.error);
  await made(store.create('avatar', { type: 'image/webp', size: 1, thumb: 'data:mira', file: file.data[0]! }, { parent: mira }));
  const told = account(store);
  expect(told.personas.find(({ id }) => id === jin)).toMatchObject({ alias: '학원', picture: 'data:jin', modules: [module] });
  expect(told.personas.find(({ id }) => id === ann)).toMatchObject({ alias: null, modules: [] });
  expect(told.characters).toEqual([{ id: mira, name: 'Mira', alias: 'Sailor', picture: 'data:mira', persona: jin }]);
  expect(told.personaShelf.folders).toEqual([{ id: sea, name: 'Sea', folders: [], personas: [jin] }]);
  const loose = told.personaShelf.loose.map((id) => told.personas.find((persona) => persona.id === id)!.name);
  expect([loose.includes('Ann'), loose.includes('Jin'), loose]).toEqual([true, false, loose.toSorted((a, b) => a.localeCompare(b, 'ko'))]);
  expect(told.plugins).toMatchObject([{ id: module, description: 'Notes', author: 'jin', always: true, on: { prompts: [], characters: [mira], personas: [jin] } }]);
}));

it('tells a chat\'s character and persona by id, its title, 즐겨찾기, folder and origin, and lists the chats of no character', () => server.withSession(async (session) => {
  const { store } = session;
  await answerable(session);
  const module = await plugin(session);
  await setGrant(store, module, 'chats', true);
  const jin = await made(addPersona(store, { name: 'Jin', alias: '학원', description: 'A reader', picture: 'data:jin' }));
  const mira = await made(store.create('character', { card: { ...blankCard('Mira'), nickname: 'Mi' }, folder: null, loreFolders: [] }));
  const folder = await made(createFolder(store, { chats: mira }, 'Trips', null));
  const chat = await chatWith(session, { character: mira, persona: jin, starred: true, folder, origin: { id: 'gone', name: 'Old', after: null, shared: 0 } });
  const loose = await chatWith(session, { title: 'Loose' });
  const { api, close } = await opened(session, module, chat);
  try {
    expect(api.page!.chat).toMatchObject({
      id: chat, character: { id: mira, name: 'Mira', nickname: 'Mi', description: '' }, persona: { id: jin, name: 'Jin', alias: '학원', description: 'A reader', picture: 'data:jin' },
      title: 'Old · 사본', starred: true, folder: { id: folder, name: 'Trips' }, origin: { id: 'gone', name: 'Old', after: null },
    });
    await vi.waitFor(async () => expect(await api.chats(null)).toMatchObject([{ id: loose, name: 'Loose', starred: false, folder: null, origin: null }]));
    expect(await api.chats(mira)).toMatchObject([{ id: chat, starred: true, folder: { id: folder, name: 'Trips' } }]);
  } finally { close(); }
}));

it('tells how a chat translates and reads aloud, its 기능 and 웹 검색, which calls have a model, and its character\'s display and answers', () => server.withSession(async (session) => {
  const { store } = session;
  await answerable(session);
  const mira = await made(store.create('character', { card: blankCard('Mira'), folder: null, loreFolders: [], decor: false, pictures: { peek: 30 }, look: 'study', backdrop: { off: true, veil: 'low' }, keepThoughts: true, cardWrites: false }));
  const voice = { connection: 'c', id: 'v1', name: 'Aria' };
  await setTranslate(store, null, { replies: true, replyLanguage: 'Japanese' });
  await setTranslatorNote(store, null, 'Keep names');
  await setFeatureAt(store, { kind: 'settings' }, 'speech', true);
  await setSpeech(store, null, { auto: true, parts: ['dialogue'], as: { kind: 'language', language: 'English' } });
  await setVoices(store, mira, { voice });
  await setRoles(store, mira, [{ name: 'Rook', voice: { ...voice, name: 'Bram' } }]);
  const chat = await chatWith(session, { character: mira, note: 'Stay calm', webSearch: true });
  const setup = setupOf(store, store.get('chat', chat)!.value, scopeFor(session, chat));
  expect(setup).toMatchObject({
    authorNote: 'Stay calm', webSearch: true, features: { translate: true, speech: true, preread: false },
    translate: { replies: true, input: false, reverse: false, replyLanguage: 'Japanese', inputLanguage: 'English', note: 'Keep names' },
    speech: { auto: true, parts: ['dialogue'], original: false, language: 'English', voice: 'Aria', narrator: null, speakers: [{ name: 'Rook', voice: 'Bram' }] },
    character: { botStyle: false, pictures: { fold: true, peek: 30, widest: null }, look: '밝은 서재', backdrop: { shown: false, veil: 'low', blur: null }, keepThoughts: true, editCard: false, botModels: null },
  });
  expect(setupOf(store, { title: null, character: null, models: {} }, scopeFor(session, chat)).character).toBeNull();
}));

it('reads another chat\'s setup, portraits, pictures, versions and details under 다른 채팅 읽기, and the user\'s modules under 모듈 만들기', () => server.withSession(async (session) => {
  const { store } = session;
  await answerable(session);
  const module = await plugin(session);
  const open = await chatWith(session, {});
  const past = await chatWith(session, { webSearch: true });
  await appendUserMessage(store, past, { id: crypto.randomUUID(), text: 'old words' });
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const saved = await session.files.save([bytes]);
  if (!saved.ok) throw new Error(saved.error);
  await keepAttachments(store, past, [{ name: 'pic', type: 'image/png', size: 4, file: saved.data[0]! }], []);
  const plain = { regex: [], triggers: [], toggles: [], description: 'Rain', namespace: null, loreFolders: [] };
  const weather = await made(store.create('module', { ...plain, name: 'Weather' }));
  const own = await made(store.create('module', { ...plain, name: 'Own', madeBy: module }));
  const { api, close } = await opened(session, module, open);
  try {
    await setGrant(store, module, 'chats', true);
    await setGrant(store, module, 'modules', false);
    const read = await api.read(past);
    expect((await read.setup()).webSearch).toBe(true);
    expect(await read.portraits()).toEqual(expect.any(Array));
    expect(await read.inlay('pic')).toEqual({ type: 'image/png', bytes });
    const said = store.foldedChat(past).messages.at(-1)!.id;
    expect(await read.versions(said)).toMatchObject({ id: said, shown: 0, versions: [{ version: said, raw: 'old words' }] });
    expect(await read.details({ id: said, version: said })).toMatchObject({ tools: [], pictures: [] });
    expect([await read.file('gone'), await read.asset('gone')]).toEqual([null, null]);
    expect(await api.libraryModules()).toBeNull();
    await setGrant(store, module, 'modules', true);
    const modules = await api.libraryModules();
    expect(modules?.map(({ id, made, on }) => [id, made, on])).toEqual([[own, true, { prompts: [], characters: [], personas: [] }], [weather, false, { prompts: [], characters: [], personas: [] }]]);
    expect(modules?.[1]).toMatchObject({ always: false, file: { name: 'Weather', description: 'Rain' }, assets: [] });
  } finally { close(); }
}));
