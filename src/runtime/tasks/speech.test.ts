import { describe, expect, it, vi } from 'vitest';
import { toBase64 } from '../../base64';
import type { Model, Spoken } from '../../connectors/types';
import { blankCard } from '../../engine/import/card';
import { fold, shown } from '../../model/chat';
import { appendTranslation, appendUserMessage, startChat } from '../chat/chat-log';
import { takeTurn } from '../chat/turn';
import { setRoles, setSpeech, setVoices } from '../library/characters';
import { setDefaultModel } from '../models/assignment';
import type { Session } from '../session';
import { answerable, inTurn, saying, stubRelay, testServer, upstream } from '../testing';
import { setToolSpeech, Speaker, speakingModels, type Player } from './speech';

const server = testServer();

const audio = (...bytes: number[]) => new Response(new Uint8Array(bytes), { headers: { 'x-relay': 'upstream', 'content-type': 'audio/mpeg' } });
const REPLY = `${'ㄱ'.repeat(100)}\n\n${'ㄴ'.repeat(200)}`;

const quiet = { unlock: () => {}, pause: () => {}, resume: () => {}, rate: () => {}, heard: () => 0 };

function listener() {
  const heard: Spoken[] = [];
  const player: Player = { ...quiet, play: (sound) => (heard.push(sound), Promise.resolve('ended')) };
  return { heard, player };
}

// Sounds each stretch until it is let end, or stopped.
function held() {
  const ends: (() => void)[] = [];
  const calls: string[] = [];
  const player: Player = {
    ...quiet,
    pause: () => calls.push('pause'),
    resume: () => calls.push('resume'),
    rate: (rate) => calls.push(`rate ${rate}`),
    play: (_, signal) => new Promise((resolve) => {
      ends.push(() => resolve('ended'));
      signal.addEventListener('abort', () => resolve('stopped'), { once: true });
    }),
  };
  return { ends, calls, player };
}

async function voiced(session: Session) {
  const voice = await session.store.create('connection', { type: 'elevenlabs', label: 'ElevenLabs', baseUrl: null, protocol: null, accounts: [{ id: 'key', secret: 'sk_x' }], turns: null, starred: [] });
  if (!voice.ok) throw new Error('fixture');
  return voice.data.id;
}

async function replied(session: Session, reply = REPLY, character: string | null = null) {
  await answerable(session);
  const connection = await voiced(session);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character, models: {} }, null);
  await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'Go on' });
  stubRelay(inTurn([saying(reply)]));
  expect(await takeTurn(session, chat, { kind: 'answer' })).toBeNull();
  const message = fold(session.store.children('entry', chat)).at(-1)!;
  return { chat, connection, message: message.id, version: shown(message).id };
}

it('lists the speaking models by connection name, as 연결 does, so the first is one wherever it is read', () => {
  const stored = (id: string, type: string, label: string) => ({ id, kind: 'connection' as const, parent: null, rev: 1, value: { type, label, baseUrl: null, protocol: null, accounts: [], turns: null, starred: [] } });
  const routes = speakingModels([stored('a', 'google', 'Google'), stored('b', 'elevenlabs', 'ElevenLabs')]);
  expect([...new Set(routes.map(({ connection }) => connection.id))]).toEqual(['b', 'a']);
});

