import { refOf, sameModelRef, type ModelRef } from '../../connectors/assignment';
import { resolveConnection } from '../../connectors/registry';
import { ConnectorError, type Costs, type Draws, type Picture, type PictureRequest } from '../../connectors/types';
import type { HttpRequest } from '../../contracts/http';
import { imageSize } from '../../engine/import/card';
import { asPov, parseScenes, pictureRequest, toldProfiles, type Earlier, type SceneInvalid } from '../../engine/illustrate';
import { namesOf } from '../../engine/likeness';
import type { IllustrationInput, RanAway } from '../../engine/pipeline';
import { fold, shown, standing, type Chat, type Receipt } from '../../model/chat';
import { without } from '../../model/fields';
import { finishedParagraphs, paragraphsOf, pictureCount, type Attached, type Illustration, type Scene, type Shape } from '../../model/illustration';
import { byName, type Stored } from '../../model/kinds';
import { live, type PackOwner } from '../../model/library';
import { likenessId, type Portrait } from '../../model/likeness';
import type { IllustratePrompt } from '../../model/prompt';
import { LIMITS } from '../../tool-api/limits';
import type { ApiFailure, ApiResult } from '../api';
import { ownPick, type Route, type RouteFailure } from '../models/assignment';
import { chatIllustrate } from './features';
import { pinned, scopeOf } from '../chat/chat-context';
import { withTurn, writingText, type Talk, type Turn } from '../chat/talk';
import { replyMessage } from '../chat/chat-log';
import { chatPersona } from '../library/personas';
import { evaluatingTask } from '../evaluation/evaluation';
import type { ReplyError } from '../models/generate';
import { pageAnswer } from '../models/streams';
import { taskWriter } from '../models/profiles';
import { illustrationPrompt } from '../library/prompts';
import { callLabel } from '../service/pulse';
import { relayBytes, relayJson } from '../models/relay';
import type { Session } from '../session';
import { KeyedSnapshot } from '../store/snapshot';
import type { ObjectStore } from '../store/store';
import { chatPlace, receiptRow } from '../models/usage';
import { noteStep } from '../diagnostics/auto-diagnosis';
import type { ScriptCommands } from '../scripts/commands';
import type { ToolUnit } from '../../model/tool';
import type { SketchPlace } from '../../engine/script-api';
import { toolsOf } from '../tools/store';

// One scene call per message/run, then sequential image calls. Owns illustration writes, including tool pictures,
// except backup restores, chat copies and what a continuation keeps (design §6.6).

export type ImageRoute = Route & { draws: Draws };

// 삭제: the picture goes at once, and 되돌리기 writes it back under its id.
export const removeIllustration = (store: ObjectStore, id: string) => store.take('illustration', id);
export const restoreIllustration = (store: ObjectStore, removed: Stored<'illustration'>) => store.restore(removed);

// The most pictures a tool keeps on one version: the table's pictureSlots, or as many as the chat's 삽화 asks for at the most, so
// a plugin holding it can put every one asked of it.
const slotsMost = (store: Pick<ObjectStore, 'get'>, chat: Chat) => Math.max(LIMITS.pictureSlots.value, ...chatIllustrate(store, chat).ladder.map(({ count }) => count));

