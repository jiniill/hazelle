import { refOf, sameModelRef, type ModelRef } from '../../connectors/assignment';
import { joinAudio } from '../../connectors/audio';
import { resolveConnection } from '../../connectors/registry';
import type { Model, Speaks, Spoken, Voice } from '../../connectors/types';
import { readingOf } from '../../engine/display';
import { speechParts, speechText } from '../../engine/speech';
import { shown, type Chat } from '../../model/chat';
import { byName, type Stored } from '../../model/kinds';
import type { Speech, SpeechAs, SpeechPart, SpeechPick, VoicePick } from '../../model/speech';
import type { ApiFailure } from '../api';
import type { ReplyError } from '../models/generate';
import { relayBytes, relayJson } from '../models/relay';
import { noteStep } from '../diagnostics/auto-diagnosis';
import { callLabel } from '../service/pulse';
import { accountSettings, changeSettings } from '../account-settings';
import type { Session } from '../session';
import { KeyedSnapshot } from '../store/snapshot';
import type { ObjectStore } from '../store/store';
import { chatSpeech } from './features';
import { translateText, type TranslatorFailure } from './translate';

// 음성 (design §6.19): one reading at a time, read as it is made and kept as one file for the next listen. Owns speech
// writes, and 음성 만들기 (도구), the same reading of a text of no chat.

export type SpeechRoute = { connection: Stored<'connection'>; model: Model; speaks: Speaks };

// Every speech model of every connection whose type speaks; the first reads where no 음성 모델 is picked.
export const speakingModels = (connections: readonly Stored<'connection'>[]): SpeechRoute[] =>
  byName('connection', connections).flatMap((connection) => {
    const speaks = resolveConnection(connection.value)?.type?.speaks;
    return speaks ? speaks.models.map((model) => ({ connection, model, speaks })) : [];
  });

export function speechRoute(store: Pick<ObjectStore, 'list'>, ref: ModelRef | undefined): SpeechRoute | { kind: 'no-speech-model' } | { kind: 'speech-model-gone' } {
  const routes = speakingModels(store.list('connection'));
  if (!ref) return routes[0] ?? { kind: 'no-speech-model' };
  return routes.find(({ connection, model }) => sameModelRef(refOf(connection.id, model), ref)) ?? { kind: 'speech-model-gone' };
}

// A voice is a connection's: one picked on another connection than the 음성 모델's is none.
export const voiceOn = (route: SpeechRoute, voice: VoicePick | undefined) => (voice?.connection === route.connection.id ? voice : null);

export function speechWith(store: Pick<ObjectStore, 'list'>, pick: SpeechPick): { route: SpeechRoute; voice: VoicePick } | { kind: 'no-speech-model' } | { kind: 'speech-model-gone' } | { kind: 'no-voice' } {
  const route = speechRoute(store, pick.model);
  if ('kind' in route) return route;
  const voice = voiceOn(route, pick.voice);
  return voice ? { route, voice } : { kind: 'no-voice' };
}

export const toolSpeech = (store: Pick<ObjectStore, 'get'>): SpeechPick => accountSettings(store).toolSpeech ?? {};

export const setToolSpeech = (store: ObjectStore, change: SpeechPick) => changeSettings(store, (current) => ({ ...current, toolSpeech: { ...current.toolSpeech, ...change } }));

export type SpeechFailure =
  | { kind: 'no-speech-model' }
  | { kind: 'speech-model-gone' }
  // None picked, or the one picked is another connection's.
  | { kind: 'no-voice' }
  // parts: the ones a reading was kept to, none of which the text holds; null where it read everything.
  | { kind: 'empty'; parts: readonly SpeechPart[] | null }
  // 읽는 언어's translation did not come; nothing was read.
  | { kind: 'untranslated'; failure: TranslatorFailure }
  | { kind: 'unspoken'; error: Exclude<ReplyError, { kind: 'stopped' }> }
  | { kind: 'not-audio' }
  // Stretches the app cannot join into one file; heard, not kept.
  | { kind: 'unjoined' }
  | { kind: 'file-refused' }
  | { kind: 'unsaved'; failure: ApiFailure }
  // The browser plays nothing before a press on the page, as a phone's does.
  | { kind: 'blocked' }
  | { kind: 'unplayable' }
  | { kind: 'gone' };

// making: stretches still being read from the provider; a failure stays until the next play or 닫기.
export type Reading = { chat: string; version: string; making: boolean; playing: boolean; failure: SpeechFailure | null };
export type Readings = ReadonlyMap<string, Reading>;
type Hearing = Partial<Pick<Reading, 'making' | 'playing'>>;

export type Played = 'ended' | 'stopped' | 'blocked' | 'unplayable';
// What sounds a reading: the page's own player (app), a stand-in in tests.
export type Player = { play(sound: Spoken, signal: AbortSignal): Promise<Played>; unlock(): void };

