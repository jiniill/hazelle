import { describe, expect, it, vi } from 'vitest';
import { fold, shown, type Chat, type Message } from '../../model/chat';
import { textTranslation } from '../../model/library';
import { appendUserMessage, startChat } from '../chat/chat-log';
import { RELAY_HEADER } from '../../contracts/http';
import { answerable, inTurn, saying, stubPage, stubRelay, testConnection, testModel, testServer } from '../testing';
import { createCharacter, setOwnTranslate, setTranslate, setTranslatorNote, translateSwitches } from '../library/characters';
import { setDefaultModel } from '../models/assignment';
import { setToolModel, setToolNote, translate, toolTranslatorOf, translatorOf, translateOnTool, translateText, type Translating } from './translate';
import { takeTurn } from '../chat/turn';
import { SHARED_CHAT } from './features';
import { evaluateChat, translationInput } from '../chat/chat-context';
import { draftTranslatorNote } from './translator-note';
import { openSession, type Session } from '../session';

const server = testServer();

describe('Translator', () => {
  it('translates a reply received here, though its chat was left before the bot’s onOutput ended', () =>
    server.withSession(async (session) => {
      await answerable(session);
      await setTranslate(session.store, null, { replies: true });
      const chat = crypto.randomUUID();
      const lease = session.store.retainChat(chat);
      await lease.ready;
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Hi' });
      const stream = new TransformStream<Uint8Array, Uint8Array>();
      const writer = stream.writable.getWriter();
      const log = stubRelay(inTurn([new Response(stream.readable, { headers: { 'x-relay': 'upstream' } }), saying('안녕, 여행자.')]));
      // The bot's onOutput runs past the moment the reply lets its chat go.
      vi.spyOn(session.scriptTurns, 'ended').mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 50)));
      const screen = vi.fn();
      const leave = session.talk.subscribe(screen);
      const turn = takeTurn(session, chat, { kind: 'answer' });
      await writer.write(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Hello, traveler."}}]}\n\n'));
      await vi.waitFor(() => expect(session.talk.snapshot(chat)?.text).toBe('Hello, traveler.'));
      expect(log).toHaveLength(1);
      expect(await takeTurn(session, chat, { kind: 'answer' })).toEqual({ kind: 'busy' });
      leave();
      lease.release();
      screen.mockClear();
      await writer.write(new TextEncoder().encode('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'));
      expect(await turn).toBeNull();

      await vi.waitFor(() => expect(log).toHaveLength(2));
      await vi.waitFor(() => expect(session.translator.snapshot().live.size).toBe(0));
      expect(screen).not.toHaveBeenCalled();
      await server.hold(session.store, chat);
      expect(shown(fold(session.store.children('entry', chat))[1]!).translation?.text).toBe('안녕, 여행자.');
    }));

  it('holds a received reply awaited from its save until its translation starts', () =>
    server.withSession(async (session) => {
      await answerable(session);
      await setTranslate(session.store, null, { replies: true });
      const chat = crypto.randomUUID();
      const lease = session.store.retainChat(chat);
      await lease.ready;
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Hi' });
      stubRelay(inTurn([saying('Hello, traveler.'), saying('안녕, 여행자.')]));
      let ended = () => {};
      vi.spyOn(session.scriptTurns, 'ended').mockImplementation(() => new Promise((resolve) => { ended = () => resolve(); }));
      expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
      const reply = shown(fold(session.store.children('entry', chat))[1]!).id;
      expect(session.translator.snapshot().awaited).toEqual(new Set([reply]));
      const states: Translating[] = [];
      const leave = session.translator.subscribe(() => states.push(session.translator.snapshot()));
      ended();
      await vi.waitFor(() => expect(session.translator.snapshot().awaited.size).toBe(0));
      expect(states[0]).toMatchObject({ awaited: new Set(), live: new Map([[reply, { text: '' }]]) });
      leave();
      lease.release();
    }));

  it('passes over a received reply with nothing to translate of it: nothing displayed of it, or with 화면 정규식 전 텍스트 번역 on no text', () =>
    server.withSession(async (session) => {
      await answerable(session);
      await setTranslate(session.store, null, { replies: true });
      const character = crypto.randomUUID();
      await createCharacter(session.store, 'Mira', character);
      await session.store.update('character', character, (current) => ({ ...current, statusScripts: ['box'], card: { ...current.card, regex: [{ id: 'box', name: '', find: '\\[HP (\\d+)\\]', replace: '<div>HP $1</div>', stage: 'display' as const, flags: '<no_end_nl>' }] } }));
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character, models: {} }, null);
      const log = stubRelay(inTurn([saying('[HP 7]'), saying('[HP 6]'), saying('[체력 6]')]));
      const received = async () => {
        expect(await takeTurn(session, chat, { kind: 'send', text: 'Hi' })).toBeNull();
        await vi.waitFor(() => expect(session.translator.snapshot()).toMatchObject({ awaited: new Set(), live: new Map() }));
        return shown(fold(session.store.children('entry', chat)).at(-1)!).translation;
      };
      // Its status window's script took every word the display would show.
      expect(await received()).toBeUndefined();
      expect(log).toHaveLength(1);
      await setTranslate(session.store, null, { ofSource: true });
      expect(await received()).toMatchObject({ text: '[체력 6]', of: 'source' });
    }));

  it('leaves a reply received before the switch went on to 번역', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      const opened = { title: null, character: null, models: {} };
      await startChat(session.store, chat, opened, null);
      const log = stubRelay(inTurn([saying('Hello'), saying('안녕')]));
      await takeTurn(session, chat, { kind: 'answer' });
      await setTranslate(session.store, null, { replies: true });
      expect(session.translator.snapshot().live.size).toBe(0);
      expect(log).toHaveLength(1);
      const messages = () => fold(session.store.children('entry', chat));
      session.translator.translate(chat, shown(messages()[0]!), translationInput(session, chat, opened, messages(), { kind: 'message', index: 0 }));
      await vi.waitFor(() => expect(shown(messages()[0]!).translation?.text).toBe('안녕'));
    }));

  it('does not translate the latest reply of a chat it opens', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      const opened = { title: null, character: null, models: {} };
      await startChat(session.store, chat, opened, null);
      const log = stubRelay(inTurn([saying('Hello')]));
      await takeTurn(session, chat, { kind: 'answer' });
      await setTranslate(session.store, null, { replies: true });
      const read = session.read.screen(chat, session.talk, session.illustrator, session.translator, { chat: opened, messages: [] }, session.display);
      const leave = read.subscribe(() => {});
      await vi.waitFor(() => expect(read.snapshot().display.texts).toEqual(['Hello']));
      expect(session.translator.snapshot().live.size).toBe(0);
      expect(log).toHaveLength(1);
      leave();
    }));

  it('leaves a new chat’s greeting to 번역', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const card = { name: 'Luna', nickname: null, description: '', personality: '', scenario: '', greetings: ['Hello'], exampleDialogue: '', additionalText: '', systemPrompt: '', postHistoryInstructions: '', creatorNotes: '', creator: '', version: '', tags: [], variables: [], toggles: [], utility: false, bias: [], regex: [], triggers: [], loreSettings: { scanDepth: null, tokenBudget: null, recursive: null, fullWordMatching: null } };
      const created = await session.store.create('character', { card, folder: null, loreFolders: [] });
      const character = created.ok ? created.data.id : '';
      await setTranslate(session.store, character, { replies: true });
      const chat = crypto.randomUUID();
      const opened = { title: null, character, models: {} };
      const version = crypto.randomUUID();
      const messages: Message[] = [{ id: version, role: 'assistant', at: 0, selected: 0, versions: [{ id: version, seed: version, text: 'Hello', receipt: null, edited: false, at: 0 }] }];
      const log = stubRelay(() => saying('안녕'));
      const read = session.read.screen(chat, session.talk, session.illustrator, session.translator, { chat: opened, messages }, session.display);
      const leave = read.subscribe(() => {});
      await vi.waitFor(() => expect(read.snapshot().display.texts).toEqual(['Hello']));
      expect(session.translator.snapshot().live.size).toBe(0);
      expect(textTranslation(session.store.get('character', character)!.value, 'Hello', 'Korean')).toBeUndefined();
      expect(log).toHaveLength(0);
      leave();
    }));

  it('shows a reply’s translation as it comes, then saves it with the call’s receipt', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      const opened = { title: null, character: null, models: {} };
      await startChat(session.store, chat, opened, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Hi' });
      const log = stubRelay(inTurn([saying('Hello, traveler.'), saying('안녕, 여행자.')]));
      await takeTurn(session, chat, { kind: 'answer' });
      const messages = () => fold(session.store.children('entry', chat));
      const reply = shown(messages()[1]!);

      const savedWhenLiveClears: boolean[] = [];
      const unsubscribe = session.translator.subscribe(() => {
        if (!session.translator.snapshot().live.has(reply.id)) savedWhenLiveClears.push(shown(messages()[1]!).translation !== undefined);
      });
      const heard: string[] = [];
      session.cues.subscribe((cue) => heard.push(cue));
      session.translator.translate(chat, reply, translationInput(session, chat, opened, messages(), { kind: 'message', index: 1 }));
      expect(session.translator.snapshot().live.get(reply.id)).toEqual({ text: '' });
      await vi.waitFor(() => expect(shown(messages()[1]!).translation).toMatchObject({ text: '안녕, 여행자.', receipt: { state: 'done' } }));
      await vi.waitFor(() => expect(session.translator.snapshot().live.size).toBe(0));
      expect(savedWhenLiveClears).toEqual([true]);
      expect(heard.filter((cue) => cue === 'translated')).toEqual(['translated']);
      unsubscribe();
      expect(JSON.parse(log[1]!.sent.body!).messages.at(-1)).toEqual({ role: 'user', content: 'Hello, traveler.' });
    }));

  it('keeps only the answer of a translation whose model reasoned before a lone </think>, live and saved', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      const opened = { title: null, character: null, models: {} };
      await startChat(session.store, chat, opened, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Hi' });
      stubRelay(inTurn([saying('Hello.'), saying('Translate it plainly. ', '</think>안녕.')]));
      await takeTurn(session, chat, { kind: 'answer' });
      const messages = () => fold(session.store.children('entry', chat));
      const reply = shown(messages()[1]!);
      const live: string[] = [];
      const unsubscribe = session.translator.subscribe(() => live.push(session.translator.snapshot().live.get(reply.id)?.text ?? ''));
      session.translator.translate(chat, reply, translationInput(session, chat, opened, messages(), { kind: 'message', index: 1 }));
      await vi.waitFor(() => expect(shown(messages()[1]!).translation?.text).toBe('안녕.'));
      unsubscribe();
      expect(live).toContain('Translate it plainly. ');
      expect(live.filter(Boolean).at(-1)).toBe('안녕.');
    }));

  it('translates the displayed text and shows the translation as it is, or with 화면 정규식 전 텍스트 번역 on the text before its display and shows it through the display, each translation as it was made whatever the switch says later', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const character = crypto.randomUUID();
      await createCharacter(session.store, 'Mira', character);
      const script = (id: string, stage: 'translation' | 'display', find: string, replace: string) => ({ id, name: '', find, replace, stage, flags: '<no_end_nl>' });
      await session.store.update('character', character, (current) => ({ ...current, card: { ...current.card, regex: [script('box', 'display', '(traveler|나그네)', '<b>$1</b>'), script('edit', 'translation', '여행자', '나그네')] } }));
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      const opened = { title: null, character, models: {} };
      await startChat(session.store, chat, opened, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Hi' });
      const log = stubRelay(inTurn([saying('Hello, traveler.'), saying('안녕, 여행자.'), saying('안녕, 여행자!'), saying('안녕, 여행자?')]));
      await takeTurn(session, chat, { kind: 'answer' });
      const messages = () => fold(session.store.children('entry', chat));
      const reply = shown(messages()[1]!);
      const translated = async (text: string) => {
        const made = session.translator.translate(chat, reply, translationInput(session, chat, opened, messages(), { kind: 'message', index: 1 }));
        const live = session.translator.snapshot().live.get(reply.id);
        await made;
        expect(shown(messages()[1]!).translation?.text).toBe(text);
        return { live, sent: JSON.parse(log.at(-1)!.sent.body!).messages.at(-1).content as string, saved: shown(messages()[1]!).translation! };
      };
      const displayed = async () => (await evaluateChat(session, chat, opened, messages())).translated[1]?.text;

      // Off, as a chat is until its switch is set: the translation is kept as the model wrote it and shown through the
      // translation-stage scripts alone, since its source held what the display wrote.
      const off = await translated('안녕, 여행자.');
      expect(off).toMatchObject({ live: { text: '' }, sent: 'Hello, <b>traveler</b>.' });
      expect(off.live).not.toHaveProperty('of');
      expect(off.saved).not.toHaveProperty('of');
      expect(await displayed()).toBe('안녕, 나그네.');
      await setTranslate(session.store, null, { ofSource: true });
      expect(await displayed()).toBe('안녕, 나그네.');

      const on = await translated('안녕, 여행자!');
      expect(on).toMatchObject({ live: { text: '', of: 'source' }, sent: 'Hello, traveler.', saved: { of: 'source' } });
      expect(await displayed()).toBe('안녕, <b>나그네</b>!');
      await setTranslate(session.store, null, { ofSource: false });
      expect(await displayed()).toBe('안녕, <b>나그네</b>!');

      const again = await translated('안녕, 여행자?');
      expect(again.sent).toBe('Hello, <b>traveler</b>.');
      expect(again.saved).not.toHaveProperty('of');
      expect(await displayed()).toBe('안녕, 나그네?');
    }));

  it('leaves a status window’s box out of a displayed source, and sends its words in one from before the display', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const character = crypto.randomUUID();
      await createCharacter(session.store, 'Mira', character);
      await session.store.update('character', character, (current) => ({ ...current, statusScripts: ['box'], card: { ...current.card, regex: [{ id: 'box', name: '', find: '\\[HP (\\d+)\\]', replace: '<div>HP $1</div>', stage: 'display' as const, flags: '<no_end_nl>' }] } }));
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      const opened = { title: null, character, models: {} };
      await startChat(session.store, chat, opened, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Hi' });
      const log = stubRelay(inTurn([saying('Hello. [HP 7]'), saying('안녕.'), saying('안녕. [HP 7]')]));
      await takeTurn(session, chat, { kind: 'answer' });
      const messages = () => fold(session.store.children('entry', chat));
      const sent = async () => {
        await session.translator.translate(chat, shown(messages()[1]!), translationInput(session, chat, opened, messages(), { kind: 'message', index: 1 }));
        return JSON.parse(log.at(-1)!.sent.body!).messages.at(-1).content;
      };
      expect(await sent()).toBe('Hello.');
      await setTranslate(session.store, null, { ofSource: true });
      expect(await sent()).toBe('Hello. [HP 7]');
    }));

  it('lets a version be translated again after a translation that threw', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      const opened = { title: null, character: null, models: {} };
      await startChat(session.store, chat, opened, null);
      vi.spyOn(session.credentials, 'get').mockRejectedValueOnce(new TypeError('lost'));
      const thrown = new Promise((resolve) => process.once('unhandledRejection', resolve));
      const input = translationInput(session, chat, opened, [], { kind: 'input', text: 'Hi' });

      session.translator.translate(chat, { id: 'v', seed: 'v', text: 'Hi', receipt: null, edited: false, at: 0 }, input);
      expect(await thrown).toBeInstanceOf(TypeError);
      expect(session.translator.snapshot().live.has('v')).toBe(false);
      session.translator.translate(chat, { id: 'v', seed: 'v', text: 'Hi', receipt: null, edited: false, at: 0 }, input);
      expect(session.translator.snapshot().live.get('v')).toEqual({ text: '' });
    }));

  it('stops before any call when the character’s translation prompt is gone', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      const opened = { title: null, character: null, models: {} };
      await startChat(session.store, chat, opened, null);
      await setTranslate(session.store, null, { prompt: crypto.randomUUID() });
      const log = stubRelay(inTurn([saying('안녕')]));

      const target = { id: crypto.randomUUID(), chat, result: crypto.randomUUID(), for: { kind: 'input', typed: 'Hi', language: 'English' } } as const;
      const made = await translate(session, translationInput(session, chat, opened, [], { kind: 'input', text: 'Hi' }), target, new AbortController().signal, () => {});
      expect(made).toEqual({ ok: false, failure: { kind: 'prompt-missing', own: true } });
      expect(log).toHaveLength(0);
    }));

  it('translates with 번역’s own model, a character’s own over 공용’s, and without one with the chat’s 보조 모델', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const [connection] = session.store.list('connection');
      const starred = (id: string) => ({ ...connection!.value.starred[0]!, id, name: id });
      await session.store.update('connection', connection!.id, (current) => ({ ...current, starred: [...current.starred, starred('aux'), starred('tr')] }));
      const character = crypto.randomUUID();
      await createCharacter(session.store, 'Mira', character);
      const model = (chat: Chat) => {
        const translator = translatorOf(session.store, chat);
        return translator.ok ? translator.route.model.id : translator.failure.kind;
      };
      const ref = (model: string) => ({ connection: connection!.id, model });
      const theirs = { title: null, character, models: {} };
      expect(model(SHARED_CHAT)).toBe('m');
      await setDefaultModel(session.store, 'aux', ref('aux'));
      expect(model(SHARED_CHAT)).toBe('aux');
      await setTranslate(session.store, null, { model: ref('tr') });
      expect([model(SHARED_CHAT), model(theirs)]).toEqual(['tr', 'tr']);
      await setOwnTranslate(session.store, character, true);
      await setTranslate(session.store, character, { model: ref('aux') });
      expect([model(SHARED_CHAT), model(theirs)]).toEqual(['tr', 'aux']);
      await setTranslate(session.store, null, { model: undefined });
      expect(model(SHARED_CHAT)).toBe('aux');
    }));

  it('translates on 번역기 with 설정 › 모델’s 보조 모델, its own prompt and its own note, never the 전역 one', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const [connection] = session.store.list('connection');
      await session.store.update('connection', connection!.id, (current) => ({ ...current, starred: [...current.starred, { ...current.starred[0]!, id: 'aux', name: 'aux' }] }));
      await setDefaultModel(session.store, 'aux', { connection: connection!.id, model: 'aux' });
      await setTranslatorNote(session.store, null, 'Master -> 주인님');
      await setToolNote(session.store, 'Q3 -> 3분기');
      const log = stubRelay(inTurn([saying('3分期の報告です。')]));
      const fetched = vi.spyOn(globalThis, 'fetch');
      const made = await translateOnTool(session, 'The Q3 report.', 'Japanese', new AbortController().signal, () => {});
      expect(made).toMatchObject({ ok: true, translation: { text: '3分期の報告です。' } });
      const body = JSON.parse(log[0]!.sent.body!);
      expect(body.model).toBe('aux');
      const sent: { role: string; content: string }[] = body.messages;
      expect(sent.map(({ role }) => role)).toEqual(['system', 'system', 'user']);
      expect(sent[0]!.content).toContain('into Japanese.');
      expect(sent[0]!.content).not.toContain('roleplay');
      expect(sent[1]!.content).toContain('Q3 -> 3분기');
      expect(sent.some(({ content }) => content.includes('Master -> 주인님'))).toBe(false);
      expect(sent[2]!.content).toBe('The Q3 report.');
      expect(fetched.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => String(url))).toEqual([expect.stringMatching(/^\/api\/streams\//)]);
    }));

  it('translates on 번역기 with its own model once one is picked, and with 보조 모델 again once it is unpicked', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const [connection] = session.store.list('connection');
      await session.store.update('connection', connection!.id, (current) => ({ ...current, starred: [...current.starred, { ...current.starred[0]!, id: 'aux', name: 'aux' }, { ...current.starred[0]!, id: 'tool', name: 'tool' }] }));
      await setDefaultModel(session.store, 'aux', { connection: connection!.id, model: 'aux' });
      const model = () => {
        const tool = toolTranslatorOf(session.store);
        return tool.ok ? tool.with.route.model.id : tool.failure.kind;
      };
      await setToolModel(session.store, { connection: connection!.id, model: 'tool' });
      expect(model()).toBe('tool');
      await setToolModel(session.store, { connection: connection!.id, model: 'gone' });
      expect(model()).toBe('model-gone');
      await setToolModel(session.store, null);
      expect(model()).toBe('aux');
    }));

  it('translates a character’s text with its 번역가의 노트 and without its card', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const card = { name: 'Luna', nickname: null, description: 'Luna keeps the lighthouse.', personality: '', scenario: '', greetings: [], exampleDialogue: '', additionalText: '', systemPrompt: '', postHistoryInstructions: '', creatorNotes: '', creator: '', version: '', tags: [], variables: [], toggles: [], utility: false, bias: [], regex: [], triggers: [], loreSettings: { scanDepth: null, tokenBudget: null, recursive: null, fullWordMatching: null } };
      const created = await session.store.create('character', { card, folder: null, loreFolders: [] });
      const character = created.ok ? created.data.id : '';
      await setTranslatorNote(session.store, character, 'Luna -> 루나');
      const log = stubRelay(inTurn([saying('루나는 등대를 지킨다.')]));
      await translateText(session, { title: null, character, models: {} }, card.description, 'Korean', new AbortController().signal, () => {});
      const sent: { content: string }[] = JSON.parse(log[0]!.sent.body!).messages;
      expect(sent.some(({ content }) => content.includes('Luna -> 루나'))).toBe(true);
      expect(sent.filter(({ content }) => content.includes(card.description))).toHaveLength(1);
    }));

  it('says a character’s text is translated of what its switches say, as a new chat’s greeting will show it, and says nothing of 번역기’s', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const character = crypto.randomUUID();
      await createCharacter(session.store, 'Mira', character);
      stubRelay(() => saying('안녕.'));
      const made = async () => {
        const text = await translateText(session, { title: null, character, models: {} }, 'Hello.', 'Korean', new AbortController().signal, () => {});
        return text.ok ? text.translation : null;
      };
      expect(await made()).not.toHaveProperty('of');
      await setTranslate(session.store, null, { ofSource: true });
      expect(await made()).toMatchObject({ text: '안녕.', of: 'source' });
      const tool = await translateOnTool(session, 'Hello.', 'Korean', new AbortController().signal, () => {});
      expect(tool.ok && tool.translation).not.toHaveProperty('of');
    }));

  it('puts protected spans back into the translation, and fails one that lost a span rather than save it', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const log = stubRelay(inTurn([saying('⟦1⟧ 안녕.'), saying('안녕.')]));
      const live: string[] = [];
      const made = await translateText(session, SHARED_CHAT, '<img src="a.png"> Hi.', 'Korean', new AbortController().signal, (text) => live.push(text));
      expect(made).toMatchObject({ ok: true, translation: { text: '<img src="a.png"> 안녕.' } });
      expect(live.at(-1)).toBe('<img src="a.png"> 안녕.');
      expect(JSON.parse(log[0]!.sent.body!).messages.at(-1)).toEqual({ role: 'user', content: '⟦1⟧ Hi.' });
      expect(await translateText(session, SHARED_CHAT, '<img src="a.png"> Hi.', 'Korean', new AbortController().signal, () => {})).toEqual({ ok: false, failure: { kind: 'protected-lost', count: 1 } });
    }));

  it('keeps the protected spans on the call’s marker, for a page that picks the call up after a reload', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      const opened = { title: null, character: null, models: {} };
      await startChat(session.store, chat, opened, null);
      const stream = new TransformStream<Uint8Array, Uint8Array>();
      stubRelay(inTurn([new Response(stream.readable, { headers: { 'x-relay': 'upstream' } })]));
      const version = { id: 'v', seed: 'v', text: '<img src="a.png"> Hi.', receipt: null, edited: false, at: 0 };
      void session.translator.translate(chat, version, translationInput(session, chat, opened, [], { kind: 'input', text: version.text }));
      await vi.waitFor(() => expect(session.store.list('stream').map(({ value }) => value.for)).toEqual([{ kind: 'translation', version: 'v', spans: ['<img src="a.png">'] }]));
      session.translator.close();
      await stream.writable.close();
    }));
});

