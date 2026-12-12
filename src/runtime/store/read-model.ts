import { ChangeSignal } from '../../change-signal';
import type { Display } from '../../engine/display';
import type { ChatScope } from '../../engine/render';
import { chatTitle, originTitle, shown, standing, type Chat, type ChatSummary, type Message } from '../../model/chat';
import { placeOf, withMarks, withoutMarks } from '../../model/illustration';
import { sketchParagraph, type Illustrating, type Illustrator } from '../tasks/illustrate';
import type { Translating, Translator } from '../tasks/translate';
import { byName, type Kind, type Stored, type StoreRead } from '../../model/kinds';
import { indexFolders, nest, type FolderIndex, type FolderTree } from '../../model/folders';
import { isLive, live, shelve, type CharacterShelf, type Shelf } from '../../model/library';
import type { Memory } from '../../model/memory';
import type { Settings } from '../../model/settings';
import type { ApiFailure } from '../api';
import type { ScopeState } from './chat-scope';
import { EvaluationStopped, EvaluationStuck } from '../evaluation/evaluation';
import type { ScriptDisplay } from '../scripts/display';
import { type ObjectStore } from './store';
import { accountSettings } from '../account-settings';
import { readsChanged } from './store-changes';
import type { StoreChange } from './object-index';
import { withTurn, type Shown, type Talk, type Turn } from '../chat/talk';
import { evaluateChat } from '../chat/chat-context';
import { storedMemory } from '../tasks/memory-read';
import { SCOPED } from './object-cache';
import { Snapshot } from './snapshot';
import { summaryId, type ChatModel } from './summary';
import type { ToolMenu, Tools } from '../tools/facade';

// byCharacter includes deleted characters, but none being purged.
export type Library = {
  characters: CharacterShelf<ChatSummary>[];
  none: Shelf<ChatSummary>;
  deleted: CharacterShelf<ChatSummary>[];
  deletedChats: ChatSummary[];
  byCharacter: ReadonlyMap<string, CharacterShelf<ChatSummary>>;
} & FolderIndex<CharacterShelf<ChatSummary>>;

const liveShelf = (shelf: CharacterShelf<ChatSummary> | undefined) => (shelf && isLive(shelf.character) ? shelf : null);

export type ChatScopeRead = { state: ScopeState; error: ApiFailure | null };

export type OpenDisplay = Pick<ScriptDisplay, 'display' | 'subscribe'>;
export const plainDisplay = (store: ObjectStore): OpenDisplay => ({ display: (id, chat, messages, screen, signal) => evaluateChat({ store }, id, chat, messages, screen, signal), subscribe: () => () => {} });

const memo = <K, V>(map: Map<K, V>, key: K, make: () => V): V => {
  let value = map.get(key);
  if (value === undefined) map.set(key, (value = make()));
  return value;
};
const sameItems =<T>(left: T[], right: T[]) => left.length === right.length && left.every((item, index) => item === right[index]);
const sameSummary = (a: ChatSummary, b: ChatSummary) => a.chat === b.chat && a.count === b.count && a.title === b.title && a.preview === b.preview && a.at === b.at && a.order === b.order;
// The name a chat goes by in the lists: its own title, its origin's, or the first line its saved summary read.
export const listedTitle = (store: Pick<ObjectStore, 'get'>, id: string, chat: Chat) => chat.title ?? (chat.origin ? originTitle(chat.origin) : store.get('summary', summaryId(id))?.value.title ?? chatTitle(chat, [], []));
// An equal one is kept, so the lists holding it stay the same.
function place(map: Map<string, ChatSummary>, id: string, next: ChatSummary | null): boolean {
  if (!next) return map.delete(id);
  const previous = map.get(id);
  if (previous && sameSummary(previous, next)) return false;
  map.set(id, next);
  return true;
}