describe('Speaker', () => {
  it('reads the shown reply in stretches, each heard as it comes, and keeps them as one file the next listen plays without a call', () =>
    server.withSession(async (session) => {
      const { chat, connection, message, version } = await replied(session);
      await setVoices(session.store, null, { voice: { connection, id: 'voice-1', name: 'Ari' } });
      const { heard, player } = listener();
      const speaker = new Speaker({ ...session, player });
      const sent = stubRelay(inTurn([audio(1, 2), audio(3)]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(session.store.children('speech', chat)).toHaveLength(1));
      await vi.waitFor(() => expect(speaker.snapshot()).toBeNull());

      expect(sent.map(({ sent }) => [sent.url, JSON.parse(sent.body!)])).toEqual([
        ['https://api.elevenlabs.io/v1/text-to-speech/voice-1?output_format=mp3_44100_64', { text: 'ㄱ'.repeat(100), model_id: 'eleven_v3' }],
        ['https://api.elevenlabs.io/v1/text-to-speech/voice-1?output_format=mp3_44100_64', { text: 'ㄴ'.repeat(200), model_id: 'eleven_v3' }],
      ]);
      expect(heard.map(({ bytes }) => [...bytes])).toEqual([[1, 2], [3]]);
      expect(session.store.children('speech', chat)[0]!.value).toMatchObject({ message, version, of: 'text', type: 'audio/mpeg', size: 3 });

      const again = stubRelay(inTurn([]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(heard).toHaveLength(3));
      expect(again).toEqual([]);
      expect([...heard[2]!.bytes]).toEqual([1, 2, 3]);
    }));

  it('reads a translated reply as its translation is shown', () =>
    server.withSession(async (session) => {
      const { chat, connection, message, version } = await replied(session);
      await setVoices(session.store, null, { voice: { connection, id: 'voice-1', name: 'Ari' } });
      await appendTranslation(session.store, chat, version, { text: 'Go {{user}}', receipt: null, at: 1, of: 'source' }, crypto.randomUUID());
      const speaker = new Speaker({ ...session, player: listener().player });
      const sent = stubRelay(inTurn([audio(1)]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(session.store.children('speech', chat).map(({ value }) => value.of)).toEqual(['translation']));
      expect(sent.map(({ sent }) => JSON.parse(sent.body!).text)).toEqual(['Go jin']);
    }));

  it('reads the original over a translation shown where 읽는 언어 asks for it, kept apart from the translation\'s reading', () =>
    server.withSession(async (session) => {
      const { chat, connection, message, version } = await replied(session);
      await setVoices(session.store, null, { voice: { connection, id: 'voice-1', name: 'Ari' } });
      await setSpeech(session.store, null, { as: { kind: 'original' } });
      await appendTranslation(session.store, chat, version, { text: 'Go {{user}}', receipt: null, at: 1, of: 'source' }, crypto.randomUUID());
      const speaker = new Speaker({ ...session, player: listener().player });
      const sent = stubRelay(inTurn([audio(1), audio(2)]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(session.store.children('speech', chat).map(({ value }) => value.of)).toEqual(['text']));
      expect(sent.map(({ sent }) => JSON.parse(sent.body!).text)).toEqual(['ㄱ'.repeat(100), 'ㄴ'.repeat(200)]);
    }));

  it("puts what it reads into 읽는 언어 first by the chat's translator, keeps that reading by its language, and reads nothing when the translation fails", () =>
    server.withSession(async (session) => {
      const { chat, connection, message, version } = await replied(session);
      await setVoices(session.store, null, { voice: { connection, id: 'voice-1', name: 'Ari' } });
      await setSpeech(session.store, null, { as: { kind: 'language', language: 'Japanese' } });
      const { heard, player } = listener();
      const speaker = new Speaker({ ...session, player });
      const sent = stubRelay(inTurn([saying('行こう。'), audio(7)]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(session.store.children('speech', chat).map(({ value }) => [value.of, value.into])).toEqual([['text', 'Japanese']]));
      expect(JSON.parse(sent[1]!.sent.body!).text).toBe('行こう。');

      await setSpeech(session.store, null, { as: undefined });
      const plain = stubRelay(inTurn([audio(1), audio(2)]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(session.store.children('speech', chat)).toHaveLength(2));
      expect(plain).toHaveLength(2);

      await setSpeech(session.store, null, { as: { kind: 'language', language: 'English' } });
      const failed = stubRelay(inTurn([upstream(400, { error: { message: 'no' } })]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(speaker.snapshot()?.failure).toMatchObject({ kind: 'untranslated', failure: { kind: 'failed' } }));
      expect(failed).toHaveLength(1);
      expect(heard).toHaveLength(3);
    }));

  it('reads only the parts 읽을 부분 keeps, and says which the message has none of', () =>
    server.withSession(async (session) => {
      const { chat, connection, message, version } = await replied(session);
      await setVoices(session.store, null, { voice: { connection, id: 'voice-1', name: 'Ari' } });
      await setSpeech(session.store, null, { parts: ['dialogue', 'thought'] });
      const speaker = new Speaker({ ...session, player: listener().player });
      const sent = stubRelay(inTurn([]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(speaker.snapshot()?.failure).toEqual({ kind: 'empty', parts: ['dialogue', 'thought'] }));
      expect(sent).toEqual([]);
    }));

  it('pauses and resumes only while sound plays, and hands the rate to the player once it changes', () =>
    server.withSession(async (session) => {
      const { chat, connection, message, version } = await replied(session);
      await setVoices(session.store, null, { voice: { connection, id: 'voice-1', name: 'Ari' } });
      const { ends, calls, player } = held();
      const speaker = new Speaker({ ...session, player });
      const making = stubRelay(inTurn([audio(1), audio(2)]));
      speaker.play(chat, message, version);
      speaker.pause();
      expect(speaker.snapshot()).toMatchObject({ making: true, playing: false, paused: false });
      await vi.waitFor(() => expect(ends).toHaveLength(1));
      speaker.pause();
      expect(speaker.snapshot()).toMatchObject({ playing: true, paused: true });
      await vi.waitFor(() => expect(making).toHaveLength(2));
      speaker.resume();
      expect(speaker.snapshot()?.paused).toBe(false);
      speaker.setRate(1);
      speaker.setRate(1.5);
      expect(calls).toEqual(['resume', 'pause', 'resume', 'rate 1.5']);
      ends[0]!();
      await vi.waitFor(() => expect(ends).toHaveLength(2));
      ends[1]!();
      await vi.waitFor(() => expect(speaker.snapshot()).toBeNull());
    }));

  it("clears an earlier reading's failure when another message is read, so one reading stands at a time", () =>
    server.withSession(async (session) => {
      const { chat, connection, message, version } = await replied(session);
      const speaker = new Speaker({ ...session, player: listener().player });
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(speaker.snapshot()?.failure).toEqual({ kind: 'no-voice' }));
      await setVoices(session.store, null, { voice: { connection, id: 'voice-1', name: 'Ari' } });
      stubRelay(inTurn([]));
      speaker.play(chat, 'another', version);
      expect(speaker.snapshot()).toMatchObject({ message: 'another', failure: null });
      await vi.waitFor(() => expect(speaker.snapshot()).toMatchObject({ message: 'another', failure: { kind: 'gone' } }));
      speaker.dismiss();
      expect(speaker.snapshot()).toBeNull();
    }));

  it("reads nothing with a voice picked on another connection than the 음성 모델's, none in its place, and says which", () =>
    server.withSession(async (session) => {
      const { chat, connection, message, version } = await replied(session);
      const elsewhere = { connection: 'another', id: 'voice-1', name: 'Ari' };
      await setVoices(session.store, null, { voice: elsewhere });
      const { heard, player } = listener();
      const speaker = new Speaker({ ...session, player });
      const sent = stubRelay(inTurn([]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(speaker.snapshot()?.failure).toEqual({ kind: 'voice-elsewhere', which: 'voice' }));
      await setVoices(session.store, null, { voice: { connection, id: 'voice-1', name: 'Ari' }, narrator: elsewhere });
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(speaker.snapshot()?.failure).toEqual({ kind: 'voice-elsewhere', which: 'narrator' }));
      expect(sent).toEqual([]);
      expect(heard).toEqual([]);
    }));

  it('reads the narration in the 서술 목소리 and the dialogue and 속마음 in the 목소리, a request each turn where the provider reads one voice a request', () =>
    server.withSession(async (session) => {
      const { chat, connection, message, version } = await replied(session, '그가 웃었다. "가자." \'늦겠어.\'\n문이 열렸다.');
      await setVoices(session.store, null, { voice: { connection, id: 'voice-1', name: 'Ari' }, narrator: { connection, id: 'voice-2', name: 'Bo' } });
      const { heard, player } = listener();
      const speaker = new Speaker({ ...session, player });
      const sent = stubRelay(inTurn([audio(1), audio(2), audio(3)]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(session.store.children('speech', chat)).toHaveLength(1));
      expect(sent.map(({ sent }) => [new URL(sent.url).pathname, JSON.parse(sent.body!).text])).toEqual([
        ['/v1/text-to-speech/voice-2', '그가 웃었다.'],
        ['/v1/text-to-speech/voice-1', '가자.\n늦겠어.'],
        ['/v1/text-to-speech/voice-2', '문이 열렸다.'],
      ]);
      expect(heard.map(({ bytes }) => [...bytes])).toEqual([[1], [2], [3]]);
      expect(session.store.children('speech', chat)[0]!.value).toMatchObject({ message, version, type: 'audio/mpeg', size: 3 });
    }));
});

describe('배역', () => {
  const DECIDER: Model = { id: 'gemini-decision-1', name: 'Gemini Decision 1', input: null, output: ['decision'], contextLength: 262144, maxOutput: 1, reasoning: false, tools: null, protocol: null, takes: { settings: null, reasoning: null } };
  const SCENE = '민서가 웃었다. "가자." 준호가 고개를 저었다. "싫어." \'귀찮아.\'\n"둘 다 조용히 해." 문이 열렸다.';
  const MARKED = '민서가 웃었다. [1]"가자." 준호가 고개를 저었다. [2]"싫어." [3]\'귀찮아.\'\n[4]"둘 다 조용히 해." 문이 열렸다.';
  const OPTIONS = { c1: 'The character 민서.', c2: 'The character 준호.', other: 'Someone else, or the text does not tell.' };

  // The 판단 모델's answer, a choice each line in turn.
  const decided = (...choices: string[]) =>
    upstream(200, { answers: Object.fromEntries(choices.map((choice, at) => [`l${at + 1}`, { type: 'choice', choice, probabilities: { c1: 0, c2: 0, other: 0, [choice]: 1 } }])), usage: { total_input_tokens: 793 } });
  const gemini = (byte: number) =>
    new Response(JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'audio', data: toBase64(new Uint8Array([byte])), mime_type: 'audio/mpeg' }] }] }), { headers: { 'x-relay': 'upstream', 'content-type': 'application/json' } });

  // A Google connection, which decides and speaks; judge: its decision model is the account's 판단 모델.
  async function google(session: Session, judge = true) {
    const made = await session.store.create('connection', { type: 'google', label: 'Google', baseUrl: null, protocol: null, accounts: [{ id: 'key', secret: 'AIza' }], turns: null, starred: [DECIDER] });
    if (!made.ok) throw new Error('fixture');
    if (judge) await setDefaultModel(session.store, 'decide', { connection: made.data.id, model: DECIDER.id });
    return made.data.id;
  }

  // A reply of a character with 민서 and 준호 in its 배역, each a voice of its own on on (by default the ElevenLabs
  // connection), the character's own voice-1.
  async function cast(session: Session, reply = SCENE, on?: string) {
    const made = await session.store.create('character', { card: blankCard('루나'), folder: null, loreFolders: [] });
    if (!made.ok) throw new Error('fixture');
    const character = made.data.id;
    const read = await replied(session, reply, character);
    const voice = (id: string) => ({ connection: on ?? read.connection, id, name: id });
    await setVoices(session.store, character, { voice: voice('voice-1') });
    await setRoles(session.store, character, [{ name: '민서', voice: voice('minseo') }, { name: '준호', voice: voice('junho') }]);
    return { ...read, character, voice };
  }

  const failed = async (speaker: Speaker, { chat, message, version }: { chat: string; message: string; version: string }) => {
    speaker.play(chat, message, version);
    await vi.waitFor(() => expect(speaker.snapshot()?.failure).toBeTruthy());
    return speaker.snapshot()!.failure;
  };

  it("reads each 대사 and 속마음 in the voice of the 배역 the 판단 모델 gives it in one call, anyone else's and the narration in the character's, a request a voice where the provider reads one", () =>
    server.withSession(async (session) => {
      const { chat, message, version } = await cast(session);
      await google(session);
      const { heard, player } = listener();
      const speaker = new Speaker({ ...session, player });
      const sent = stubRelay(inTurn([decided('c1', 'c2', 'c2', 'other'), audio(1), audio(2), audio(3), audio(4), audio(5)]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(session.store.children('speech', chat)).toHaveLength(1));

      const [asked, ...spoken] = sent.map(({ sent }) => sent);
      const question = (line: number) => ({ type: 'choice', instructions: `Who says or thinks the line marked [${line}]?`, criteria: OPTIONS });
      expect(asked!.url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions');
      expect(JSON.parse(asked!.body!)).toEqual({ model: DECIDER.id, input: MARKED, questions: { l1: question(1), l2: question(2), l3: question(3), l4: question(4) } });
      expect(spoken.map(({ url, body }) => [new URL(url).pathname, JSON.parse(body!).text])).toEqual([
        ['/v1/text-to-speech/voice-1', '민서가 웃었다.'],
        ['/v1/text-to-speech/minseo', '가자.'],
        ['/v1/text-to-speech/voice-1', '준호가 고개를 저었다.'],
        ['/v1/text-to-speech/junho', '싫어.\n귀찮아.'],
        ['/v1/text-to-speech/voice-1', '둘 다 조용히 해.\n문이 열렸다.'],
      ]);
      expect(heard).toHaveLength(5);
      expect(session.store.children('entry', chat).flatMap(({ value }) => (value.type === 'call' ? [value.receipt.model] : []))).toEqual([DECIDER.id]);
      expect(session.log.of(chat).entries).toContainEqual(expect.objectContaining({ purpose: 'speech', receipt: expect.objectContaining({ model: DECIDER.id }) }));

      const again = stubRelay(inTurn([]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(heard).toHaveLength(6));
      expect(again).toEqual([]);
    }));

  it('names a voice a speaker in each request, two voices a request where the provider reads two, the 서술 목소리 among them', () =>
    server.withSession(async (session) => {
      const made = await session.store.create('character', { card: blankCard('루나'), folder: null, loreFolders: [] });
      const character = made.ok ? made.data.id : '';
      const { chat, message, version } = await replied(session, SCENE, character);
      const on = await google(session);
      const voice = (id: string) => ({ connection: on, id, name: id });
      await setSpeech(session.store, null, { model: { connection: on, model: 'gemini-3.8-flash-tts' } });
      await setVoices(session.store, character, { voice: voice('Kore'), narrator: voice('Charon') });
      await setRoles(session.store, character, [{ name: '민서', voice: voice('Puck') }, { name: '준호', voice: voice('Fenrir') }]);
      const speaker = new Speaker({ ...session, player: listener().player });
      const sent = stubRelay(inTurn([decided('c1', 'c2', 'c2', 'other'), gemini(1), gemini(2), gemini(3)]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(session.store.children('speech', chat)).toHaveLength(1));

      const said = sent.slice(1).map(({ sent }) => JSON.parse(sent.body!) as { input: [{ content: { text: string; annotations?: [{ speaker: string }] }[] }]; generation_config: { speech_config: unknown } });
      expect(said.map(({ input, generation_config }) => [input[0].content.map(({ text, annotations }) => [annotations?.[0].speaker ?? null, text]), generation_config.speech_config])).toEqual([
        [[['narrator', '민서가 웃었다.'], ['c1', '가자.'], ['narrator', '준호가 고개를 저었다.']], { speakers: [{ speaker: 'narrator', voice: 'Charon' }, { speaker: 'c1', voice: 'Puck' }] }],
        [[['c2', '싫어.\n귀찮아.'], ['character', '둘 다 조용히 해.']], { speakers: [{ speaker: 'c2', voice: 'Fenrir' }, { speaker: 'character', voice: 'Kore' }] }],
        [[[null, '문이 열렸다.']], [{ voice: 'Charon' }]],
      ]);
    }));

  it('asks who says each line after 읽는 언어 has put the text into its language, on the text that is read', () =>
    server.withSession(async (session) => {
      const { chat, message, version } = await cast(session);
      await google(session);
      await setSpeech(session.store, null, { as: { kind: 'language', language: 'English' } });
      const speaker = new Speaker({ ...session, player: listener().player });
      const sent = stubRelay(inTurn([saying('Minseo smiled. "Let\'s go." Junho shook his head. "No."'), decided('c1', 'c2'), audio(1), audio(2), audio(3), audio(4)]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(session.store.children('speech', chat)).toHaveLength(1));
      expect(JSON.parse(sent[1]!.sent.body!)).toMatchObject({ input: 'Minseo smiled. [1]"Let\'s go." Junho shook his head. [2]"No."' });
      expect(sent.slice(2).map(({ sent }) => [new URL(sent.url).pathname, JSON.parse(sent.body!).text])).toEqual([
        ['/v1/text-to-speech/voice-1', 'Minseo smiled.'],
        ['/v1/text-to-speech/minseo', "Let's go."],
        ['/v1/text-to-speech/voice-1', 'Junho shook his head.'],
        ['/v1/text-to-speech/junho', 'No.'],
      ]);
    }));

  it('asks nothing, and needs no 판단 모델, where no 대사 or 속마음 is read', () =>
    server.withSession(async (session) => {
      const { chat, message, version } = await cast(session, '문이 열렸다.');
      const sent = stubRelay(inTurn([audio(1)]));
      new Speaker({ ...session, player: listener().player }).play(chat, message, version);
      await vi.waitFor(() => expect(session.store.children('speech', chat)).toHaveLength(1));
      expect(sent.map(({ sent }) => [new URL(sent.url).pathname, JSON.parse(sent.body!).text])).toEqual([['/v1/text-to-speech/voice-1', '문이 열렸다.']]);
    }));

  it('reads nothing in a guessed voice: with no 판단 모델, with its call refused, or with a role whose voice is on another connection, and says which', () =>
    server.withSession(async (session) => {
      const reading = await cast(session);
      const { heard, player } = listener();
      const speaker = new Speaker({ ...session, player });
      const none = stubRelay(inTurn([]));
      expect(await failed(speaker, reading)).toEqual({ kind: 'no-decide-model', failure: { kind: 'no-model' } });
      expect(none).toEqual([]);

      await google(session);
      const refused = stubRelay(inTurn([upstream(400, { error: { message: 'bad' } })]));
      expect(await failed(speaker, reading)).toMatchObject({ kind: 'undecided', error: { kind: 'provider', status: 400 } });
      expect(refused).toHaveLength(1);

      await setRoles(session.store, reading.character, [{ name: '민서', voice: reading.voice('minseo') }, { name: '준호', voice: { connection: 'another', id: 'junho', name: 'Junho' } }]);
      const elsewhere = stubRelay(inTurn([]));
      expect(await failed(speaker, reading)).toEqual({ kind: 'voice-elsewhere', which: 'role', name: '준호' });
      expect(elsewhere).toEqual([]);
      expect(heard).toEqual([]);
    }));
});

describe('음성 만들기', () => {
  const page = () => new AbortController().signal;

  it("makes a plugin's text one file in the chat's voice, whole, sounding nothing and keeping nothing, and says why where none can be made", () =>
    server.withSession(async (session) => {
      const { chat, connection } = await replied(session);
      const { heard, player } = listener();
      const speaker = new Speaker({ ...session, player });
      expect(await speaker.make({ chat, held: false }, 'Hello there.', page())).toEqual({ kind: 'no-voice' });
      await setVoices(session.store, null, { voice: { connection, id: 'chat-voice', name: 'Mina' } });
      await setSpeech(session.store, null, { parts: ['dialogue'] });
      const saved = vi.spyOn(session.files, 'save');
      const sent = stubRelay(inTurn([audio(1, 2), audio(3)]));
      const made = await speaker.make({ chat, held: false }, `${'ㄱ'.repeat(100)}\n\n${'ㄴ'.repeat(200)}`, page());
      if ('kind' in made) throw new Error(made.kind);
      expect({ bytes: [...made.bytes], type: made.type }).toEqual({ bytes: [1, 2, 3], type: 'audio/mpeg' });
      expect(sent.map(({ sent }) => sent.url)).toEqual(Array.from({ length: 2 }, () => 'https://api.elevenlabs.io/v1/text-to-speech/chat-voice?output_format=mp3_44100_64'));
      expect(heard).toEqual([]);
      expect(saved).not.toHaveBeenCalled();
      expect(speaker.snapshot()).toBeNull();
    }));

  it("reads a text of no chat in the tool's own voice, heard as it comes, and hands back one file kept nowhere, which sounds again without a call", () =>
    server.withSession(async (session) => {
      const connection = await voiced(session);
      await setVoices(session.store, null, { voice: { connection, id: 'chat-voice', name: 'Mina' } });
      await setToolSpeech(session.store, { voice: { connection, id: 'tool-voice', name: 'Ari' } });
      const { heard, player } = listener();
      const speaker = new Speaker({ ...session, player });
      const saved = vi.spyOn(session.files, 'save');
      const sent = stubRelay(inTurn([audio(1, 2), audio(3)]));
      const made = await speaker.readLoose(`**${'ㄱ'.repeat(100)}**\n\n${'ㄴ'.repeat(200)}`, page());
      if (!made.ok) throw new Error(made.failure.kind);
      expect(await made.heard).toBeNull();

      expect(sent.map(({ sent }) => [sent.url, JSON.parse(sent.body!).text])).toEqual([
        ['https://api.elevenlabs.io/v1/text-to-speech/tool-voice?output_format=mp3_44100_64', 'ㄱ'.repeat(100)],
        ['https://api.elevenlabs.io/v1/text-to-speech/tool-voice?output_format=mp3_44100_64', 'ㄴ'.repeat(200)],
      ]);
      expect(heard.map(({ bytes }) => [...bytes])).toEqual([[1, 2], [3]]);
      expect({ bytes: [...made.spoken.bytes], type: made.spoken.type }).toEqual({ bytes: [1, 2, 3], type: 'audio/mpeg' });
      expect(saved).not.toHaveBeenCalled();

      const again = stubRelay(inTurn([]));
      expect(await speaker.replay(made.spoken, page())).toBeNull();
      expect(again).toEqual([]);
      expect([...heard[2]!.bytes]).toEqual([1, 2, 3]);
    }));

  it('says which is missing before any call: a 음성 모델, the one picked, a voice, one on its connection, a text to read', () =>
    server.withSession(async (session) => {
      const { player } = listener();
      const speaker = new Speaker({ ...session, player });
      const sent = stubRelay(inTurn([]));
      const failure = async (text = '읽을 글') => {
        const made = await speaker.readLoose(text, page());
        return made.ok ? null : made.failure;
      };
      expect(await failure()).toEqual({ kind: 'no-speech-model' });
      const connection = await voiced(session);
      expect(await failure()).toEqual({ kind: 'no-voice' });
      await setToolSpeech(session.store, { voice: { connection: 'another', id: 'voice-1', name: 'Ari' } });
      expect(await failure()).toEqual({ kind: 'voice-elsewhere', which: 'voice' });
      await setToolSpeech(session.store, { model: { connection, model: 'gone' } });
      expect(await failure()).toEqual({ kind: 'speech-model-gone' });
      await setToolSpeech(session.store, { model: undefined, voice: { connection, id: 'voice-1', name: 'Ari' } });
      expect(await failure('```\n상태창\n```')).toEqual({ kind: 'empty', parts: null });
      expect(sent).toEqual([]);
    }));

  it("gives the provider's refusal as the failure, with nothing made", () =>
    server.withSession(async (session) => {
      const connection = await voiced(session);
      await setToolSpeech(session.store, { voice: { connection, id: 'voice-1', name: 'Ari' } });
      const { heard, player } = listener();
      const speaker = new Speaker({ ...session, player });
      stubRelay(inTurn([upstream(401, { detail: { status: 'invalid_api_key' } })]));
      const made = await speaker.readLoose('읽을 글', page());
      expect(made).toMatchObject({ ok: false, failure: { kind: 'unspoken', error: { kind: 'provider', status: 401 } } });
      expect(heard).toEqual([]);
    }));

  it('is the one reading while it sounds: the next reading stops it, and its page does', () =>
    server.withSession(async (session) => {
      const connection = await voiced(session);
      await setToolSpeech(session.store, { voice: { connection, id: 'voice-1', name: 'Ari' } });
      const player: Player = { ...quiet, play: (_, signal) => new Promise((resolve) => signal.addEventListener('abort', () => resolve('stopped'), { once: true })) };
      const speaker = new Speaker({ ...session, player });
      stubRelay(inTurn([audio(1)]));
      const made = await speaker.readLoose('읽을 글', page());
      if (!made.ok) throw new Error(made.failure.kind);
      const left = new AbortController();
      const again = speaker.replay(made.spoken, left.signal);
      expect(await made.heard).toEqual({ kind: 'stopped' });
      left.abort();
      expect(await again).toEqual({ kind: 'stopped' });
    }));
});

describe('미리 듣기', () => {
  const SAMPLE = 'https://storage.googleapis.com/voice/sample.mp3';
  const page = () => new AbortController().signal;

  it("reads a voice's sample through the relay as a site's file, with no key, and sounds it by the player", () =>
    server.withSession(async (session) => {
      const { heard, player } = listener();
      const speaker = new Speaker({ ...session, player });
      const sent = stubRelay(inTurn([audio(4, 5)]));
      const sounding = vi.fn();
      expect(await speaker.preview(SAMPLE, page(), sounding)).toBeNull();
      expect(sent.map(({ sent }) => sent)).toEqual([{ method: 'GET', url: SAMPLE, headers: {}, body: null }]);
      expect(sounding).toHaveBeenCalledOnce();
      expect(heard.map(({ bytes, type }) => [[...bytes], type])).toEqual([[[4, 5], 'audio/mpeg']]);
    }));

  it('is one reading among the others: it stops a chat reading, and the next reading stops it', () =>
    server.withSession(async (session) => {
      const { chat, connection, message, version } = await replied(session);
      await setVoices(session.store, null, { voice: { connection, id: 'voice-1', name: 'Ari' } });
      const { ends, player } = held();
      const speaker = new Speaker({ ...session, player });
      const sent = stubRelay(inTurn([audio(1), audio(2), audio(9)]));
      speaker.play(chat, message, version);
      await vi.waitFor(() => expect(sent).toHaveLength(2));
      expect(ends).toHaveLength(1);
      const sounding = vi.fn();
      const previewed = speaker.preview(SAMPLE, page(), sounding);
      await vi.waitFor(() => expect(sounding).toHaveBeenCalledOnce());
      expect(speaker.snapshot()).toBeNull();
      const left = new AbortController();
      const replayed = speaker.replay({ bytes: new Uint8Array([1]), type: 'audio/mpeg' }, left.signal);
      expect(await previewed).toEqual({ kind: 'stopped' });
      left.abort();
      expect(await replayed).toEqual({ kind: 'stopped' });
    }));

  it('says why a sample did not sound: the site refused it, or it was not audio', () =>
    server.withSession(async (session) => {
      const { heard, player } = listener();
      const speaker = new Speaker({ ...session, player });
      const sounding = vi.fn();
      stubRelay(inTurn([upstream(403, { error: 'denied' }), new Response('{}', { headers: { 'x-relay': 'upstream', 'content-type': 'application/json' } })]));
      expect(await speaker.preview(SAMPLE, page(), sounding)).toMatchObject({ kind: 'unsampled', error: { kind: 'provider', status: 403 } });
      expect(await speaker.preview(SAMPLE, page(), sounding)).toEqual({ kind: 'not-audio' });
      expect(sounding).not.toHaveBeenCalled();
      expect(heard).toEqual([]);
    }));
});
