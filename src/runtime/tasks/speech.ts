import { refOf, sameModelRef, type ModelRef } from '../../connectors/assignment';
import { joinAudio } from '../../connectors/audio';
import { resolveConnection } from '../../connectors/registry';
import { LIMITS } from '../../tool-api/limits';
import type { DecideQuestion, Decision, Model, Speaks, SpeechTurn, Spoken, Voice } from '../../connectors/types';
import { readingOf } from '../../engine/display';
import { markedSpeech, speechParts, speechRuns, speechText } from '../../engine/speech';
import { shown, type Chat, type ReceiptError } from '../../model/chat';
import { byName, type Stored } from '../../model/kinds';
import { SPEECH_PART_ORDER, type CharacterVoices, type Speech, type SpeechAs, type SpeechPart, type SpeechPick, type SpeechRole, type SpeechSwitches, type SpeechVoices, type VoicePick } from '../../model/speech';
import type { ApiFailure } from '../api';
import { keepCall } from '../chat/chat-log';
import { decideModel, type Route, type RouteFailure } from '../models/assignment';
import { decide } from '../models/decide';
import type { ReplyError } from '../models/generate';
import { relayBytes, relayJson, type BotLane, type RelayFailure } from '../models/relay';
import { noteStep } from '../diagnostics/auto-diagnosis';
import { callLabel } from '../service/pulse';
import { accountSettings, changeSettings } from '../account-settings';
import type { Session } from '../session';
import { Snapshot } from '../store/snapshot';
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

// A voice is a connection's: null for one picked on another connection than the 음성 모델's.
export const voiceOn = (route: SpeechRoute, voice: VoicePick | undefined) => (voice?.connection === route.connection.id ? voice : null);

// What a reading goes out with: its route, its 목소리, the 서술 목소리 where that is another voice, and the 배역. A voice
// not on the route's connection stops it: no other reads in its place.
export function speechWith(
  store: Pick<ObjectStore, 'list'>,
  pick: Pick<SpeechSwitches, 'model'> & CharacterVoices,
): { route: SpeechRoute; voice: VoicePick; narrator: VoicePick | null; roles: SpeechRole[] } | Extract<SpeechFailure, { kind: 'no-speech-model' | 'speech-model-gone' | 'no-voice' | 'voice-elsewhere' }> {
  const route = speechRoute(store, pick.model);
  if ('kind' in route) return route;
  if (!pick.voice) return { kind: 'no-voice' };
  for (const which of ['voice', 'narrator'] as const) if (pick[which] && !voiceOn(route, pick[which])) return { kind: 'voice-elsewhere', which };
  const roles = pick.roles ?? [];
  const stray = roles.find(({ voice }) => !voiceOn(route, voice));
  if (stray) return { kind: 'voice-elsewhere', which: 'role', name: stray.name };
  return { route, voice: pick.voice, narrator: pick.narrator && pick.narrator.id !== pick.voice.id ? pick.narrator : null, roles };
}

export const toolSpeech = (store: Pick<ObjectStore, 'get'>): SpeechPick => accountSettings(store).toolSpeech ?? {};

export const setToolSpeech = (store: ObjectStore, change: SpeechPick) => changeSettings(store, (current) => ({ ...current, toolSpeech: { ...current.toolSpeech, ...change } }));

export type SpeechFailure =
  | { kind: 'no-speech-model' }
  | { kind: 'speech-model-gone' }
  | { kind: 'no-voice' }
  // which: the one picked on another connection than the 음성 모델's; a 배역's by its name.
  | { kind: 'voice-elsewhere'; which: keyof SpeechVoices }
  | { kind: 'voice-elsewhere'; which: 'role'; name: string }
  // 배역 asks the 판단 모델 who says each 대사 and 속마음, and there is none to ask.
  | { kind: 'no-decide-model'; failure: RouteFailure }
  // The 판단 모델 did not answer who says them; nothing was read. error: its call's, where one was sent.
  | { kind: 'undecided'; error: ReceiptError | null }
  // parts: the ones a reading was kept to, none of which the text holds; null where it read everything.
  | { kind: 'empty'; parts: readonly SpeechPart[] | null }
  // 읽는 언어's translation did not come; nothing was read.
  | { kind: 'untranslated'; failure: TranslatorFailure }
  | { kind: 'unspoken'; error: Exclude<ReplyError, { kind: 'stopped' }> }
  // 미리 듣기's sample did not come.
  | { kind: 'unsampled'; error: Exclude<RelayFailure, { kind: 'stopped' }> }
  | { kind: 'not-audio' }
  // Stretches the app cannot join into one file; heard, not kept.
  | { kind: 'unjoined' }
  | { kind: 'file-refused' }
  | { kind: 'unsaved'; failure: ApiFailure }
  // The browser plays nothing before a press on the page, as a phone's does.
  | { kind: 'blocked' }
  | { kind: 'unplayable' }
  | { kind: 'gone' };