// Replace only this tool's prior picture in the slot on the version; user deletion still applies. paragraph null: after
// the last. no-paragraph: the version has no such paragraph. too-many-slots: the tool's slots on it are full.
export async function attachIllustration(
  { store, files }: Pick<Deps, 'store' | 'files'>, writing: Turn | null, chat: string, tool: Attached['tool'], at: { message: string; version: string }, bytes: Uint8Array<ArrayBuffer>,
  { caption, paragraph, slot }: { caption: string | null; paragraph: number | null; slot: string },
): Promise<ApiResult<null>> {
  const picture = imageSize(bytes);
  if (!picture) return { ok: false, error: 'not-a-picture' };
  const lease = store.retainChat(chat);
  try {
    const failure = await lease.ready;
    if (failure) return failure;
    // With the reply being written, so a picture may go under it before it is saved.
    const messages = withTurn(fold(store.children('entry', chat)), writing, chat);
    const message = messages.find(({ id }) => id === at.message);
    const version = message?.versions.find(({ id }) => id === at.version);
    const stored = live(store.get('chat', chat));
    if (!stored || !version) return { ok: false, error: 'gone' };
    if (message!.live === at.version) noteStep('illustrate-ahead:attached');
    const paragraphs = paragraphsOf(version.text);
    if (paragraph !== null && paragraph >= paragraphs.length) return { ok: false, error: 'no-paragraph' };
    const versions = standing(messages);
    const own = store.children('illustration', chat).filter(({ value }) => 'tool' in value && value.tool.module === tool.module && versions.get(value.version) === at.version);
    const held = own.find(({ value }) => ('tool' in value && value.slot || '') === slot);
    if (!held && own.length >= slotsMost(store, stored.value)) return { ok: false, error: 'too-many-slots' };
    const after = paragraph ?? Math.max(0, paragraphs.length - 1);
    const saved = await files.save([bytes]);
    if (!saved.ok) return saved;
    const [file] = saved.data;
    if (!file) return { ok: false, error: 'picture-refused' };
    const value: Attached = {
      message: at.message, version: at.version, file, type: picture.type, size: bytes.byteLength, at: Date.now(),
      paragraph: after, line: paragraphs[after], width: picture.width, height: picture.height, tool, ...(caption !== null && { caption }), ...(slot && { slot }),
    };
    const written = held ? await store.update('illustration', held.id, () => value) : await store.create('illustration', value, { parent: chat });
    return written.ok ? { ok: true, data: null } : written;
  } finally {
    lease.release();
  }
}

// The plugin a chat's 삽화 is handed to (design §6.10): the first in pack order that declares the use and whose module
// the user let take it. The app then writes no scene and draws nothing of its own for the chat.
export const illustrateOwner = (store: ObjectStore, chat: Chat): ToolUnit | null =>
  toolsOf(store, chat).find(({ module, tool }) => tool.manifest.uses.includes('illustrate') && store.get('module', module)?.value.takesIllustrate === true) ?? null;

// The added models that draw: their output holds an image and their connection's type fills draws. The first is the
// image model of a chat whose switches name none.
export const drawingModels = (connections: readonly Stored<'connection'>[]): ImageRoute[] =>
  byName('connection', connections).flatMap((connection) => {
    const draws = resolveConnection(connection.value)?.type?.draws;
    return draws ? connection.value.starred.filter(({ output }) => output?.includes('image')).map((model) => ({ connection, model, draws })) : [];
  });

// invalid means malformed scene, undrawn a refused/failed image call, file-refused an upload size/block/cap failure.
// Keep missing selected models distinct from having no model; gone/empty refer to the target version.
export type IllustrateFailure =
  | RouteFailure
  | { kind: 'prompt-missing'; own: boolean }
  | { kind: 'profile-missing'; own: boolean }
  | { kind: 'tokenizer' }
  | RanAway
  | { kind: 'failed'; receipt: Receipt }
  | { kind: 'invalid'; receipt: Receipt; reason: SceneInvalid }
  | { kind: 'no-image-model' }
  | { kind: 'image-model-gone' }
  | { kind: 'undrawn'; error: Exclude<ReplyError, { kind: 'stopped' }> }
  | { kind: 'not-a-picture' }
  // Not known to cost nothing: drawn only on the user's press, with spend. why: the connector's answer.
  | { kind: 'costs'; why: Costs }
  | { kind: 'file-refused' }
  | { kind: 'gone' }
  | { kind: 'empty' }
  // The plugin holding the chat's 삽화 threw or was stopped (failed), or answered the user's press with no picture (none).
  | { kind: 'held'; why: 'failed' | 'none'; name: string }
  | { kind: 'unsaved'; failure: ApiFailure };

// A scene being drawn, or one whose picture failed, which a retry draws again without another scene call; or where
// the plugin holding the chat's 삽화 said it draws the picture of its slot (chat.sketch), which never fails: it goes
// once that picture is put or the plugin's handler ends.
type Sketch = { scene: Scene; failure: IllustrateFailure | null } | { module: string; slot: string; paragraph: number; shape: Shape; failure: null };
export const sketchParagraph = (sketch: Sketch) => ('scene' in sketch ? sketch.scene.paragraph : sketch.paragraph);
// The holder's sketches on the one version its 삽화 run or telling is for: put answers what refused one, and end takes
// away what is left once the handler ends.
export type Sketching = { at: { message: string; version: string }; put(place: SketchPlace): 'no-paragraph' | null; end(): void };
// One run per message. Run-level failures have no scene and appear at message end;
// sketches retain pending/failed scenes until saved pictures replace them.
// by: the run is the plugin's that holds the chat's 삽화, which has no scene: writing while it runs, note what the
// plugin last said it is doing. slot: the one picture of the plugin's the run was asked for, as a retry asks again.
export type Drawing = { chat: string; version: string; writing: boolean; failure: IllustrateFailure | null; sketches: readonly Sketch[]; by?: { module: string; name: string; note?: string }; slot?: string };
export type Illustrating = ReadonlyMap<string, Drawing>;