type Deps = Pick<Session, 'store' | 'read' | 'credentials' | 'files' | 'log' | 'tokens'> & { player: Player };

// What a reading of a version takes, which is also what its file is kept by: its translation where one is shown
// (translated) and the original is not asked for, by the message (original) or by 읽는 언어, else its text; into, the
// language that is put into first.
export type SpeechSource = Pick<Speech, 'of' | 'into'>;
export const speechSource = (as: SpeechAs | undefined, translated: boolean, original: boolean): SpeechSource => ({
  of: translated && !original && as?.kind !== 'original' ? 'translation' : 'text',
  ...(as?.kind === 'language' && { into: as.language }),
});
export const sameSource = (one: SpeechSource, other: SpeechSource) => one.of === other.of && one.into === other.into;

// Shown on 목소리 while the account's own are read; past this many pages a list is cut where it is.
const VOICE_PAGES = 10;

export async function voicesOf(credentials: Deps['credentials'], connection: Stored<'connection'>, signal: AbortSignal): Promise<{ ok: true; voices: Voice[] } | { ok: false; failure: SpeechFailure }> {
  const speaks = resolveConnection(connection.value)?.type?.speaks;
  if (!speaks) return { ok: false, failure: { kind: 'speech-model-gone' } };
  if (Array.isArray(speaks.voices)) return { ok: true, voices: [...speaks.voices] };
  const listing = speaks.voices as Exclude<Speaks['voices'], readonly Voice[]>;
  const held = await credentials.use(connection.value, signal);
  if (!held.ok) return { ok: false, failure: held.failure.kind === 'stopped' ? { kind: 'gone' } : { kind: 'unspoken', error: held.failure } };
  const voices: Voice[] = [];
  let after: string | null = null;
  for (let page = 0; page < VOICE_PAGES; page++) {
    const answer = await relayJson(listing.request(held.credential, after), signal, undefined, undefined, held.resolved.type);
    if (!answer.ok) {
      if (answer.failure.kind !== 'stopped') held.stale();
      return { ok: false, failure: answer.failure.kind === 'stopped' ? { kind: 'gone' } : { kind: 'unspoken', error: answer.failure } };
    }
    const read = listing.parse(answer.data);
    if (!read) return { ok: false, failure: { kind: 'not-audio' } };
    voices.push(...read.voices);
    if (read.next === null) break;
    after = read.next;
  }
  return { ok: true, voices };
}