describe('a translation picked up after a reload', () => {
  // ofSource: 번역's switch when the call began; the page that picks it up finds the switch the other way.
  async function pickedUp(ofSource: boolean) {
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
    await setTranslate(first.store, null, { ofSource });
    const chat = crypto.randomUUID();
    await server.hold(first.store, chat);
    const opened = { title: null, character: null, models: {} };
    await startChat(first.store, chat, opened, null);
    await appendUserMessage(first.store, chat, { id: crypto.randomUUID(), text: 'Hello.' });
    const messages = fold(first.store.children('entry', chat));
    const provider = new TransformStream<Uint8Array, Uint8Array>();
    const writer = provider.writable.getWriter();
    stubRelay(inTurn([new Response(provider.readable, { headers: { 'x-relay': 'upstream' } })]));
    void first.translator.translate(chat, shown(messages[0]!), translationInput(first, chat, opened, messages, { kind: 'message', index: 0 }));
    await vi.waitFor(() => expect(first.store.list('stream').map(({ value }) => 'of' in value.for)).toEqual([ofSource]));
    await setTranslate(first.store, null, { ofSource: !ofSource });
    first.close();

    const second = await open();
    try {
      await server.hold(second.store, chat);
      await vi.waitFor(() => expect([...second.translator.snapshot().live.values()]).toEqual([ofSource ? { text: '', of: 'source' } : { text: '' }]));
      await writer.write(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: '안녕.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`));
      await writer.close();
      await vi.waitFor(() => expect(second.store.list('stream')).toEqual([]));
      return shown(fold(second.store.children('entry', chat))[0]!).translation;
    } finally {
      second.close();
    }
  }

  it('is saved as of the source its marker says the call translates, the switch off since', async () => {
    expect(await pickedUp(true)).toMatchObject({ text: '안녕.', of: 'source' });
  });

  it('is saved as of the displayed text when its marker says nothing, the switch on since', async () => {
    const unmarked = await pickedUp(false);
    expect(unmarked).toMatchObject({ text: '안녕.' });
    expect(unmarked).not.toHaveProperty('of');
  });
});

describe('a translation no chat keeps', () => {
  // Vercel books a reply's cost after it, by the id its stream carries.
  async function costBookedLater(session: Session) {
    const created = await session.store.create('connection', { ...testConnection, type: 'vercel', label: 'Vercel', accounts: [{ id: 'key', secret: 'vck_x' }] });
    await setDefaultModel(session.store, 'main', { connection: created.ok ? created.data.id : '', model: testModel.id });
    stubRelay(() => new Response(`data: ${JSON.stringify({ id: 'gen_1', choices: [{ delta: { content: '안녕' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { headers: { [RELAY_HEADER]: 'upstream' } }));
  }

  it('keeps no pending cost, which no chat would settle, for a 번역가의 노트 draft, a character’s text or a new chat’s greeting', () =>
    server.withSession(async (session) => {
      await costBookedLater(session);
      const character = crypto.randomUUID();
      await createCharacter(session.store, 'Mira', character);
      const opened = { title: null, character, models: {} };
      const signal = new AbortController().signal;
      expect(await draftTranslatorNote(session, character, signal)).toEqual({ ok: true, text: '안녕' });
      expect(await translateText(session, opened, 'Hi', 'Korean', signal, () => {})).toMatchObject({ ok: true, translation: { receipt: { replyId: 'gen_1', cost: null } } });
      const greeting = { id: 'g', seed: 'g', text: 'Hello', receipt: null, edited: false, at: 0 };
      const chat = crypto.randomUUID();
      await session.translator.translate(chat, greeting, translationInput(session, chat, opened, [{ id: 'g', role: 'assistant', at: 0, selected: 0, versions: [greeting] }], { kind: 'message', index: 0 }));
      const language = translateSwitches(session.store, character).replyLanguage;
      expect(textTranslation(session.store.get('character', character)!.value, 'Hello', language)?.receipt).toMatchObject({ replyId: 'gen_1', cost: null });
      const ledger = await session.usage.read(signal);
      expect(ledger.ok && ledger.data.map(({ call }) => call.cost)).toEqual([null, null, null]);
    }));
});