export class ReadModels {
  private readonly summaries = new Map<string, ChatSummary>();
  private readonly binned = new Map<string, ChatSummary>();
  private readonly byChat = new Map<string, Snapshot<ChatModel | null>>();
  private readonly bySummary = new Map<string, Snapshot<ChatSummary | null>>();
  private readonly byKind = new Map<Kind, Snapshot<Stored<Kind>[]>>();
  private readonly byObject = new Map<string, { kind: Kind; state: Snapshot<Stored<Kind> | null> }>();
  private readonly byCharacter = new Map<string, Snapshot<CharacterShelf<ChatSummary> | null>>();
  private readonly byChildren = new Map<string, { kind: Kind; parent: string; state: Snapshot<Stored<Kind>[]> }>();
  private readonly byMemory = new Map<string, Snapshot<Memory | null>>();
  private readonly byTools = new Map<string, { chat: string; host: Pick<Tools, 'menus'>; reads: StoreRead[]; state: Snapshot<ToolMenu[]> }>();
  private readonly byScope = new Map<string, Snapshot<ChatScopeRead>>();
  private folders: FolderTree[];
  readonly chats = new Snapshot<ChatSummary[]>([]);
  readonly library: Snapshot<Library>;
  // Until something is saved, nothing is assigned: an empty layer, not a guessed default.
  readonly settings: Snapshot<Settings>;
  readonly unreadable: Snapshot<number>;
  private readonly leave: () => void;

  constructor(readonly store: ObjectStore) {
    this.folders = nest(store.list('folder'), 'character');
    this.settings = new Snapshot(accountSettings(store));
    this.unreadable = new Snapshot(store.unreadable());
    this.updateLists();
    this.library = new Snapshot(this.buildLibrary());
    this.leave = store.subscribe((changes) => this.changed(changes));
  }

  chat(id: string): Snapshot<ChatModel | null> {
    return memo(this.byChat, id, () => new Snapshot(this.store.projections.get(id)?.model ?? null));
  }

  summary(id: string): Snapshot<ChatSummary | null> {
    return memo(this.bySummary, id, () => new Snapshot(this.summaries.get(id) ?? null));
  }

  private listed<K extends Kind>(kind: K): Stored<K>[] {
    return byName(kind, this.store.list(kind));
  }

  kind<K extends Kind>(kind: K): Snapshot<Stored<K>[]> {
    return memo(this.byKind, kind, () => new Snapshot<Stored<Kind>[]>(this.listed(kind))) as Snapshot<Stored<K>[]>;
  }

  object<K extends Kind>(kind: K, id: string): Snapshot<Stored<K> | null> {
    return memo(this.byObject, `${kind}:${id}`, () => ({ kind, state: new Snapshot<Stored<Kind> | null>(this.store.get(kind, id)) })).state as Snapshot<Stored<K> | null>;
  }

  character(id: string): Snapshot<CharacterShelf<ChatSummary> | null> {
    return memo(this.byCharacter, id, () => new Snapshot(liveShelf(this.library.snapshot().byCharacter.get(id))));
  }

  children<K extends Kind>(kind: K, parent: string): Snapshot<Stored<K>[]> {
    return memo(this.byChildren, `${kind}:${parent}`, () => ({ kind, parent, state: new Snapshot<Stored<Kind>[]>(this.childrenOf(kind, parent)) })).state as Snapshot<Stored<K>[]>;
  }

  memory(chat: string): Snapshot<Memory | null> {
    return memo(this.byMemory, chat, () => new Snapshot(this.memoryOf(chat)));
  }

  // host: the session's one tool host, whose menus answer from the store alone.
  tools(chat: string, host: Pick<Tools, 'menus'>): Snapshot<ToolMenu[]> {
    return memo(this.byTools, chat, () => {
      const held = { chat, host, reads: [] as StoreRead[], state: new Snapshot<ToolMenu[]>([]) };
      held.state.set(this.menusOf(held));
      return held;
    }).state;
  }

  scope(chat: string): Snapshot<ChatScopeRead> {
    return memo(this.byScope, chat, () => new Snapshot(this.scopeOf(chat)));
  }

  // A chat's own kinds (store SCOPED) are there only while it is loaded, and a scope change reads them again.
  private childrenOf<K extends Kind>(kind: K, parent: string): Stored<K>[] {
    return SCOPED.has(kind) && this.store.scopeState(parent) !== 'loaded' ? [] : this.store.children(kind, parent);
  }

  private memoryOf(chat: string): Memory | null {
    return this.store.scopeState(chat) === 'loaded' ? storedMemory(this.store, chat)?.value ?? null : null;
  }

  private menusOf(held: { chat: string; host: Pick<Tools, 'menus'>; reads: StoreRead[] }): ToolMenu[] {
    const { value, reads } = this.store.capture(() => held.host.menus(held.chat));
    held.reads = reads;
    return value;
  }

  private scopeOf(chat: string): ChatScopeRead {
    return { state: this.store.scopeState(chat), error: this.store.scopeError(chat) };
  }