export const runs = (drawing: Drawing) => drawing.writing || drawing.sketches.some(({ failure }) => failure === null);

type Stopped = { kind: 'stopped' };
type Deps = Pick<Session, 'tokens' | 'store' | 'credentials' | 'log' | 'files' | 'likenesses'>;

const sceneWriter = (store: Deps['store'], chat: Chat) => taskWriter(store, chat, chatIllustrate(store, chat).sceneModel);

// held: the plugin holding the chat's 삽화, for which the app writes no scene.
export function sceneWriterOf(store: Deps['store'], chat: Chat): ReturnType<typeof taskWriter> | { kind: 'prompt-missing'; own: boolean } | { held: ToolUnit } {
  const held = illustrateOwner(store, chat);
  if (held) return { held };
  const prompt = illustrationPrompt(store, chatIllustrate(store, chat).prompt);
  return prompt.kind === 'missing' ? { kind: 'prompt-missing', own: prompt.own } : sceneWriter(store, chat);
}

export const sendsIllustrateNote = (prompt: IllustratePrompt) => prompt.blocks.some((block) => block.kind === 'slot' && block.slot === 'illustrateNote');

export function imageRoute(store: Pick<ObjectStore, 'list'>, ref: ModelRef | undefined): ImageRoute | { kind: 'no-image-model' } | { kind: 'image-model-gone' } {
  const routes = drawingModels(store.list('connection'));
  if (!ref) return routes[0] ?? { kind: 'no-image-model' };
  return routes.find(({ connection, model }) => sameModelRef(refOf(connection.id, model), ref)) ?? { kind: 'image-model-gone' };
}

// What a script's picture is drawn by: the model picked for its plugin's own image model (role), else the chat's 삽화's.
export const scriptImage = (store: Pick<ObjectStore, 'get' | 'list'>, chat: Chat, role: string | null, from: PackOwner) =>
  imageRoute(store, (role === null ? undefined : ownPick(store, from, role)) ?? chatIllustrate(store, chat).model);

// Several messages draw at once, each going on when its chat is left. A failure is kept for the session and never
// tried again on its own.
export class Illustrator {
  private closed = false;
  private readonly state = new KeyedSnapshot<Drawing>();
  private readonly aborts = new Map<string, AbortController>();
  // By chat, the reply being written there as last heard: how long its text was and how many paragraphs were finished.
  private readonly heard = new Map<string, { version: string; length: number; finished: number }>();

  constructor(private readonly deps: Deps, private readonly hand: ScriptCommands['illustrate'], private readonly ahead: ScriptCommands['illustrating']) {}

  readonly subscribe = this.state.subscribe;

  readonly snapshot = this.state.snapshot;

  private change(message: string, drawing: Drawing | null) {
    this.state.put(message, drawing && (drawing.writing || drawing.failure || drawing.sketches.length) ? drawing : null);
  }

  private update(message: string, change: (drawing: Drawing) => Drawing) {
    const drawing = this.state.snapshot().get(message);
    if (drawing) this.change(message, change(drawing));
  }

  private sketch(message: string, scene: Scene, failure: IllustrateFailure | null | 'drawn') {
    this.update(message, (drawing) => ({ ...drawing, sketches: failure === 'drawn' ? drawing.sketches.filter((each) => !('scene' in each) || each.scene !== scene) : drawing.sketches.map((each) => ('scene' in each && each.scene === scene ? { scene, failure } : each)) }));
  }