// began: when it was asked for, which 만드는 중 counts from. making: stretches still being read from the provider.
// paused: its sound held by 일시정지, which only a reading that sounds takes. A failure stays until the next reading or 닫기.
export type Reading = { chat: string; message: string; version: string; began: number; making: boolean; playing: boolean; paused: boolean; failure: SpeechFailure | null };
type Hearing = Partial<Pick<Reading, 'making' | 'playing'>>;

export type Played = 'ended' | 'stopped' | 'blocked' | 'unplayable';
// What sounds a reading: the page's own player (app), a stand-in in tests. Held by pause, a stretch handed to play
// waits for resume. heard: the media seconds it has sounded over every stretch, so a pause or a rate does not skew it.
export type Player = { play(sound: Spoken, signal: AbortSignal): Promise<Played>; unlock(): void; pause(): void; resume(): void; rate(rate: number): void; heard(): number };

type Deps = Pick<Session, 'store' | 'read' | 'credentials' | 'files' | 'log' | 'tokens' | 'costs'> & { player: Player };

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
  let held = false;
  let past = 0;
  // The stretch handed to play and not ended: start sounds it.
  let loaded: { start: () => void } | null = null;
  const element = () => (audio ??= new Audio());
  const refused = (error: unknown): Played => (error instanceof DOMException && error.name === 'NotAllowedError' ? 'blocked' : 'unplayable');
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
        let over = false;
        // Once: a stop's pause rejects the play it cut short.
        const done = (played: Played) => {
          if (over) return;
          over = true;
          player.onended = player.onerror = null;
          signal.removeEventListener('abort', stopped);
          player.pause();
          past += player.currentTime;
          loaded = null;
          URL.revokeObjectURL(url);
          resolve(played);
        };
        const stopped = () => done('stopped');
        signal.addEventListener('abort', stopped, { once: true });
        player.onended = () => done('ended');
        player.onerror = () => done('unplayable');
        loaded = { start: () => void player.play().catch((error: unknown) => done(refused(error))) };
        if (!held) loaded.start();
      });
    },
    pause() {
      held = true;
      audio?.pause();
    },
    resume() {
      if (!held) return;
      held = false;
      loaded?.start();
    },
    // A new src sets playbackRate back to defaultPlaybackRate.
    rate(rate) {
      const player = element();
      player.defaultPlaybackRate = player.playbackRate = rate;
    },
    heard: () => past + (loaded && audio ? audio.currentTime : 0),
  };
}

// The speakers of a reading (SpeechTurn), a role's being also its option in 배역's choice, beside anyone else's.
const NARRATOR = 'narrator';
const CHARACTER = 'character';
const ANYONE = 'other';
const roleSpeaker = (at: number) => `c${at + 1}`;

export type Stopped = { kind: 'stopped' };
const STOPPED: Stopped = { kind: 'stopped' };

type Unheard = SpeechFailure | Stopped | null;
const after = (played: Played): Unheard => (played === 'ended' ? null : played === 'stopped' ? STOPPED : { kind: played });

// heard: how its sound ended, which may still be running.
type Whole = { spoken: Spoken; heard: Promise<Unheard> };
export type LooseReading = ({ ok: true } & Whole) | { ok: false; failure: SpeechFailure | Stopped };