  screen(id: string, talk: Pick<Talk, 'snapshot' | 'subscribe'>, drawings: Drawings, translations: Translations, opening: Opening, open: OpenDisplay): ChatScreenRead {
    return new ChatScreenRead(this, talk, drawings, translations, id, opening, open);
  }

  async displayed(id: string): Promise<ScreenChat | null> {
    await this.store.projections.evaluate(id);
    const model = this.chat(id).snapshot();
    return model && { chat: model.chat, messages: withTurn(model.messages, null, id), display: model.display, stuck: this.store.projections.verdict(id) !== null };
  }

  close() {
    this.leave();
    for (const snapshot of this.byChat.values()) snapshot.set(null);
    this.byChat.clear();
  }

  private changed(changes: readonly StoreChange[]) {
    for (const [id, snapshot] of this.byChat) snapshot.set(this.store.projections.get(id)?.model ?? null);
    const listsChanged = this.updateLists(changes);
    const kinds = new Set(changes.map((change) => change.kind));
    for (const [kind, snapshot] of this.byKind) {
      if (!kinds.has(kind)) continue;
      const next = this.listed(kind);
      if (!sameItems(snapshot.snapshot(), next)) snapshot.set(next);
    }
    if (kinds.has('settings')) this.settings.set(accountSettings(this.store));
    this.unreadable.set(this.store.unreadable());
    if (kinds.has('folder')) this.folders = nest(this.store.list('folder'), 'character');
    if (listsChanged || ['character', 'avatar', 'folder'].some((kind) => kinds.has(kind))) {
      const library = this.buildLibrary();
      this.library.set(library);
      for (const [id, snapshot] of this.byCharacter) snapshot.set(liveShelf(library.byCharacter.get(id)));
    }
    for (const change of changes) {
      const object = this.byObject.get(`${change.kind}:${change.id}`);
      if (object) object.state.set(this.store.get(object.kind, change.id));
    }
    const touched = (kind: string, parent: string) => changes.some((change) => (change.kind === kind || change.kind === 'scope') && change.parent === parent);
    for (const { kind, parent, state } of this.byChildren.values()) {
      if (!touched(kind, parent)) continue;
      const next = this.childrenOf(kind, parent);
      if (!sameItems(state.snapshot(), next)) state.set(next);
    }
    for (const [chat, state] of this.byMemory) if (touched('memory', chat)) state.set(this.memoryOf(chat));
    for (const held of this.byTools.values()) if (readsChanged(held.reads, changes)) held.state.set(this.menusOf(held));
    for (const [chat, state] of this.byScope) if (changes.some((change) => change.kind === 'scope' && change.id === chat)) state.set(this.scopeOf(chat));
  }

  // Renaming a populated chat or changing its model does not move it.
  private updateLists(changes?: readonly StoreChange[]): boolean {
    const ids = changes
      ? new Set(changes.flatMap((change) => change.kind === 'chat' ? [change.id] : change.kind === 'summary' && change.parent ? [change.parent] : []))
      : new Set(this.store.list('chat').map(({ id }) => id));
    let changed = false;
    let binChanged = false;
    for (const id of ids) {
      const stored = this.store.get('chat', id);
      const next = stored && this.summarize(stored);
      const alive = live(stored) !== null;
      if (place(this.summaries, id, alive ? next : null)) {
        this.bySummary.get(id)?.set(this.summaries.get(id) ?? null);
        changed = true;
      }
      if (place(this.binned, id, alive ? null : next)) binChanged = true;
    }
    if (changed) this.chats.set([...this.summaries.values()].sort((a, b) => b.order - a.order));
    return changed || binChanged;
  }

  private summarize({ id, value: chat, rev }: Stored<'chat'>): ChatSummary {
    const saved = this.store.get('summary', summaryId(id))?.value;
    return { id, chat, count: saved?.count ?? null, title: listedTitle(this.store, id, chat), preview: saved?.preview ?? null, at: saved?.at ?? null, order: saved?.order ?? rev };
  }