  // text: the version's as it stands, whose paragraphs a sketch is put after.
  private sketching(chat: string, module: string, at: Sketching['at'], text: () => string): Sketching {
    return {
      at,
      put: ({ slot, paragraph, shape }) => {
        const paragraphs = paragraphsOf(text()).length;
        if (paragraph !== null && paragraph >= paragraphs) return 'no-paragraph';
        const drawing = this.state.snapshot().get(at.message);
        const base = drawing?.version === at.version ? drawing : { chat, version: at.version, writing: false, failure: null, sketches: [] };
        const others = base.sketches.filter((each) => !('slot' in each && each.module === module && each.slot === slot));
        this.change(at.message, { ...base, sketches: [...others, { module, slot, paragraph: paragraph ?? Math.max(0, paragraphs - 1), shape, failure: null }] });
        return null;
      },
      end: () => this.landed(module, at, null),
    };
  }

  // A picture a plugin put in slot on the version takes away its sketch there; null, every sketch of its there.
  landed(module: string, at: Sketching['at'], slot: string | null) {
    this.update(at.message, (drawing) => (drawing.version === at.version ? { ...drawing, sketches: drawing.sketches.filter((each) => !('slot' in each) || each.module !== module || (slot !== null && each.slot !== slot)) } : drawing));
  }

  // Retry edited/failed scenes without another scene call, retaining other failed scenes.
  // Auto uses the passive stuck gate; manual redraw keeps earlier pictures. spend records explicit cost consent.
  // A run with no scene given goes to the plugin holding the chat's 삽화, if one does. slot: 다시 그리기 on that
  // plugin's picture, which no other run draws.
  draw(chat: string, message: string, version: string, { scene = null, auto = false, spend = false, slot }: { scene?: Scene | null; auto?: boolean; spend?: boolean; slot?: string } = {}) {
    if (this.closed || this.aborts.has(message)) return;
    const stored = live(this.deps.store.get('chat', chat));
    const holder = scene || !stored ? null : illustrateOwner(this.deps.store, stored.value);
    if (slot !== undefined && !holder) return;
    const by = holder && { by: { module: holder.module, name: holder.tool.manifest.displayName }, ...(slot !== undefined && { slot }) };
    const abort = new AbortController();
    this.aborts.set(message, abort);
    const previous = this.state.snapshot().get(message);
    // A redrawn scene keeps the others; the holder's run keeps what it was told ahead still sketches.
    const kept = previous?.version === version ? previous.sketches.filter((each) => ('scene' in each ? scene !== null && each.scene !== scene : holder !== null)) : [];
    this.change(message, { chat, version, writing: !scene, failure: null, sketches: [...kept, ...(scene ? [{ scene, failure: null }] : [])], ...by });
    const lease = this.deps.store.retainChat(chat);
    void lease.ready
      .then(async (failure) => (failure ? { kind: 'unsaved' as const, failure } : this.run(chat, message, version, scene, auto, spend, abort.signal, holder, slot)))
      .then(
        (outcome) => {
          if (outcome?.kind === 'stopped') return this.change(message, null);
          // A failure before any picture is drawn is every waiting scene's, or the run's when it has none.
          this.update(message, (drawing) => {
            const waiting = drawing.sketches.some((each) => 'scene' in each && each.failure === null);
            const sketches = outcome && waiting ? drawing.sketches.map((each) => ('scene' in each && each.failure === null ? { ...each, failure: outcome } : each)) : drawing.sketches;
            return { ...drawing, writing: false, failure: outcome && !waiting ? outcome : null, sketches };
          });
        },
        (error: unknown) => {
          this.change(message, null);
          throw error;
        },
      )
      .finally(() => {
        this.aborts.delete(message);
        lease.release();
      });
  }

  // 자동 삽화 ahead of the save, where a plugin holds the chat's 삽화: called on each change of the turns, it tells the
  // holder each time one more paragraph of a reply being written is finished. A reply first heard part written (a
  // continuation, one picked up after a reload) tells nothing of the paragraphs it began with.
  follow(talk: Pick<Talk, 'writing' | 'snapshot'>) {
    const writing = talk.writing();
    for (const chat of this.heard.keys()) if (!writing.has(chat)) this.heard.delete(chat);
    for (const chat of writing) {
      const turn = talk.snapshot(chat)!;
      const version = turn.reply.id;
      const { length } = turn.text;
      const known = this.heard.get(chat);
      const before = known?.version === version ? known : null;
      if (before?.length === length) continue;
      // Only a line break finishes a paragraph, so text that grew without one is not read.
      const finished = before && length > before.length && !turn.text.includes('\n', before.length) ? before.finished : finishedParagraphs(writingText(turn)).length;
      this.heard.set(chat, { version, length, finished });
      if (before && finished > before.finished) this.tellAhead(chat, version, talk);
    }
  }