// A quarter second of 8 kHz silence: what an unlock plays.
function silence(): Uint8Array<ArrayBuffer> {
  const samples = 2000;
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const put = (at: number, text: string) => bytes.set(Uint8Array.from(text, (char) => char.charCodeAt(0)), at);
  put(0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  put(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  put(36, 'data');
  view.setUint32(40, samples * 2, true);
  return bytes;
}

// One element plays every reading, so the press that unlocked it lets a later reading sound without one (iOS Safari).
// The page's CSP takes media from blob: alone.
export function pagePlayer(): Player {
  let audio: HTMLAudioElement | null = null;
  let unlocked = false;
  const element = () => (audio ??= new Audio());
  const sound = (element: HTMLAudioElement, spoken: Spoken) => {
    const url = URL.createObjectURL(new Blob([spoken.bytes], { type: spoken.type }));
    element.src = url;
    return url;
  };
  return {
    // A refused unlock says nothing: the reading it was for says blocked when it plays.
    unlock() {
      if (unlocked) return;
      unlocked = true;
      const url = sound(element(), { bytes: silence(), type: 'audio/wav' });
      void element().play().catch(() => (unlocked = false)).finally(() => URL.revokeObjectURL(url));
    },
    play(spoken, signal) {
      return new Promise<Played>((resolve) => {
        if (signal.aborted) return resolve('stopped');
        const player = element();
        const url = sound(player, spoken);
        const done = (played: Played) => {
          player.onended = player.onerror = null;
          signal.removeEventListener('abort', stopped);
          player.pause();
          URL.revokeObjectURL(url);
          resolve(played);
        };
        const stopped = () => done('stopped');
        signal.addEventListener('abort', stopped, { once: true });
        player.onended = () => done('ended');
        player.onerror = () => done('unplayable');
        player.play().catch((error: unknown) => done(error instanceof DOMException && error.name === 'NotAllowedError' ? 'blocked' : 'unplayable'));
      });
    },
  };
}

export type Stopped = { kind: 'stopped' };
const STOPPED: Stopped = { kind: 'stopped' };

type Unheard = SpeechFailure | Stopped | null;
const after = (played: Played): Unheard => (played === 'ended' ? null : played === 'stopped' ? STOPPED : { kind: played });

// heard: how its sound ended, which may still be running.
type Whole = { spoken: Spoken; heard: Promise<Unheard> };
export type LooseReading = ({ ok: true } & Whole) | { ok: false; failure: SpeechFailure | Stopped };

export class Speaker {
  private closed = false;
  private readonly state = new KeyedSnapshot<Reading>();
  private current: AbortController | null = null;

  constructor(private readonly deps: Deps) {}

  readonly subscribe = this.state.subscribe;

  readonly snapshot = this.state.snapshot;

  // A press on the page, so a reading that starts later without one (자동 읽기) may sound.
  readonly unlock = () => this.deps.player.unlock();

  // original: the text shown when a translation is there too (원문 보기). remake: read it anew in place of the one kept.
  play(chat: string, message: string, version: string, { original = false, remake = false }: { original?: boolean; remake?: boolean } = {}) {
    if (this.closed) return;
    const abort = this.begin();
    this.state.put(message, { chat, version, making: true, playing: false, failure: null });
    const lease = this.deps.store.retainChat(chat);
    void lease.ready
      .then(async (failure) => (failure ? { kind: 'unsaved' as const, failure } : this.run(chat, message, version, original, remake, abort.signal)))
      .then(
        (outcome) => {
          this.ended(abort);
          noteStep(`speech:${outcome?.kind ?? 'done'}`);
          this.state.put(message, outcome && outcome.kind !== 'stopped' ? { chat, version, making: false, playing: false, failure: outcome } : null);
        },
        (error: unknown) => {
          this.state.put(message, null);
          throw error;
        },
      )
      .finally(() => lease.release());
  }

  // 음성 만들기 (도구): a text of no chat read as a message is, with the tool's own 음성 모델 and 목소리, and handed back as
  // one file once every stretch is read, kept nowhere.
  async readLoose(text: string, signal: AbortSignal): Promise<LooseReading> {
    const began = performance.now();
    const reading = this.loose(signal);
    const made = await this.whole(toolSpeech(this.deps.store), speechText(text, null), null, reading.signal, () => {}, null);
    if ('kind' in made) {
      reading.over(made);
      return { ok: false, failure: made };
    }
    noteStep('speech-tool:made', performance.now() - began);
    void made.heard.then(reading.over);
    return { ok: true, ...made };
  }

  // That file sounded again, with no call.
  replay(spoken: Spoken, signal: AbortSignal): Promise<Unheard> {
    const reading = this.loose(signal);
    const heard = this.deps.player.play(spoken, reading.signal).then(after);
    void heard.then(reading.over);
    return heard;
  }

  stop() {
    this.current?.abort();
    this.current = null;
  }

  // 닫기 on a failure.
  dismiss(message: string) {
    const reading = this.state.snapshot().get(message);
    if (reading?.failure) this.state.put(message, null);
  }

  close() {
    this.closed = true;
    this.stop();
  }

  // One reading at a time, a chat's or the tool's: the one before stops.
  private begin(): AbortController {
    this.stop();
    return (this.current = new AbortController());
  }

  private ended(abort: AbortController) {
    if (this.current === abort) this.current = null;
  }

  // A reading of no chat, begun by a press, takes the one player as a message's does: its page (signal) stops it, as
  // the next reading does. over: its sound has ended, and how.
  private loose(signal: AbortSignal) {
    this.deps.player.unlock();
    const abort = this.begin();
    return {
      signal: AbortSignal.any([signal, abort.signal]),
      over: (unheard: Unheard) => {
        this.ended(abort);
        noteStep(`speech-tool:${unheard?.kind ?? 'heard'}`);
      },
    };
  }

  private update(message: string, change: Partial<Reading>) {
    const reading = this.state.snapshot().get(message);
    if (reading) this.state.put(message, { ...reading, ...change });
  }

  private async run(chat: string, message: string, version: string, original: boolean, remake: boolean, signal: AbortSignal): Promise<SpeechFailure | Stopped | null> {
    const { store, read } = this.deps;
    const view = await read.displayed(chat);
    if (signal.aborted) return STOPPED;
    const index = view?.messages.findIndex(({ id }) => id === message) ?? -1;
    const shownVersion = index === -1 ? null : shown(view!.messages[index]!);
    if (!view || !shownVersion || shownVersion.id !== version) return { kind: 'gone' };
    const switches = chatSpeech(store, view.chat);
    const source = speechSource(switches.as, !!shownVersion.translation, original);
    const held = store.children('speech', chat).find(({ value }) => value.version === version && sameSource(value, source));
    if (held && !remake) return this.playKept(message, held.value, signal);
    const parts = switches.parts ?? null;
    const { into } = source;
    const made = await this.whole(switches, speechText(readingOf(view.display, index, source.of === 'text').text, parts), parts, signal, (change) => this.update(message, change), into ? (text) => this.put(view.chat, text, into, signal) : null);
    if ('kind' in made) return made;
    const { spoken } = made;
    const saved = await this.deps.files.save([spoken.bytes], { signal });
    if (!saved.ok) return saved.error === 'stopped' ? STOPPED : { kind: 'unsaved', failure: saved };
    const file = saved.data[0];
    if (!file) return { kind: 'file-refused' };
    const value: Speech = { message, version, ...source, file, type: spoken.type, size: spoken.bytes.byteLength, at: Date.now() };
    const written = held ? await store.update('speech', held.id, () => value) : await store.create('speech', value, { parent: chat });
    if (!written.ok) return { kind: 'unsaved', failure: written };
    return made.heard;
  }

  // text: what speechText left to read; parts: the ones it was kept to; put: the text into 읽는 언어, once a voice is
  // there to read it. The reading as one file, once every stretch is read. One the listener did not hear to its end is none: its later stretches were never read.
  private async whole(pick: SpeechPick, text: string, parts: readonly SpeechPart[] | null, signal: AbortSignal, on: (change: Hearing) => void, put: ((text: string) => Promise<string | SpeechFailure | Stopped>) | null): Promise<SpeechFailure | Stopped | Whole> {
    const picked = speechWith(this.deps.store, pick);
    if ('kind' in picked) return picked;
    if (!text) return { kind: 'empty', parts };
    noteStep('speech:text', text.length);
    if (parts) noteStep('speech:parts', parts.length);
    const read = put ? await put(text) : text;
    if (typeof read !== 'string') return read;
    const { route } = picked;
    const made = await this.speak(route, picked.voice.id, speechParts(read, route.speaks.most(route.model)), signal, on);
    if ('kind' in made) return made;
    const heard = made.playing.then(after);
    const spoken = made.whole ? joinAudio(made.parts) : null;
    return spoken ? { spoken, heard } : ((await heard) ?? { kind: 'unjoined' });
  }

  // The chat's translator, its prompt, 번역 모델 and notes, as it translates a text of no message.
  private async put(chat: Chat, text: string, language: string, signal: AbortSignal): Promise<string | SpeechFailure | Stopped> {
    const began = performance.now();
    const made = await translateText(this.deps, chat, text, language, signal, () => {});
    if (!made.ok) return made.failure.kind === 'stopped' ? STOPPED : { kind: 'untranslated', failure: made.failure };
    noteStep('speech:translated', performance.now() - began);
    return made.translation.text;
  }

  private async playKept(message: string, speech: Speech, signal: AbortSignal): Promise<SpeechFailure | Stopped | null> {
    const bytes = await this.deps.files.read(speech.file, { signal });
    if (!bytes.ok) return bytes.error === 'stopped' ? STOPPED : { kind: 'unsaved', failure: bytes };
    this.update(message, { making: false, playing: true });
    return after(await this.deps.player.play({ bytes: bytes.data, type: speech.type }, signal));
  }

  // Each stretch is read from the provider in turn and sounds as soon as the one before it has ended.
  // whole: every stretch was read; a play that did not end (blocked, unplayable) stops the reading of the rest.
  private async speak({ connection, model, speaks }: SpeechRoute, voice: string, texts: string[], signal: AbortSignal, on: (change: Hearing) => void): Promise<SpeechFailure | Stopped | { parts: Spoken[]; whole: boolean; playing: Promise<Played> }> {
    const held = await this.deps.credentials.use(connection.value, signal);
    if (!held.ok) return held.failure.kind === 'stopped' ? STOPPED : { kind: 'unspoken', error: held.failure };
    const parts: Spoken[] = [];
    let heard: Promise<Played> = Promise.resolve('ended');
    let halted = false;
    for (const text of texts) {
      if (halted) break;
      const request = speaks.request({ model, voice, text });
      const answer = await relayBytes({ ...request, headers: { ...request.headers, ...speaks.authHeaders(held.credential) } }, signal, callLabel('speech', connection.value, model.id), held.resolved.type);
      if (!answer.ok) {
        if (answer.failure.kind === 'stopped') return STOPPED;
        noteStep(`speech-call:${answer.failure.kind}`, answer.failure.kind === 'provider' ? answer.failure.status : null);
        held.stale();
        return { kind: 'unspoken', error: answer.failure };
      }
      const part = speaks.parse(answer.bytes, answer.type);
      if (!part) return { kind: 'not-audio' };
      parts.push(part);
      heard = heard.then(async (before) => {
        if (before !== 'ended') return before;
        on({ playing: true });
        const played = await this.deps.player.play(part, signal);
        if (played !== 'ended') halted = true;
        return played;
      });
    }
    on({ making: false });
    return { parts, whole: !halted, playing: heard };
  }
}