  private buildLibrary(): Library {
    const shelves = shelve(this.store.list('character'), this.store.list('avatar'), this.chats.snapshot(), [...this.binned.values()]);
    const previous = this.library?.snapshot();
    const reuse = <T extends Shelf<ChatSummary>>(shelf: T): T => {
      const held = shelf.id === null ? previous?.none : previous?.byCharacter.get(shelf.id);
      return held && held.character === shelf.character && held.face === shelf.face && sameItems(held.chats, shelf.chats) ? held as T : shelf;
    };
    const next = { characters: shelves.characters.map(reuse), deleted: shelves.deleted.map(reuse), deletedChats: shelves.deletedChats, none: reuse(shelves.none), folders: this.folders };
    const sameCharacters = previous !== undefined && sameItems(previous.characters, next.characters);
    const sameDeleted = previous !== undefined && sameItems(previous.deleted, next.deleted);
    if (previous && sameCharacters && sameDeleted && sameItems(previous.deletedChats, next.deletedChats) && previous.none === next.none && previous.folders === next.folders) return previous;
    const byCharacter = previous && sameCharacters && sameDeleted ? previous.byCharacter : new Map([...next.characters, ...next.deleted].map((shelf) => [shelf.id, shelf]));
    const filed = previous && sameCharacters && previous.folders === next.folders ? { byFolder: previous.byFolder, loose: previous.loose } : indexFolders(next.characters, next.folders, (shelf) => shelf.character.folder);
    return { ...next, byCharacter, ...filed };
  }
}

export type Opening = { chat: Chat; messages: Message[] };
// stuck: the display left the bot's regex out, its chat judged stuck (ChatProjections.verdict).
export type ScreenChat = { chat: Chat; messages: Shown[]; display: Display; stuck: boolean; pending?: boolean; error?: unknown };
// placed: by message index, the shown text of a message whose 삽화 have a place, with their marks as the display left
// them (model/illustration withMarks); display.texts hold none.
export type ChatScreen = ScreenChat & { placed: ReadonlyMap<number, string> };
type Drawings = Pick<Illustrator, 'snapshot' | 'subscribe'>;
type Translations = Pick<Translator, 'snapshot' | 'subscribe'>;

// By version, the paragraphs its pictures and its picture being drawn stand after.
function placesOf(store: ObjectStore, chat: string, messages: readonly Message[], drawings: Illustrating): Map<string, Set<number>> {
  const places = new Map<string, Set<number>>();
  const add = (version: string, paragraph: number) => places.set(version, (places.get(version) ?? new Set()).add(paragraph));
  // Read the collection even when empty so the first saved picture invalidates this pass.
  const pictures = store.children('illustration', chat);
  if (pictures.length) {
    const versions = standing(messages);
    const texts = new Map(messages.map((message) => [shown(message).id, shown(message).text]));
    for (const { value } of pictures) {
      const version = versions.get(value.version);
      const text = version && texts.get(version);
      if (text !== undefined) add(version!, placeOf(value, text));
    }
  }
  for (const drawing of drawings.values()) if (drawing.chat === chat) for (const sketch of drawing.sketches) add(drawing.version, sketchParagraph(sketch));
  return places;
}

const drawingKey = (chat: string, drawings: Illustrating) =>
  [...drawings.values()].flatMap((drawing) => (drawing.chat === chat ? drawing.sketches.map((sketch) => `${drawing.version}:${sketchParagraph(sketch)}`) : [])).sort().join(' ');

function marked(messages: Shown[], places: Map<string, Set<number>>): Shown[] {
  if (!places.size) return messages;
  return messages.map((message) => {
    const paragraphs = places.get(shown(message).id);
    return paragraphs ? { ...message, versions: message.versions.map((version, index) => (index === message.selected ? { ...version, text: withMarks(version.text, paragraphs) } : version)) } : message;
  });
}

// A translation being written is displayed as far as it has come, as the one it will be saved as.
function translating(messages: Shown[], live: Translating['live']): Shown[] {
  if (!live.size) return messages;
  return messages.map((message) => {
    const version = shown(message);
    const written = live.get(version.id);
    return written?.text ? { ...message, versions: message.versions.with(message.selected, { ...version, translation: { ...written, receipt: null, at: version.at } }) } : message;
  });
}

function placing(display: Display): { display: Display; placed: Map<number, string> } {
  const placed = new Map<number, string>();
  const texts = display.texts.map((text, index) => {
    const clean = withoutMarks(text);
    if (clean !== text) placed.set(index, text);
    return clean;
  });
  return { display: placed.size ? { ...display, texts } : display, placed };
}