export class Speaker {
  private closed = false;
  // One reading stands at a time, under way or failed: the next one, whatever its message, takes its place.
  private readonly state = new Snapshot<Reading | null>(null);
  private current: AbortController | null = null;
  // The play the snapshot shows, so an earlier reading's end writes nothing over a later one.
  private shown: AbortController | null = null;
  // What the player had heard when the reading shown began.
  private from = 0;
  private rate = 1;

  constructor(private readonly deps: Deps) {}

  readonly subscribe = this.state.subscribe;

  readonly snapshot = this.state.snapshot;

  // A press on the page, so a reading that starts later without one (자동 읽기) may sound.
  readonly unlock = () => this.deps.player.unlock();

  // original: the text shown when a translation is there too (원문 보기). remake: read it anew in place of the one kept.
  play(chat: string, message: string, version: string, { original = false, remake = false }: { original?: boolean; remake?: boolean } = {}) {
    if (this.closed) return;
    const abort = this.begin();
    const reading: Reading = { chat, message, version, began: Date.now(), making: true, playing: false, paused: false, failure: null };
    this.shown = abort;
    this.from = this.deps.player.heard();
    this.state.set(reading);
    const show = (next: Reading | null) => {
      if (this.shown === abort) this.state.set(next);
    };
    const on = (change: Hearing) => show({ ...this.state.snapshot()!, ...change });
    const lease = this.deps.store.retainChat(chat);
    void lease.ready
      .then(async (failure) => (failure ? { kind: 'unsaved' as const, failure } : this.run(chat, message, version, original, remake, abort.signal, on)))
      .then(
        (outcome) => {
          this.ended(abort);
          noteStep(`speech:${outcome?.kind ?? 'done'}`);
          show(outcome && outcome.kind !== 'stopped' ? { ...reading, making: false, failure: outcome } : null);
        },
        (error: unknown) => {
          show(null);
          throw error;
        },
      )
      .finally(() => lease.release());
  }

  // 음성 만들기 (도구): a text of no chat read as a message is, with the tool's own 음성 모델 and 목소리, and handed back as
  // one file once every stretch is read, kept nowhere.
  async readLoose(text: string, signal: AbortSignal): Promise<LooseReading> {
    const began = performance.now();
    const reading = this.loose(signal, 'speech-tool');
    const made = await this.whole(toolSpeech(this.deps.store), text, null, reading.signal, () => {}, null);
    if ('kind' in made) {
      reading.over(made);
      return { ok: false, failure: made };
    }
    noteStep('speech-tool:made', performance.now() - began);
    void made.heard.then(reading.over);
    return { ok: true, ...made };
  }

  // A plugin's text (Chat.speak), read as the chat (bot.chat) reads a message, in its 음성 모델 and voices, and handed
  // back as one file: sounded nowhere, kept nowhere, its calls counted as bot says (runtime/models/relay). Whole
  // whatever 읽을 부분 says and in the language it is written in, unless the plugin asks for parts, a language (into) or
  // one of the 음성 모델's voices, which then reads all of it, the 서술 목소리 and 배역 left out.
  async make(bot: BotLane, text: string, signal: AbortSignal, { parts = null, into, voice }: { parts?: readonly SpeechPart[] | null; into?: string; voice?: string } = {}): Promise<Spoken | SpeechFailure | Stopped> {
    const stored = this.deps.store.get('chat', bot.chat)?.value;
    if (this.closed || !stored) return { kind: 'gone' };
    const switches = chatSpeech(this.deps.store, stored);
    const route = speechRoute(this.deps.store, switches.model);
    // name: a plugin's pick goes by its id alone and is shown nowhere.
    const pick = voice === undefined || 'kind' in route ? switches : { model: switches.model, voice: { connection: route.connection.id, id: voice, name: voice } };
    const made = await this.whole(pick, text, parts, signal, () => {}, { id: bot.chat, chat: stored, into }, bot);
    noteStep(`speech-plugin:${'kind' in made ? made.kind : 'made'}`);
    return 'kind' in made ? made : made.spoken;
  }

  // That file sounded again, with no call.
  replay(spoken: Spoken, signal: AbortSignal): Promise<Unheard> {
    const reading = this.loose(signal, 'speech-tool');
    const heard = this.deps.player.play(spoken, reading.signal).then(after);
    void heard.then(reading.over);
    return heard;
  }