  private tellAhead(chat: string, version: string, talk: Pick<Talk, 'snapshot'>) {
    const { store } = this.deps;
    const stored = live(store.get('chat', chat));
    if (this.closed || !stored) return;
    const switches = chatIllustrate(store, stored.value);
    const holder = switches.auto ? illustrateOwner(store, stored.value) : null;
    const writing = talk.snapshot(chat);
    if (!holder || writing?.reply.id !== version) return;
    const now = () => {
      const turn = talk.snapshot(chat);
      return turn?.reply.id === version ? turn : null;
    };
    this.ahead(chat, holder.module, () => {
      const turn = now();
      if (!turn) return null;
      const text = writingText(turn);
      return { turn, paragraphs: finishedParagraphs(text), count: pictureCount(switches.ladder, text) };
    }, this.sketching(chat, holder.module, { message: replyMessage(writing.reply), version }, () => writingText(now() ?? writing)));
  }

  // 닫기 on a failure: the run's, or one scene's. A run under way has none to close.
  dismiss(message: string, scene: Scene | null = null) {
    const drawing = this.state.snapshot().get(message);
    if (!drawing || runs(drawing)) return;
    if (scene) this.sketch(message, scene, 'drawn');
    else this.change(message, { ...drawing, failure: null });
  }

  close() {
    this.closed = true;
    for (const abort of this.aborts.values()) abort.abort();
  }

  // null once every scene is drawn or failed on its own; a failure returned came before any picture.
  private async run(chat: string, message: string, version: string, given: Scene | null, auto: boolean, spend: boolean, signal: AbortSignal, holder: ToolUnit | null, slot?: string): Promise<IllustrateFailure | Stopped | null> {
    const { store } = this.deps;
    const stored = live(store.get('chat', chat));
    const messages = fold(store.children('entry', chat));
    const index = messages.findIndex(({ id }) => id === message);
    const selected = messages[index]?.versions.findIndex(({ id }) => id === version) ?? -1;
    if (!stored || selected === -1) return { kind: 'gone' };
    const text = messages[index]!.versions[selected]!.text;
    const switches = chatIllustrate(store, stored.value);
    if (holder) return this.handed(chat, message, version, text, holder, pictureCount(switches.ladder, text), auto, spend, slot, signal);
    const route = imageRoute(store, switches.model);
    if ('kind' in route) return route;
    // A given scene draws with the tags and settings of the prompt chosen now, as a written one does.
    const prompt = illustrationPrompt(store, switches.prompt);
    if (prompt.kind === 'missing') return { kind: 'prompt-missing', own: prompt.own };
    // Before the scene call, which is told their names; a pack whose build fails is drawn without its portraits.
    const portraits = await this.deps.likenesses.portraits(stored.value, signal);
    const persona = switches.pov ? chatPersona(store, stored.value) : null;
    const viewer = persona?.kind === 'persona' ? persona.persona : null;
    let scenes = given ? [given] : [];
    let receipt: Receipt | null = null;
    if (!given) {
      const paragraphs = paragraphsOf(text);
      if (!paragraphs.length) return { kind: 'empty' };
      const history = [...messages.slice(0, index), { ...messages[index]!, selected }];
      const looks = { pov: viewer?.value.name ?? null, comic: switches.comic };
      const written = await this.scenes(chat, stored.value, history, paragraphs, pictureCount(switches.ladder, text), portraits, looks, prompt.prompt.value, auto, signal);
      if ('kind' in written) return written;
      ({ scenes, receipt } = written);
      // A scene the user changed is drawn as given, the persona in it too.
      if (viewer) {
        const names = [viewer.value.name, ...(store.get('likeness', likenessId(viewer.id))?.value.portraits ?? []).flatMap(namesOf)];
        scenes = scenes.map((scene) => asPov(scene, names));
      }
      this.update(message, (drawing) => ({ ...drawing, writing: false, sketches: scenes.map((scene) => ({ scene, failure: null })) }));
    }
    const drawn = { chat, message, version, text, route, prompt: prompt.prompt.value, portraits, spend: spend || switches.spend, signal };
    // The scene call's row goes into the ledger once, with the first picture saved.
    let logged = false;
    // In turn: an image connection draws one picture at a time.
    for (const scene of scenes) {
      const outcome = await this.drawScene(drawn, scene, receipt, !logged);
      if (outcome?.kind === 'stopped') return outcome;
      this.sketch(message, scene, outcome ?? 'drawn');
      logged ||= !outcome;
    }
    return null;
  }