export class ChatScreenRead {
  private readonly state: Snapshot<ChatScreen>;
  private reads: StoreRead[] = [];
  private evaluation: AbortController | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private screen: ChatScope['screen'] = null;
  // The screen the pass last begun was made at.
  private passedAt: ChatScope['screen'] = null;
  // Whether the latest refresh ran under a verdict.
  private judged = false;
  private turn: Turn | null;
  private base: Opening | null;
  private drawing: string;
  // The translations being written that the pass last begun displayed.
  private live: Translating['live'] = new Map();
  private readonly listeners = new Set<() => void>();
  private leave: (() => void) | null = null;

  constructor(private readonly models: ReadModels, private readonly talk: Pick<Talk, 'snapshot' | 'subscribe'>, private readonly drawings: Drawings, private readonly translations: Translations, readonly id: string, private opening: Opening, private readonly open: OpenDisplay) {
    this.base = this.based();
    this.turn = this.currentTurn();
    this.drawing = drawingKey(id, drawings.snapshot());
    this.state = new Snapshot<ChatScreen>({ chat: opening.chat, messages: [], display: { texts: [], translated: [], css: '', picture: null, background: '', drawn: [], boxes: [], pass: false, unfound: [], sized: false, stopped: null }, stuck: false, pending: true, placed: new Map() });
  }

  readonly snapshot = () => this.state.snapshot();
  readonly subscribe = (listener: () => void) => {
    if (!this.leave) {
      const lease = this.models.store.retainChat(this.id);
      const store = this.models.store.subscribe((changes) => {
        const base = this.based();
        if (base === this.base && !readsChanged(this.reads, changes) && this.verdict() === this.judged) return;
        this.base = base;
        this.refresh();
      });
      const talk = this.talk.subscribe(() => {
        const turn = this.currentTurn();
        if (turn === this.turn) return;
        this.turn = turn;
        this.refresh();
      });
      // Only a scene landing or going moves a picture's place.
      const drawn = this.drawings.subscribe(() => {
        const drawing = drawingKey(this.id, this.drawings.snapshot());
        if (drawing === this.drawing) return;
        this.drawing = drawing;
        this.refresh();
      });
      // Every chat's translations are told here: only a change to one of a version shown here is displayed.
      const translated = this.translations.subscribe(() => {
        const { live } = this.translations.snapshot();
        const written = (from: Translating['live'], message: Shown) => from.get(shown(message).id)?.text || undefined;
        if (this.shownNow().every((message) => written(live, message) === written(this.live, message))) return;
        this.refresh();
      });
      const passed = this.open.subscribe(this.id, (display) => {
        if (!display) return this.refresh();
        this.state.set({ ...this.state.snapshot(), ...placing(display) });
        if (this.resized()) this.refresh();
      });
      this.leave = () => { this.again = false; this.evaluation?.abort(); store(); talk(); drawn(); translated(); passed(); lease.release(); };
      const base = this.based();
      const turn = this.currentTurn();
      // A pass the display was missing while nobody listened was not run: it is asked for again now. A pass running
      // now lands with a listener, so it is not, unless it was the one a leave just stopped.
      const landing = this.running !== null && !this.evaluation?.signal.aborted;
      if (base !== this.base || turn !== this.turn || (!landing && (this.state.snapshot().display.pass || this.state.snapshot().pending))) {
        this.base = base;
        this.turn = turn;
        this.refresh();
      }
    }
    const unsubscribe = this.state.subscribe(listener);
    this.listeners.add(listener);
    return () => {
      unsubscribe();
      this.listeners.delete(listener);
      if (!this.listeners.size) { this.leave?.(); this.leave = null; }
    };
  };

  setInputs(opening: Opening, screen: ChatScope['screen']) {
    const changed = !this.base && (opening.chat !== this.opening.chat || opening.messages !== this.opening.messages);
    this.opening = opening;
    this.screen = screen;
    if (changed || this.resized()) this.refresh();
  }

  // The display on screen read the screen's size and was made at another: only then is a window that changed (a
  // phone's address bar coming and going, a keyboard) a reason to pass the whole chat again. Asked when the size
  // changes and when a display lands, since one that lands may be the first to read it.
  private resized() {
    return this.state.snapshot().display.sized && (this.passedAt?.width !== this.screen?.width || this.passedAt?.height !== this.screen?.height);
  }

  private currentTurn() {
    return this.talk.snapshot(this.id);
  }