  // 미리 듣기: a voice's sample, a site's file read through the relay and sounded as a reading is, kept nowhere.
  // sounding: its file came and plays.
  async preview(url: string, signal: AbortSignal, sounding: () => void): Promise<Unheard> {
    noteStep('speech-preview:start');
    const reading = this.loose(signal, 'speech-preview');
    const unheard = await this.sample(url, reading.signal, sounding);
    reading.over(unheard);
    return unheard;
  }

  stop() {
    this.current?.abort();
    this.current = null;
  }

  // 일시정지, while sound plays; the stretches still being read go on being read.
  pause() {
    const reading = this.state.snapshot();
    if (!reading?.playing || reading.paused) return;
    this.deps.player.pause();
    noteStep('speech:pause');
    this.state.set({ ...reading, paused: true });
  }

  resume() {
    const reading = this.state.snapshot();
    if (!reading?.paused) return;
    this.deps.player.resume();
    noteStep('speech:resume');
    this.state.set({ ...reading, paused: false });
  }

  // The device's 속도, for every reading.
  setRate(rate: number) {
    if (rate === this.rate) return;
    this.rate = rate;
    this.deps.player.rate(rate);
    noteStep('speech:rate', rate * 100);
  }

  // Seconds of the reading shown heard so far.
  readonly heard = () => this.deps.player.heard() - this.from;

  // 닫기 on a failure.
  dismiss() {
    if (!this.state.snapshot()?.failure) return;
    this.shown = null;
    this.state.set(null);
  }

  close() {
    this.closed = true;
    this.stop();
  }

  // One reading at a time, a chat's or the tool's: the one before stops, and a pause it was held by goes with it.
  private begin(): AbortController {
    this.stop();
    this.deps.player.resume();
    return (this.current = new AbortController());
  }

  private ended(abort: AbortController) {
    if (this.current === abort) this.current = null;
  }

  // A reading of no chat, begun by a press, takes the one player as a message's does: its page (signal) stops it, as
  // the next reading does. over: its sound has ended, and how.
  private loose(signal: AbortSignal, step: 'speech-tool' | 'speech-preview') {
    this.deps.player.unlock();
    const abort = this.begin();
    return {
      signal: AbortSignal.any([signal, abort.signal]),
      over: (unheard: Unheard) => {
        this.ended(abort);
        noteStep(`${step}:${unheard?.kind ?? 'heard'}`);
      },
    };
  }

  private async sample(url: string, signal: AbortSignal, sounding: () => void): Promise<Unheard> {
    const answer = await relayBytes({ method: 'GET', url, headers: {}, body: null }, signal);
    if (!answer.ok) return answer.failure.kind === 'stopped' ? STOPPED : { kind: 'unsampled', error: answer.failure };
    if (!answer.type?.startsWith('audio/')) return { kind: 'not-audio' };
    if (signal.aborted) return STOPPED;
    sounding();
    return after(await this.deps.player.play({ bytes: answer.bytes, type: answer.type }, signal));
  }