  // The run as the holding plugin's illustrate event. What it attached is counted by its rows, as nothing else says.
  private async handed(chat: string, message: string, version: string, text: string, holder: ToolUnit, count: number, auto: boolean, spend: boolean, slot: string | undefined, signal: AbortSignal): Promise<IllustrateFailure | Stopped | null> {
    const paragraphs = paragraphsOf(text);
    if (!paragraphs.length) return { kind: 'empty' };
    const name = holder.tool.manifest.displayName;
    const began = performance.now();
    const since = Date.now();
    const refused: { why: Costs | null } = { why: null };
    const ended = await this.hand(chat, holder.module, { message, version }, { paragraphs, count, auto, ...(slot !== undefined && { slot }) }, {
      paid: { spend, unpaid: (why) => { refused.why ??= why; } },
      progress: (note) => this.update(message, (drawing) => (drawing.by ? { ...drawing, by: { ...drawing.by, note } } : drawing)),
      sketching: this.sketching(chat, holder.module, { message, version }, () => text),
      signal,
    });
    if (signal.aborted) return { kind: 'stopped' };
    const attached = this.deps.store.children('illustration', chat).filter(({ value }) => 'tool' in value && value.tool.module === holder.module && value.version === version && value.at >= since).length;
    const outcome = ended === 'gone' ? 'gone' : refused.why ? 'costs' : ended === 'failed' ? 'failed' : attached || auto ? 'done' : 'none';
    noteStep(`illustrate-held:${outcome}`, performance.now() - began);
    noteStep(`illustrate-held:${auto ? 'auto' : slot === undefined ? 'press' : 'slot'}`, attached);
    if (outcome === 'gone') return { kind: 'gone' };
    if (refused.why) return { kind: 'costs', why: refused.why };
    return outcome === 'done' ? null : { kind: 'held', why: outcome === 'failed' ? 'failed' : 'none', name };
  }

  // null once the illustration is saved. Each picture of the run keeps the receipt of the call that wrote its scene.
  private async drawScene(
    { chat, message, version, text, route, prompt, portraits, spend, signal }: { chat: string; message: string; version: string; text: string; route: ImageRoute; prompt: IllustratePrompt; portraits: Portrait[]; spend: boolean; signal: AbortSignal },
    scene: Scene,
    receipt: Receipt | null,
    log: boolean,
  ): Promise<IllustrateFailure | Stopped | null> {
    const { store, files } = this.deps;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    const drawn = await drawPicture(this.deps.credentials, route, pictureRequest(scene, prompt, route.model, seed, portraits), { spend }, signal);
    if ('kind' in drawn) return drawn;
    const saved = await files.save([drawn.bytes], { signal });
    if (!saved.ok) return saved.error === 'stopped' ? { kind: 'stopped' } : { kind: 'unsaved', failure: saved };
    const file = saved.data[0];
    if (!file) return { kind: 'file-refused' };
    const illustration: Illustration = { message, version, line: paragraphsOf(text)[scene.paragraph], scene, receipt, model: refOf(route.connection.id, route.model), sent: without(drawn.sent, 'model'), file, type: drawn.type, size: drawn.bytes.byteLength, at: Date.now() };
    const created = await store.batch([
      { type: 'create', kind: 'illustration', id: crypto.randomUUID(), parent: chat, value: illustration },
      ...(receipt && log ? [receiptRow('illustration', receipt, illustration.at, chatPlace(store, chat))] : []),
    ]);
    return created.ok ? null : { kind: 'unsaved', failure: created };
  }