  // Read the store's immediate fold, not the delayed display projection, or ending a turn briefly hides its saved reply.
  private based(): Opening | null {
    const { store } = this.models;
    const stored = store.scopeState(this.id) === 'loaded' ? live(store.get('chat', this.id)) : null;
    if (!stored) return null;
    const { messages } = store.foldedChat(this.id);
    return this.base?.chat === stored.value && this.base.messages === messages ? this.base : { chat: stored.value, messages };
  }

  private verdict() {
    return this.models.store.projections.verdict(this.id) !== null;
  }

  // 다시 시도 on a chat judged stuck: the verdict's publish displays it again with the bot's regex.
  retryRegex() {
    this.models.store.projections.clear(this.id);
  }

  // Publish every completed pass, then refresh queued changes. Dropping passes overtaken by stream chunks
  // would freeze the display until generation pauses.
  refresh(): Promise<void> {
    this.again = true;
    return (this.running ??= this.drain());
  }

  private async drain() {
    try {
      while (this.again) {
        this.again = false;
        await this.pass();
      }
    } finally {
      this.running = null;
    }
  }

  private shownNow() {
    return withTurn(this.base ? this.base.messages : this.opening.messages, this.turn, this.id);
  }

  private pass() {
    const evaluation = new AbortController();
    this.evaluation = evaluation;
    const judged = this.judged = this.verdict();
    this.passedAt = this.screen;
    const chat = this.base ? this.base.chat : this.opening.chat;
    const messages = this.shownNow();
    const live = this.live = this.translations.snapshot().live;
    const { store } = this.models;
    const { value, reads } = store.capture(() => {
      const places = store.scopeState(this.id) === 'loaded' ? placesOf(store, this.id, messages, this.drawings.snapshot()) : new Map<string, Set<number>>();
      return this.open.display(this.id, chat, translating(marked(messages, places), live), this.screen, evaluation.signal);
    });
    this.reads = reads;
    return value.then((display) => {
      if (evaluation.signal.aborted) return;
      this.state.set({ chat, messages, ...placing(display), stuck: judged });
      if (this.resized()) this.refresh();
      // Only a visible screen's completed display may prefetch the tokenizer; account projections must not load it.
      if (this.listeners.size) store.evaluation.warm();
    }, (error: unknown) => {
      // A failure is left to the pass that follows, which may not share it.
      if (evaluation.signal.aborted || this.again || error instanceof EvaluationStopped) return;
      // The worker judged a saved chat itself; one not saved yet is judged here, on what it was displayed from. The
      // verdict's publish displays it again without the bot's regex, and a display that sticks even so fails.
      if (error instanceof EvaluationStuck && error.regex && !this.models.store.get('chat', this.id)) return this.models.store.projections.judge(this.id, this.reads);
      this.state.set({ ...this.state.snapshot(), error });
    });
  }
}

// A screen's read of the store, taken again only when its inputs or something it read change (store.capture records
// every read, missing objects included), so its value keeps its identity until then. scopeState is no recorded read:
// a read of a chat's own kinds does not belong here.
export class CapturedRead<T> {
  private held: { value: T; inputs: unknown[]; reads: StoreRead[]; revisions: number[] } | null = null;
  private stale = false;
  private readonly changes = new ChangeSignal();
  private listeners = 0;
  private leave: (() => void) | null = null;

  constructor(private readonly store: ObjectStore) {}

  read(compute: (store: ObjectStore) => T, inputs: unknown[]): T {
    if (this.held && !this.stale && sameItems(this.held.inputs, inputs)) return this.held.value;
    const { value, reads } = this.store.capture(() => compute(this.store));
    this.held = { value, inputs, reads, revisions: reads.map((read) => this.store.revision(read)) };
    this.stale = false;
    return value;
  }

  readonly subscribe = (listener: () => void) => {
    if (!this.leave) {
      this.leave = this.store.subscribe((changes) => {
        if (this.held && readsChanged(this.held.reads, changes)) this.changed();
      });
      // A write pulled between the read and this subscription went by unheard; one not confirmed yet is told again
      // when it is.
      const held = this.held;
      if (held?.reads.some((read, at) => this.store.revision(read) !== held.revisions[at])) this.changed();
    }
    const stop = this.changes.subscribe(listener);
    this.listeners += 1;
    return () => {
      stop();
      if (--this.listeners === 0) {
        this.leave?.();
        this.leave = null;
      }
    };
  };

  private changed() {
    this.stale = true;
    this.changes.notify();
  }
}