  private async run(chat: string, message: string, version: string, original: boolean, remake: boolean, signal: AbortSignal, on: (change: Hearing) => void): Promise<SpeechFailure | Stopped | null> {
    const { store, read } = this.deps;
    const view = await read.displayed(chat);
    if (signal.aborted) return STOPPED;
    const index = view?.messages.findIndex(({ id }) => id === message) ?? -1;
    const shownVersion = index === -1 ? null : shown(view!.messages[index]!);
    if (!view || !shownVersion || shownVersion.id !== version) return { kind: 'gone' };
    const switches = chatSpeech(store, view.chat);
    const source = speechSource(switches.as, !!shownVersion.translation, original);
    const held = store.children('speech', chat).find(({ value }) => value.version === version && sameSource(value, source));
    if (held && !remake) return this.playKept(held.value, signal, on);
    const made = await this.whole(switches, readingOf(view.display, index, source.of === 'text').text, switches.parts ?? null, signal, on, { id: chat, chat: view.chat, into: source.into });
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

  // shown: the text as shown; parts: the ones read; from: the chat read in, whose translator puts the text into 읽는 언어
  // (into) once a voice is there to read it, and whose 배역 are asked for; null for a text of no chat. The reading as one
  // file, once every stretch is read. One the listener did not hear to its end is none: its later stretches were never read.
  // silent: a plugin's reading, which sounds nothing; the count its stretches are held to.
  private async whole(pick: SpeechPick & CharacterVoices, shown: string, parts: readonly SpeechPart[] | null, signal: AbortSignal, on: (change: Hearing) => void, from: { id: string; chat: Chat; into: string | undefined } | null, silent?: BotLane): Promise<SpeechFailure | Stopped | Whole> {
    const picked = speechWith(this.deps.store, pick);
    if ('kind' in picked) return picked;
    const { route, voice, narrator, roles } = picked;
    // With a 서술 목소리 or 배역 the text keeps its marks until it is read, translated or not, so its parts are told apart then.
    const apart = narrator !== null || roles.length > 0;
    const text = speechText(shown, apart ? null : parts);
    const runsOf = (read: string) => speechRuns(read, parts ?? SPEECH_PART_ORDER);
    const said = (read: string) => runsOf(read).filter(({ part }) => part !== 'narration').length;
    const bySpeaker = new Map(roles.map((role, at) => [roleSpeaker(at), role]));
    // whose: for each 대사 and 속마음 in turn, the speaker the 판단 모델 gave it (roleSpeaker), or ANYONE.
    const turnsOf = (read: string, whose: readonly string[] = []): SpeechTurn[] => {
      // One speaker a voice, named by whoever reads in it first, so a stretch holds no more speakers than voices.
      const speakers = new Map<string, string>();
      const turn = (speaker: string, { id }: VoicePick, text: string): SpeechTurn => ({ speaker: speakers.get(id) ?? (speakers.set(id, speaker), speaker), voice: id, text });
      if (!apart) return read ? [turn(CHARACTER, voice, read)] : [];
      let line = 0;
      return runsOf(read).map(({ part, text }) => {
        if (part === 'narration') return narrator ? turn(NARRATOR, narrator, text) : turn(CHARACTER, voice, text);
        const speaker = whose[line++] ?? ANYONE;
        const role = bySpeaker.get(speaker);
        return role ? turn(speaker, role.voice, text) : turn(CHARACTER, voice, text);
      });
    };
    // The 판단 모델 a text's 대사 and 속마음 are asked of; null where it has none or there is no 배역 to give them.
    const judgeOf = (read: string): Route | SpeechFailure | null => {
      if (!roles.length || !said(read)) return null;
      const judge = decideModel(this.deps.store);
      return 'kind' in judge ? { kind: 'no-decide-model', failure: judge } : judge;
    };
    if (!turnsOf(text).length) return { kind: 'empty', parts };
    const unjudged = judgeOf(text);
    if (unjudged && 'kind' in unjudged) return unjudged;
    noteStep('speech:text', text.length);
    if (parts) noteStep('speech:parts', parts.length);
    const read = from?.into ? await this.put(from.chat, text, from.into, signal) : text;
    if (typeof read !== 'string') return read;
    const judge = judgeOf(read);
    if (judge && 'kind' in judge) return judge;
    const whose = judge && from ? await this.cast(from.id, judge, markedSpeech(read, parts ?? SPEECH_PART_ORDER), said(read), roles, signal) : [];
    if (!Array.isArray(whose)) return whose;
    const turns = turnsOf(read, whose);
    if (!turns.length) return { kind: 'empty', parts };
    if (narrator) noteStep('speech:narrator', turns.length);
    const made = await this.speak(route, speechParts(turns, route.speaks.most(route.model), route.speaks.speakers), signal, on, silent);
    if ('kind' in made) return made;
    const heard = made.playing.then(after);
    const spoken = made.whole ? joinAudio(made.parts) : null;
    return spoken ? { spoken, heard } : ((await heard) ?? { kind: 'unjoined' });
  }

  // 배역: who says each of a text's lines of 대사 and 속마음 (marked [1] to [lines] in input), a choice of the 판단 모델 each
  // among the roles and anyone else, the likeliest taken as it is. As few calls as LIMITS.decideQuestions lets, each kept in the
  // chat. Nothing is read where one fails: no voice is guessed.
  private async cast(chat: string, judge: Route, input: string, lines: number, roles: readonly SpeechRole[], signal: AbortSignal): Promise<string[] | SpeechFailure | Stopped> {
    const criteria = { ...Object.fromEntries(roles.map(({ name }, at) => [roleSpeaker(at), `The character ${name}.`])), [ANYONE]: 'Someone else, or the text does not tell.' };
    noteStep('speech:roles', lines);
    const whose: string[] = [];
    for (let first = 1; first <= lines; first += LIMITS.decideQuestions.value) {
      const asked = Array.from({ length: Math.min(LIMITS.decideQuestions.value, lines - first + 1) }, (_, at) => first + at);
      const questions = Object.fromEntries(asked.map((line): [string, DecideQuestion] => [`l${line}`, { type: 'choice', instructions: `Who says or thinks the line marked [${line}]?`, criteria }]));
      const { answer, receipt } = await decide(this.deps, judge, input, questions, { chat, purpose: 'speech' }, signal);
      if (receipt) await keepCall(this.deps, chat, 'speech', receipt);
      noteStep(`speech-roles:${answer.ok ? 'done' : answer.reason}`, receipt?.totalMs ?? null);
      if (signal.aborted) return STOPPED;
      if (!answer.ok) return { kind: 'undecided', error: receipt?.error ?? null };
      // decisionsOf answers each question in its own type.
      whose.push(...asked.map((line) => (answer.answers[`l${line}`] as Extract<Decision, { type: 'choice' }>).choice));
    }
    return whose;
  }

  // The chat's translator, its prompt, 번역 모델 and notes, as it translates a text of no message.
  private async put(chat: Chat, text: string, language: string, signal: AbortSignal): Promise<string | SpeechFailure | Stopped> {
    const began = performance.now();
    const made = await translateText(this.deps, chat, text, language, signal, () => {});
    if (!made.ok) return made.failure.kind === 'stopped' ? STOPPED : { kind: 'untranslated', failure: made.failure };
    noteStep('speech:translated', performance.now() - began);
    return made.translation.text;
  }

  private async playKept(speech: Speech, signal: AbortSignal, on: (change: Hearing) => void): Promise<SpeechFailure | Stopped | null> {
    const bytes = await this.deps.files.read(speech.file, { signal });
    if (!bytes.ok) return bytes.error === 'stopped' ? STOPPED : { kind: 'unsaved', failure: bytes };
    on({ making: false, playing: true });
    return after(await this.deps.player.play({ bytes: bytes.data, type: speech.type }, signal));
  }

  // Each stretch is read from the provider in turn and sounds as soon as the one before it has ended.
  // whole: every stretch was read; a play that did not end (blocked, unplayable) stops the reading of the rest.
  private async speak({ connection, model, speaks }: SpeechRoute, stretches: SpeechTurn[][], signal: AbortSignal, on: (change: Hearing) => void, silent?: BotLane): Promise<SpeechFailure | Stopped | { parts: Spoken[]; whole: boolean; playing: Promise<Played> }> {
    const held = await this.deps.credentials.use(connection.value, signal);
    if (!held.ok) return held.failure.kind === 'stopped' ? STOPPED : { kind: 'unspoken', error: held.failure };
    const parts: Spoken[] = [];
    let heard: Promise<Played> = Promise.resolve('ended');
    let halted = false;
    for (const turns of stretches) {
      if (halted) break;
      const request = speaks.request({ model, turns });
      const answer = await relayBytes({ ...request, headers: { ...request.headers, ...speaks.authHeaders(held.credential) } }, signal, callLabel('speech', connection.value, model.id), held.resolved.type, silent);
      if (!answer.ok) {
        if (answer.failure.kind === 'stopped') return STOPPED;
        noteStep(`speech-call:${answer.failure.kind}`, answer.failure.kind === 'provider' ? answer.failure.status : null);
        held.stale();
        return { kind: 'unspoken', error: answer.failure };
      }
      const part = speaks.parse(answer.bytes, answer.type);
      if (!part) return { kind: 'not-audio' };
      parts.push(part);
      if (silent === undefined) heard = heard.then(async (before) => {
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