  private async scenes(
    chat: string, value: Stored<'chat'>['value'], history: ReturnType<typeof fold>, paragraphs: string[], count: number, portraits: Portrait[], looks: Pick<IllustrationInput, 'pov' | 'comic'>, prompt: IllustratePrompt, auto: boolean, signal: AbortSignal,
  ): Promise<{ scenes: Scene[]; receipt: Receipt } | IllustrateFailure | Stopped> {
    const { store } = this.deps;
    const writer = sceneWriter(store, value);
    if ('kind' in writer) return writer;
    const lane = { asker: auto ? ('auto-illustration' as const) : ('illustration' as const), chat };
    const scope = scopeOf({ store }, chat, value, history);
    const drawn = this.drawnBefore(store, chat, history);
    const assembled = await evaluatingTask(
      store.evaluation.illustration(lane, { scope, take: pinned({ store }, value), prompt, index: history.length - 1, paragraphs, count, portraits: toldProfiles(portraits, drawn), note: value.illustrateNote ?? '', last: drawn.at(-1) ?? null, ...looks, seed: crypto.randomUUID() }, signal),
    );
    if ('kind' in assembled) return assembled;
    const answer = await pageAnswer(this.deps, writer, 'illustration', chat, assembled.messages, signal);
    if ('kind' in answer) return answer;
    const { receipt } = answer;
    const parsed = parseScenes(answer.text, paragraphs.length, count);
    return parsed.ok ? { scenes: parsed.scenes, receipt } : { kind: 'invalid', receipt, reason: parsed.reason };
  }

  // Use selected-version scenes through the target, in message/paragraph/time order.
  // Distances drive toldProfiles continuity; the latest scene drives lastScene.
  private drawnBefore(store: ObjectStore, chat: string, history: ReturnType<typeof fold>): Earlier[] {
    const order = new Map(history.map((message, index) => [shown(message).id, index]));
    const versions = standing(history);
    return store
      .children('illustration', chat)
      .flatMap(({ value }) => {
        const version = versions.get(value.version);
        const at = version === undefined ? undefined : order.get(version);
        return at === undefined || 'tool' in value ? [] : [{ at, value }];
      })
      .sort((a, b) => a.at - b.at || a.value.scene.paragraph - b.value.scene.paragraph || a.value.at - b.value.at)
      .map(({ at, value }) => ({ scene: value.scene, ago: history.length - 1 - at }));
  }
}

type Undrawn = Extract<IllustrateFailure, { kind: 'undrawn' | 'costs' | 'not-a-picture' }>;

// One image call. spend: leave to draw a picture not known to cost nothing. chat: the chat among whose bot calls it
// counts (contracts/http), as a plugin's does. sent: the picture as it was asked of the model, fitted to what the
// model fixes.
export async function drawPicture(credentials: Deps['credentials'], { connection, draws }: ImageRoute, asked: PictureRequest, { spend, chat }: { spend: boolean; chat?: string }, signal: AbortSignal): Promise<(Picture & { sent: PictureRequest }) | Undrawn | Stopped> {
  const picture = draws.fits?.(asked) ?? asked;
  let request: HttpRequest;
  try {
    request = draws.request(picture);
  } catch (error) {
    if (error instanceof ConnectorError) return { kind: 'undrawn', error: { kind: 'refused', code: error.code } };
    throw error;
  }
  const held = await credentials.use(connection.value, signal);
  if (!held.ok) return held.failure.kind === 'stopped' ? { kind: 'stopped' } : { kind: 'undrawn', error: held.failure };
  const { credential, resolved } = held;
  const failed = (error: Exclude<ReplyError, { kind: 'pool' }>): Undrawn | Stopped => {
    if (error.kind === 'stopped') return { kind: 'stopped' };
    held.stale();
    return { kind: 'undrawn', error };
  };
  if (!spend) {
    if (!draws.free) return { kind: 'costs', why: 'unknown' };
    const asked = await relayJson(draws.free.request(credential), signal, undefined, undefined, resolved.type);
    if (!asked.ok) return failed(asked.failure);
    const why = draws.free.costs(asked.data, picture);
    if (why) return { kind: 'costs', why };
  }
  const answer = await relayBytes({ ...request, headers: { ...request.headers, ...draws.authHeaders(credential) } }, signal, callLabel('image', connection.value, picture.model.id), resolved.type, chat);
  if (!answer.ok) return failed(answer.failure);
  const drawn = await draws.parse(answer.bytes, answer.type);
  return drawn ? { ...drawn, sent: picture } : { kind: 'not-a-picture' };
}
