import type { CallCalibration } from './token-calibration';
import type { Assignment, ModelRef } from '../connectors/assignment';
import type { Cache } from '../connectors/settings';
import type { Cost, Usage, WebSearched } from '../connectors/types';
import type { CacheForecast } from './cache';
import type { FeatureSwitches } from './features';
import type { Stored, StoreRead } from './kinds';
import type { LoreFolder, Mark } from './library';
import type { MemorySettings } from './memory';
import type { AgentStage } from './prompt';
import type { StatusChange, StatusPlace } from './status';
import type { Card } from '../engine/import/types';
import { book, type CallPurpose, type LoggedCall, type UsageCall } from './usage';

export type Chat = Mark & {
  // null uses chatTitle's first-message or branch name.
  title: string | null;
  // A chat with no character talks to the model as it is.
  character: string | null;
  models: Assignment;
  // Each absent follows the default.
  prompt?: string;
  // 캐릭터 없이 only: set by a pick in its prompt picker, absent while it reads 유틸리티 봇처럼 (keepsPromptOut).
  sendsPrompt?: true;
  persona?: string;
  note?: string;
  // 삽화 노트, sent to the scene writer through the 삽화 prompt's slot; absent is none.
  illustrateNote?: string;
  // The chat this was copied from. after: the copied message the split comes after (the mark in app/chat ChatLog), or
  // null for a whole copy, which has no split. name: the original's title at copy time, for an untitled copy's own
  // title and for the split mark once the original is gone; while it lives, the mark shows its name as it is now.
  // shared: how many messages the two held in common at the copy, which places the split on the original's line
  // without opening either; copies made before it was kept have none.
  // left: a chat carried on from it (이어가기, design §6.2): how many of the origin's messages, from its first, stayed
  // behind, their memory brought in their place. It has no split; its mark stands before its first message.
  origin?: { id: string; name: string; after: string | null; shared?: number; left?: number };
  // A branch keeps its original's, so the history it copied reads the same.
  seed?: string;
  memory?: MemorySettings;
  // The variables it starts from, over the card's defaults: a chat brought from Risu keeps Risu's.
  variables?: [string, string][];
  // The 상태창 changes it starts from, over its definitions' starts: a chat carried on (이어가기) stands where the
  // messages left behind did.
  status?: StatusChange[];
  // Added-order cast, excluding the chat's own character; missing or binned characters read as absent.
  cast?: string[];
  // Keep marked order and hidden/deleted targets so undo restores their bookmarks (bookmarkRows).
  bookmarks?: Bookmark[];
  // 채팅 로어북's folders, which only group its lorebook on screen.
  loreFolders?: LoreFolder[];
  // 기능, over its character's (runtime/tasks/features).
  features?: FeatureSwitches;
  // 에이전트, stacked after its character's (runtime/tasks/agent-lists agentsOf).
  agents?: string[];
  // Opt imported inlays into model input; locally attached pictures already qualify (model/library Inlay).
  movedPictures?: true;
  // A chat folder of its own character's; one gone or another character's reads as none.
  folder?: string;
  // 즐겨찾기: marked to be found again among its branches and copies, which do not take the mark with them.
  starred?: true;
  // 웹 검색: its replies go with the provider's own search (connectors ChatRequest webSearch), which sends what the chat
  // says to a search engine and may be charged for. Only its reader turns it on: no card, character, preset or 공용
  // layer holds one, and a chat file's is dropped (runtime/chat/chat-log importChat).
  webSearch?: true;
  // The plugins' rooms under its messages (a frame tool's, Hazelle.Frame room) as the user left them here, by module:
  // folded keeps the name line alone, hidden keeps nothing. One absent is open.
  rooms?: Record<string, RoomShown>;
};

export type RoomShown = 'folded' | 'hidden';

// Risu's 유틸리티 봇: a card made for a task, not a role, keeps the prompt's blocks and the persona out, and so does a chat
// with no character until one is picked in it (engine/pipeline UTILITY).
export const keepsPromptOut = (card: Pick<Card, 'utility'> | null, chat: Pick<Chat, 'sendsPrompt'>) => (card ? card.utility : !chat.sendsPrompt);

// name: only one the user gave.
export type Bookmark = { message: string; name?: string };

export const CAST_MAX = 5;

// The raw request is never stored in the account; only the device that sent it keeps it (runtime/device/device-log).
export type Receipt = {
  calibration?: CallCalibration;
  // Stable across edits, branches and continuations; also identifies the ledger row (runtime/models/usage ledgerId).
  id: string;
  connection: string;
  // Serving account; absent on older receipts and calls resumed after reload.
  account?: string;
  // Total sends, including retries before any output; absent for one try or an unknown count.
  tries?: number;
  // The connection's and the model's names when the reply was made; either may be renamed or deleted later.
  source: string;
  model: string;
  modelName: string;
  // Additional-copy key (callRef), absent for the first entry. Usage groups by model, routing by entry.
  entry?: string;
  state: 'done' | 'cut' | 'failed';
  cut: 'length' | 'no-terminal' | 'stopped' | 'refused' | 'repeated' | null;
  error: ReceiptError | null;
  finishReason: string | null;
  usage: Usage | null;
  // pending until a `cost` entry for replyId arrives.
  cost: Cost | 'pending' | null;
  replyId: string | null;
  firstTextMs: number | null;
  totalMs: number;
  // How long the call's cache points keep what they cache, measured from its start; null when it sent none, or its
  // request was not this page's.
  cache: Cache | null;
  // Compared with the last call (runtime/diagnostics/cache); absent when its request was unknown.
  forecast?: CacheForecast;
  // The lane actually served and priced by the provider, not merely requested (design §6.7).
  discount?: 'tier' | 'batch' | 'deferred';
  // PDF로 보내기 sent the earlier conversation as a PDF; absent when it did not, or the request was not this page's.
  pdf?: true;
  // material/brief are o200k counts; saved uses the send-time chat price (savedCost), null if unknown.
  // reused was paid by an earlier reply. Excluded from calls(): it wrote no reply text.
  preread?: { material: number; brief: number; receipt: Receipt; reused?: true; saved: Cost | null };
  // Pre agents in stack order, then post agents in run order. Excluded from calls(): runtime/tasks/agents logs them.
  agents?: AgentRun[];
  // Snapshot of the continued reply's receipt; nesting preserves every replaced call and its cost. A reply whose model
  // called plugin tools continues the call that made the calls.
  continues?: Receipt;
  // The plugin tools this call asked for (//@tool), each with the text it answered; result null: never run, the page
  // having closed or the reply's rounds having run out. name: as sent (engine toolWire). Later turns send only the text.
  // module: the plugin whose tool it named, absent for one that named none offered, one picked up after a reload, and
  // on receipts from before it was kept.
  tools?: { id: string; name: string; arguments: string; result: string | null; module?: string }[];
  // The model refused the plugins' tools, so the reply was asked for again without them.
  toolsRefused?: true;
  // The provider's own web search as the call told it: its queries, the pages it cites, the searches billed. Absent
  // for a call that told of none, and on receipts from before it was kept.
  webSearch?: WebSearched;
};

export type AgentRun = {
  agent: string;
  // Snapshot at call time, unaffected by renames.
  name: string;
  stage: AgentStage;
  receipt: Receipt;
  // Pre-agent output for the reply.
  note?: string;
  // Post-call state; absent for stateless agents.
  memory?: string;
  // Pre-agent output reused from the retried/regenerated version, with no new charge.
  reused?: true;
};

// Persisted separately from ReplyError so network type changes cannot alter saved chats. Stops are cuts, not errors.
// Provider status is present for a refused request, absent for stream failures.
export type ReceiptError =
  | { kind: 'refused'; code: string }
  | { kind: 'relay'; code: string }
  | { kind: 'app'; code: string }
  | { kind: 'provider'; status: number; detail: string }
  | { kind: 'provider'; detail: string }
  | { kind: 'bad-event'; detail: string }
  | { kind: 'network'; detail: string }
  | { kind: 'offline' }
  | { kind: 'no-token' }
  | { kind: 'pool'; group: string };

export type Translation = {
  // Translated display text; for send-translated messages, the user's original (Entry.text holds the translation).
  text: string;
  // null for a hand-edited translation.
  receipt: Receipt | null;
  at: number;
  // English language name; only send-translated messages carry this marker, never later translations.
  sentIn?: string;
  // 'source': text is of the message before its display (its Lua editDisplay pass and display scripts), which then runs
  // over it as over the message's own text. Absent: text is of the displayed message, shown as it is. Set when the
  // translation is made, by TranslateSwitches ofSource as it was then; the switch read later never changes it.
  of?: 'source';
};

// Character.ownTranslate overrides the shared settings; only runtime/library/characters translateSwitches resolves defaults.
// replies applies to the latest reply; reverse sends translations instead of text; original pairs original paragraphs.
// ofSource: a translation is made of the message before its display, and then shown through it (Translation of).
// Language values are English names consumed by the prompt. model: 번역 모델, absent for the chat's 보조 모델.
export type TranslateSwitches = { replies: boolean; input: boolean; reverse?: boolean; original?: boolean; ofSource?: boolean; replyLanguage?: string; inputLanguage?: string; prompt?: string; model?: ModelRef };

// Entries are append-only; rev orders them, while at is display-only wall time.
// Preserve seed across branches, edits and continuations so existing random tags never reroll.
// staged text has already passed scripts, even after edits. Replay before writes before rendering it.
// reasoning never joins story text or future requests. greeting keeps the original card index.
// raw preserves text from before post-agent polishing through edits (design §6.16).
// direction: what the reply alone was asked (engine/pipeline PromptInput), which one made again in its place is asked too.
export type Entry =
  // First version id equals the message id. follows names a version, including its historical ids, not a message.
  // Null starts a line; older entries without follows use the prior message's pre-existing versions in rev order.
  | { type: 'message'; role: 'user' | 'assistant'; at: number; text: string; receipt: Receipt | null; follows?: string | null; seed?: string; translation?: Translation; staged?: true; before?: Writes; reasoning?: string; greeting?: number; raw?: string; direction?: string }
  // replaces null appends a version; otherwise replace the same slot without growing the count.
  // Edits retain the replaced reply's receipt.
  | { type: 'version'; message: string; replaces: string | null; edit: boolean; at: number; text: string; receipt: Receipt | null; seed?: string; translation?: Translation; staged?: true; before?: Writes; reasoning?: string; greeting?: number; raw?: string; direction?: string }
  // hides: the version deleted for its neighbour here, which older tabs see as a plain switch. Never extend 'delete' for this.
  | { type: 'select'; message: string; version: string; at: number; hides?: string }
  | { type: 'delete'; message: string; at: number }
  | { type: 'restore'; message: string; at: number }
  // A cost the provider booked after the reply, for every receipt with this replyId, those a continued reply
  // carries and translations' included.
  | { type: 'cost'; replyId: string; cost: Cost | null; at: number }
  // A translation made after the version was saved; the latest one for a version is its translation.
  | ({ type: 'translation'; version: string } & Translation)
  // Replay vars after version text. Reply-end writes follow edits only, not retries, continuations or new replies.
  // Button writes (stays) follow the message across versions and move backward on deletion.
  // Manual variable edits (byHand) belong to the version and must never use stays.
  | { type: 'vars'; version: string; set: Writes; at: number; stays?: true; byHand?: true }
  // Latest follow overrides the original link; insertChat can target a later-saved version. Ignore links that loop.
  | { type: 'follow'; message: string; follows: string; at: number }
  // A model call the bot's Lua made (LLM, axLLM) while version was the last one shown, kept so usage and cost count
  // it. It follows the version as vars does.
  | { type: 'call'; version: string; receipt: Receipt; at: number }
  // An agent's memory as the user set it at this version, over what the agent's call left there (Version memories).
  | { type: 'agentMemory'; version: string; agent: string; memory: string; at: number }
  // What a version's reply changed in the chat's state (design §6.1), or what the user changed there by hand. It
  // follows the version through its edits, as vars does, and not through a retry or a continuation.
  | ({ type: 'status'; version: string } & (StatusWrite | { changes: StatusChange[]; at: number; byHand: true }));

// One write of a version's state by a model. of: the definitions it was asked for. unread: the fields whose line could
// not be read. missed: its answer held no block that could be read, so it changed nothing and nothing is guessed.
// receipt: its own call's; null when the reply's model wrote it at the reply's end.
export type StatusWrite = { of: string[]; changes: StatusChange[]; receipt: Receipt | null; at: number; unread?: StatusPlace[]; missed?: true };

// Variable writes in the order made; a later one of a name wins.
export type Writes = [string, string][];

// earlier keeps pre-edit ids oldest first, never retry/continuation ids.
// Apply byHand after message.after in every reader (runtime/chat/chat-context, engine/render).
// User-edited agent memories override generated ones. retouched blocks repolish that would undo edits (user, 2026-10-22).
// status: the writes that stand, a later one in place of an earlier one's part for the definitions it names.
// statusByHand adds up and is replayed after them (statusChanges is the one reader).
export type Version = { id: string; seed: string; text: string; receipt: Receipt | null; edited: boolean; at: number; translation?: Translation; staged?: true; before?: Writes; after?: Writes; byHand?: Writes; calls?: BotCall[]; reasoning?: string; greeting?: number; earlier?: string[]; raw?: string; memories?: Record<string, string>; retouched?: true; status?: StatusWrite[]; statusByHand?: StatusChange[]; direction?: string };
type BotCall = { receipt: Receipt; at: number };
// after: the writes that stay with the message (Entry vars), set after its shown version's own.
export type Message = { id: string; role: 'user' | 'assistant'; at: number; versions: Version[]; selected: number; after?: Writes };

const versionOf = (id: string, entry: Extract<Entry, { type: 'message' | 'version' }>, edited: boolean, staged: boolean): Version => ({
  id,
  seed: entry.seed ?? id,
  text: entry.text,
  receipt: entry.receipt,
  edited,
  at: entry.at,
  ...(entry.translation && { translation: entry.translation }),
  ...(staged && { staged: true }),
  ...(entry.before && { before: entry.before }),
  ...(entry.reasoning && { reasoning: entry.reasoning }),
  ...(entry.greeting !== undefined && { greeting: entry.greeting }),
  ...(entry.raw !== undefined && { raw: entry.raw }),
  ...(entry.direction && { direction: entry.direction }),
});

type Order = { rev: number; pending?: number };

// The writes left standing once the definitions in of are written again.
function besides(writes: readonly StatusWrite[], of: readonly string[]): StatusWrite[] {
  return writes.flatMap((write) => {
    const left = write.of.filter((id) => !of.includes(id));
    if (left.length === write.of.length) return [write];
    if (!left.length) return [];
    const kept = <T extends { definition: string }>(list: T[]) => list.filter(({ definition }) => left.includes(definition));
    return [{ ...write, of: left, changes: kept(write.changes), ...(write.unread && { unread: kept(write.unread) }) }];
  });
}

// All ids ever used by a slot share its founding order. A hidden slot keeps its links with index -1, or its
// continuations would become roots. Only the projected versions are numbered again.
type Slot = Order & { index: number };

// One message group, in log order. Skip references not yet seen in replay, even if they arrive later.
function replay(entries: Stored<'entry'>[]): Pick<FoldedMessage, 'message' | 'deleted' | 'places'> {
  let message: Message | null = null;
  let deleted = false;
  const hidden = new Set<Slot>();
  const places = new Map<string, Slot>();
  const select = (message: Message, slot: Slot, hides?: string) => {
    if (hides === undefined) {
      // An undo's switch back, an older tab's pick, or a continuation or edit that finished after the deletion.
      hidden.delete(slot);
    } else {
      const target = places.get(hides);
      // Two devices may remove opposite versions. A deletion never revives its neighbour or takes the last slot.
      if (target && target !== slot && message.versions.length - hidden.size > 1) hidden.add(target);
      if (hidden.has(slot)) return;
    }
    message.selected = slot.index;
  };
  // By a version's own id only: a translation of a replaced version is not its replacement's.
  const own = new Map<string, Version>();
  const edits = new Map<string, Version>();
  const ids = new Map<Version, string[]>();
  const stand = (id: string, version: Version, earlier: string[] = []) => {
    ids.set(version, [...earlier, id]);
    for (const each of ids.get(version)!) edits.set(each, version);
  };
  const costs = new Map<string, Cost | null>();

  for (const { id, value: entry, rev, pending } of [...entries].sort(entryOrder)) {
    if (entry.type === 'message') {
      const version = versionOf(id, entry, false, entry.staged === true);
      own.set(id, version);
      places.set(id, { rev, pending, index: 0 });
      stand(id, version);
      message = { id, role: entry.role, at: entry.at, versions: [version], selected: 0 };
      continue;
    }
    if (entry.type === 'vars') {
      const version = edits.get(entry.version);
      if (entry.byHand) {
        if (version) version.byHand = [...(version.byHand ?? []), ...entry.set];
        continue;
      }
      const holder = entry.stays ? version && message : version;
      if (holder) holder.after = [...(holder.after ?? []), ...entry.set];
      continue;
    }
    if (entry.type === 'call') {
      const version = edits.get(entry.version);
      if (version) version.calls = [...(version.calls ?? []), { receipt: entry.receipt, at: entry.at }];
      continue;
    }
    if (entry.type === 'agentMemory') {
      const version = edits.get(entry.version);
      if (version) version.memories = { ...version.memories, [entry.agent]: entry.memory };
      continue;
    }
    if (entry.type === 'status') {
      const version = edits.get(entry.version);
      if (!version) continue;
      if ('byHand' in entry) version.statusByHand = [...(version.statusByHand ?? []), ...entry.changes];
      else {
        const { of, changes, receipt, at, unread, missed } = entry;
        version.status = [...besides(version.status ?? [], of), { of, changes, receipt, at, ...(unread && { unread }), ...(missed && { missed }) }];
      }
      continue;
    }
    if (entry.type === 'cost') {
      book(costs, entry.replyId, entry.cost);
      continue;
    }
    if (entry.type === 'translation') {
      const version = own.get(entry.version);
      if (version) version.translation = { text: entry.text, receipt: entry.receipt, at: entry.at, ...(entry.of && { of: entry.of }) };
      continue;
    }
    if (!message || entry.message !== message.id) continue;
    if (entry.type === 'version') {
      const slot = (entry.replaces === null ? undefined : places.get(entry.replaces)) ?? { rev, pending, index: message.versions.length };
      const edited = entry.edit ? message.versions[slot.index] : undefined;
      const version = versionOf(id, entry, entry.edit, entry.staged === true || edited?.staged === true);
      if (edited) {
        if (edited.before) version.before = [...edited.before, ...(entry.before ?? [])];
        if (edited.after) version.after = edited.after;
        if (edited.byHand) version.byHand = edited.byHand;
        if (edited.calls) version.calls = edited.calls;
        if (edited.reasoning) version.reasoning = edited.reasoning;
        if (edited.direction) version.direction = edited.direction;
        if (edited.memories) version.memories = edited.memories;
        if (edited.status) version.status = edited.status;
        if (edited.statusByHand) version.statusByHand = edited.statusByHand;
        if (edited.raw !== undefined && entry.raw === undefined) {
          version.raw = edited.raw;
          if (entry.text !== edited.raw) version.retouched = true;
        }
        version.earlier = ids.get(edited)!;
      }
      own.set(id, version);
      stand(id, version, edited && ids.get(edited));
      message.versions[slot.index] = version;
      places.set(id, slot);
      select(message, slot);
    } else if (entry.type === 'select') {
      const slot = places.get(entry.version);
      if (slot) select(message, slot, entry.hides);
    } else if (entry.type === 'delete') {
      deleted = true;
    } else if (entry.type === 'restore') {
      deleted = false;
    }
  }

  if (!message) return { message, deleted, places };
  if (hidden.size) {
    const kept: Version[] = [];
    for (const [index, version] of message.versions.entries()) {
      const slot = places.get(version.id)!;
      slot.index = hidden.has(slot) ? -1 : kept.length;
      if (slot.index !== -1) kept.push(version);
      // A concurrently removed neighbour leaves the closest earlier version, or the first remaining one.
      if (index === message.selected) message.selected = Math.max(0, kept.length - 1);
    }
    message.versions = kept;
  }

  const settled = (receipt: Receipt): Receipt => {
    const earlier = receipt.continues && settled(receipt.continues);
    const own = receipt.cost === 'pending' && receipt.replyId && costs.has(receipt.replyId) ? { ...receipt, cost: costs.get(receipt.replyId)! } : receipt;
    return earlier === receipt.continues ? own : { ...own, continues: earlier };
  };
  message.versions = message.versions.map((version) => {
    const receipt = version.receipt && settled(version.receipt);
    const translated = version.translation?.receipt && settled(version.translation.receipt);
    const made = version.calls?.map((call) => ({ ...call, receipt: settled(call.receipt) }));
    const written = version.status?.map((write) => (write.receipt ? { ...write, receipt: settled(write.receipt) } : write));
    const same = <T extends { receipt: Receipt | null }>(now: T[] | undefined, was: T[] | undefined) => !now?.some((each, index) => each.receipt !== was![index]!.receipt);
    if (receipt === version.receipt && translated === version.translation?.receipt && same(made, version.calls) && same(written, version.status)) return version;
    return { ...version, receipt, ...(version.translation && { translation: { ...version.translation, receipt: translated ?? null } }), ...(made && { calls: made }), ...(written && { status: written }) };
  });
  return { message, deleted, places };
}

type EntryIndex = { group: string | null; reference?: string; cost?: string; rev: number; pending?: number; at: number };
// moved: the order of the follow entry that set follows; null when the message's own entry did.
type FoldedMessage = { entries: Set<string>; costs: Set<string>; message: Message | null; deleted: boolean; places: Map<string, Slot>; follows: string | null | undefined; moved: Order | null };
// slot: the one of from's versions it continues; null for a message saved before follows (Entry).
type Edge = { group: FoldedMessage; slot: number | null };
export const entryOrder = (a: { rev: number; pending?: number }, b: { rev: number; pending?: number }) => (a.pending ?? 0) - (b.pending ?? 0) || a.rev - b.rev;

// Only indexes and the projection live here. Values, including pending writes, are always read from the store.
export class ChatFold {
  private readonly dirty = new Set<string>();
  private readonly entries = new Map<string, EntryIndex>();
  private readonly references = new Map<string, Set<string>>();
  private readonly costs = new Map<string, Set<string>>();
  private readonly costUsers = new Map<string, Set<string>>();
  private readonly groups = new Map<string, FoldedMessage>();
  private result: { messages: Message[]; at: number | null } = { messages: [], at: null };

  constructor(private readonly read: (id: string) => Stored<'entry'> | null) {}

  changed(id: string) { this.dirty.add(id); }

  snapshot(): { messages: Message[]; at: number | null } {
    if (!this.dirty.size) return this.result;
    const touched = new Set<string>();
    const costs = new Set<string>();
    const ids = new Set(this.dirty);
    this.dirty.clear();
    for (const id of ids) for (const reference of this.references.get(id) ?? []) ids.add(reference);
    for (const id of ids) {
      const old = this.entries.get(id);
      if (old && old.group !== null) {
        this.groups.get(old.group)!.entries.delete(id);
        touched.add(old.group);
      }
      if (old?.reference) this.remove(this.references, old.reference, id);
      if (old?.cost) { this.remove(this.costs, old.cost, id); costs.add(old.cost); }
      const stored = this.read(id);
      if (!stored) { this.entries.delete(id); continue; }
      const { value, rev, pending } = stored;
      const reference = 'version' in value && !('message' in value) ? value.version : undefined;
      const target = reference ? this.read(reference)?.value : undefined;
      const group = value.type === 'message' ? id : 'message' in value ? value.message
        : target?.type === 'message' ? reference! : target?.type === 'version' ? target.message : null;
      const cost = value.type === 'cost' ? value.replyId : undefined;
      this.entries.set(id, { group, reference, cost, rev, pending, at: value.at });
      if (reference) this.add(this.references, reference, id);
      if (cost) { this.add(this.costs, cost, id); costs.add(cost); }
      if (group !== null) {
        let held = this.groups.get(group);
        if (!held) this.groups.set(group, (held = { entries: new Set(), costs: new Set(), message: null, deleted: false, places: new Map(), follows: undefined, moved: null }));
        held.entries.add(id);
        touched.add(group);
      }
    }
    for (const cost of costs) for (const group of this.costUsers.get(cost) ?? []) touched.add(group);
    for (const id of touched) {
      const group = this.groups.get(id)!;
      for (const cost of group.costs) this.remove(this.costUsers, cost, id);
      group.costs.clear();
      const entries = [...group.entries].map((entry) => this.read(entry)!);
      const receipt = (value: Receipt | null) => {
        for (const call of value ? calls(value) : []) if (call.replyId) group.costs.add(call.replyId);
      };
      for (const { value } of entries) {
        if ('receipt' in value) receipt(value.receipt);
        if ('translation' in value && value.translation) receipt(value.translation.receipt);
      }
      for (const cost of group.costs) {
        this.add(this.costUsers, cost, id);
        for (const entry of this.costs.get(cost) ?? []) entries.push(this.read(entry)!);
      }
      Object.assign(group, replay(entries));
      const head = entries.find((entry) => entry.id === id)?.value;
      const moved = entries.filter(({ value }) => value.type === 'follow').sort(entryOrder).at(-1);
      group.follows = moved ? (moved.value as Extract<Entry, { type: 'follow' }>).follows : head?.type === 'message' ? head.follows : undefined;
      group.moved = moved ? { rev: moved.rev, pending: moved.pending } : null;
      if (!group.entries.size) this.groups.delete(id);
    }
    const messages: Message[] = [];
    for (const { group } of this.walk(false)) {
      const message = group.message!;
      if (!group.deleted) messages.push(message);
      else if (messages.length && message.after) {
        const last = messages.at(-1)!;
        messages[messages.length - 1] = { ...last, after: [...(last.after ?? []), ...message.after] };
      }
    }
    let latest: EntryIndex | null = null;
    for (const entry of this.entries.values()) if (!latest || entry.rev >= latest.rev) latest = entry;
    this.result = { messages, at: latest?.at ?? null };
    return this.result;
  }

  // Include every switchable version, not just visible messages; resolve predecessors past deleted messages
  // through their selected version only, matching the story.
  tree(): { message: Message; follows: string | null }[] {
    this.snapshot();
    const out: { message: Message; follows: string | null }[] = [];
    const held = new Map<string, number>();
    for (const { group, follows } of this.walk(true)) {
      const message = group.message!;
      if (!group.deleted) {
        for (const { id } of message.versions) held.set(id, out.length);
        out.push({ message, follows });
        continue;
      }
      const at = follows === null ? undefined : held.get(follows);
      if (at === undefined || !message.after) continue;
      const kept = out[at]!;
      out[at] = { ...kept, message: { ...kept.message, after: [...(kept.message.after ?? []), ...message.after] } };
    }
    return out;
  }

  // Walk iteratively for long chats. Visit sibling continuations in rev order so concurrent replies both appear;
  // every traverses all versions rather than only the selected one.
  private walk(every: boolean): { group: FoldedMessage; follows: string | null }[] {
    const ordered = [...this.groups.values()].filter((group) => group.message !== null)
      .sort((a, b) => entryOrder(this.entries.get(a.message!.id)!, this.entries.get(b.message!.id)!));
    // Original follows must target an earlier-saved version or start a new line.
    // Concurrent follow moves can loop; cut the latest move into a new line.
    const owner = new Map<string, FoldedMessage>();
    for (const group of ordered) for (const id of group.places.keys()) owner.set(id, group);
    const parents = new Map<FoldedMessage, Edge & { parent: FoldedMessage }>();
    let previous: FoldedMessage | undefined;
    for (const group of ordered) {
      const named = group.follows ? owner.get(group.follows) : undefined;
      const slot = named && named.places.get(group.follows!)!;
      const saved = slot && entryOrder(slot, group.moved ?? this.entries.get(group.message!.id)!) < 0;
      const parent = group.follows === undefined ? previous : saved ? named : undefined;
      if (parent) parents.set(group, { group, slot: slot?.index ?? null, parent });
      previous = group;
    }
    const seen = new Map<FoldedMessage, 'path' | 'done'>();
    for (const start of ordered) {
      const path: FoldedMessage[] = [];
      for (let at: FoldedMessage | undefined = start; at && seen.get(at) !== 'done'; at = parents.get(at)?.parent) {
        if (seen.get(at) === 'path') {
          const loop = path.slice(path.indexOf(at)).filter((member) => member.moved);
          parents.delete(loop.sort((a, b) => entryOrder(a.moved!, b.moved!)).at(-1) ?? at);
          break;
        }
        seen.set(at, 'path');
        path.push(at);
      }
      for (const member of path) seen.set(member, 'done');
    }
    // Inserted continuations inherit the displaced message's position, not their later save order, transitively.
    const order = new Map<FoldedMessage, EntryIndex>(ordered.map((group) => [group, this.entries.get(group.message!.id)!]));
    for (const group of ordered) {
      if (!group.moved) continue;
      const held = order.get(group)!;
      for (let at = parents.get(group)?.parent; at && entryOrder(held, order.get(at)!) < 0; at = parents.get(at)?.parent) order.set(at, held);
    }
    const edges = new Map<FoldedMessage, Edge[]>();
    const roots: FoldedMessage[] = [];
    for (const group of ordered) {
      const edge = parents.get(group);
      if (!edge) roots.push(group);
      else {
        const held = edges.get(edge.parent);
        if (held) held.push(edge);
        else edges.set(edge.parent, [edge]);
      }
    }
    for (const kids of edges.values()) kids.sort((a, b) => entryOrder(order.get(a.group)!, order.get(b.group)!));
    const out: { group: FoldedMessage; follows: string | null }[] = [];
    const stack: { group: FoldedMessage; follows: string | null }[] = roots.map((group) => ({ group, follows: null })).reverse();
    while (stack.length) {
      const next = stack.pop()!;
      out.push(next);
      const { group } = next;
      const { versions, selected } = group.message!;
      const kids = (edges.get(group) ?? []).flatMap(({ group: kid, slot }) => {
        const order = this.entries.get(kid.message!.id)!;
        const before = (version: Version) => entryOrder(group.places.get(version.id)!, order) < 0;
        const continued = slot ?? (before(versions[selected]!) ? selected : versions.findLastIndex(before));
        if (continued === -1 || (continued !== selected && (!every || group.deleted))) return [];
        return [{ group: kid, follows: group.deleted ? next.follows : versions[continued]!.id }];
      });
      stack.push(...kids.reverse());
    }
    return out;
  }

  private add(index: Map<string, Set<string>>, key: string, id: string) {
    const ids = index.get(key);
    if (ids) ids.add(id);
    else index.set(key, new Set([id]));
  }

  private remove(index: Map<string, Set<string>>, key: string, id: string) {
    const ids = index.get(key)!;
    ids.delete(id);
    if (!ids.size) index.delete(key);
  }
}

function folded(entries: Stored<'entry'>[]): ChatFold {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const projection = new ChatFold((id) => byId.get(id) ?? null);
  for (const id of byId.keys()) projection.changed(id);
  return projection;
}

export const fold = (entries: Stored<'entry'>[]): Message[] => folded(entries).snapshot().messages;

export const foldTree = (entries: Stored<'entry'>[]) => folded(entries).tree();

export const shown = (message: Message): Version => message.versions[message.selected]!;

// What the shown versions changed in the chat's state, in order: each one's writes, then what the user changed there.
// The state after them is model/status statusAfter's.
export const statusSteps = (messages: readonly Message[]): { key: string; changes: StatusChange[] }[] =>
  messages.map((message) => {
    const { status = [], statusByHand = [] } = shown(message);
    return { key: message.id, changes: [...status.flatMap(({ changes }) => changes), ...statusByHand] };
  });

// With what the chat started from (Chat.status) before them.
export const statusChanges = (chat: Pick<Chat, 'status'>, messages: readonly Message[]): StatusChange[] => [...(chat.status ?? []), ...statusSteps(messages).flatMap(({ changes }) => changes)];

// Resolve historical ids to current versions so attached data (e.g. illustrations) follows edits.
export const standing = (messages: readonly Message[]): Map<string, string> =>
  new Map(messages.flatMap(({ versions }) => versions.flatMap(({ id, earlier = [] }) => [...earlier, id].map((each): [string, string] => [each, id]))));

// Whether a version is the one an id named or an edit of it.
export const standsFor = ({ id, earlier }: Version, named: string) => id === named || earlier?.includes(named) === true;

// Agent polish is saved as an edit but retains raw; neither it nor a later user retouch counts as user-authored here.
export const handEdited = (version: Version) => version.edited && version.raw === undefined;

// An edit that changed the text and left the translation keeps the translation's time (runtime/chat/chat-log editMessage).
export const translationOutdated = (version: Version) => version.edited && version.translation !== undefined && version.translation.at < version.at;

export const calls = (receipt: Receipt): Receipt[] => [...(receipt.continues ? calls(receipt.continues) : []), receipt];

// A reply's web search over every call it took, each query and page once; null for a reply that searched in none.
export function replyWebSearch(receipt: Receipt): WebSearched | null {
  const found = calls(receipt).flatMap(({ webSearch }) => webSearch ?? []);
  if (!found.length) return null;
  const billed = found.reduce((sum, each) => sum + (each.billed ?? 0), 0);
  const sources = found.flatMap((each) => each.sources);
  return { queries: [...new Set(found.flatMap((each) => each.queries))], sources: sources.filter(({ url }, at) => sources.findIndex((each) => each.url === url) === at), ...(billed && { billed }) };
}

const lines = (text: string) =>
  text
    .replace(/<[^>]*>/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

export const firstLine = (text: string) => lines(text)[0] ?? '';

const prose = (line: string) => !line.startsWith('#') && /\p{L}{2}/u.test(line.replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】/g, ''));

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
// The stored text still holds its CBS, which the displayed one shows filled ({{char}} enters → Luna enters).
const CBS_PART = /\{\{[\s\S]*?\}\}|<(?:user|char|bot)>/gi;
// Shorter, a piece between two tags ('. ') would be found in any line.
const PIECE_LEAST = 6;

// Ignore repeated status lines and display-script additions: hidden settings panels can otherwise look like prose.
// story must be the message's own text.
export function previewLine(text: string, story: string): string {
  const all = lines(text);
  const pieces = story.split(CBS_PART).flatMap(lines).map(squash);
  const own = (line: string) => pieces.some((piece) => piece.includes(line) || (piece.length >= PIECE_LEAST && line.includes(piece)));
  return all.find((line) => prose(line) && own(squash(line))) ?? all.find(prose) ?? all[0] ?? '';
}

// An untitled branch's or copy's title: its origin's name as kept, with which of the two it is.
export const originTitle = ({ name, after, left }: NonNullable<Chat['origin']>) => `${name} · ${left !== undefined ? '이어짐' : after === null ? '사본' : '분기'}`;

// texts: each message's text as it is displayed (engine/render, which the model cannot call).
export function chatTitle(chat: Chat, messages: Message[], texts: string[]): string {
  if (chat.title) return chat.title;
  if (chat.origin) return originTitle(chat.origin);
  const first = messages.findIndex((message) => message.role === 'user');
  return (first !== -1 && firstLine(texts[first]!)) || '새 채팅';
}

// count and preview are null while the chat has no saved summary.
export type ChatSummary = { id: string; chat: Chat; count: number | null; title: string; preview: string | null; at: number | null; order: number };
export const chatFolderOf = ({ chat }: Pick<ChatSummary, 'chat'>) => chat.folder ?? null;
export type ChatItem = ChatSummary & { count: number; preview: string; messages: Message[] };
export type SummaryRead = StoreRead & { rev: number };
// Only long chats carry a second line in the account feed. The last line is already in preview.
export const OPENING_MESSAGES = 100;
export type Summary = {
  version: number;
  head: number;
  chatRev: number;
  dependencies: SummaryRead[];
  rendered: { now: number; timeZone: string };
  character: string | null;
  title: string;
  preview: string;
  opening?: { previous: string; previousRole: Message['role']; lastRole: Message['role'] } | null;
  count: number;
  at: number | null;
  order: number;
  recent: RecentModel[];
  // The chat's bot judged stuck (runtime ChatProjections.verdict), on the reads that stand for it; absent when never.
  stuck?: { dependencies: SummaryRead[] };
};
export type RecentModel = { at: number; ref: ModelRef };

// A message's own translation is what the user typed, when its text is that sent (Translation sentIn).
export const translationPurpose = ({ sentIn }: Translation): CallPurpose => (sentIn === undefined ? 'translation' : 'input');

export const usageCall = ({ id, connection, model, modelName, source, usage, cost, calibration }: Receipt, at: number): UsageCall => ({ at, call: { id, connection, model, modelName, source, usage, cost, ...(calibration && { calibration }) } });

// Every reply call of a log that kept a cache forecast, once each, at its first entry.
export function loggedForecasts(entries: Iterable<Entry>): { call: string; at: number; forecast: CacheForecast }[] {
  const kept = new Map<string, { call: string; at: number; forecast: CacheForecast }>();
  for (const entry of entries) {
    if (entry.type !== 'message' && entry.type !== 'version') continue;
    for (const call of entry.receipt ? calls(entry.receipt) : []) if (call.forecast && !kept.has(call.id)) kept.set(call.id, { call: call.id, at: entry.at, forecast: call.forecast });
  }
  return [...kept.values()];
}

// Include hidden/deleted versions and replaced translations; shared receipts count once, at their first entry.
// A call entry keeps a bot's model call or an embedding: only a generated receipt carries a calibration, and only since
// receipts kept one, so one without is not known.
export function loggedCalls(entries: Iterable<Entry>): { calls: LoggedCall[]; booked: { call: string; cost: Cost | null }[] } {
  const kept = new Map<string, LoggedCall>();
  const replies = new Map<string, string[]>();
  const booked: { replyId: string; cost: Cost | null }[] = [];
  const keep = (receipt: Receipt | null | undefined, at: number, purpose: CallPurpose | null) => {
    for (const call of receipt ? calls(receipt) : []) {
      if (kept.has(call.id)) continue;
      kept.set(call.id, { ...usageCall(call, at), purpose });
      if (call.replyId) replies.set(call.replyId, [...(replies.get(call.replyId) ?? []), call.id]);
    }
  };
  const keepReply = (receipt: Receipt | null, at: number) => {
    keep(receipt, at, 'reply');
    for (const call of receipt ? calls(receipt) : []) {
      keep(call.preread?.receipt, at, 'preread');
      for (const run of call.agents ?? []) keep(run.receipt, at, 'agent');
    }
  };
  for (const entry of entries) {
    if (entry.type === 'message' || entry.type === 'version') {
      keepReply(entry.receipt, entry.at);
      if (entry.translation) keep(entry.translation.receipt, entry.translation.at, translationPurpose(entry.translation));
    } else if (entry.type === 'translation') keep(entry.receipt, entry.at, 'translation');
    else if (entry.type === 'call') keep(entry.receipt, entry.at, entry.receipt.calibration ? 'script' : null);
    else if (entry.type === 'status' && !('byHand' in entry)) keep(entry.receipt, entry.at, 'status');
    else if (entry.type === 'cost') booked.push(entry);
  }
  return { calls: [...kept.values()], booked: booked.flatMap(({ replyId, cost }) => (replies.get(replyId) ?? []).map((call) => ({ call, cost }))) };
}

export const callRef = ({ connection, model, entry }: Pick<Receipt, 'connection' | 'model' | 'entry'>): ModelRef => ({ connection, model: entry ?? model });

function latest(used: RecentModel[], limit: number): RecentModel[] {
  const seen = new Set<string>();
  const kept: RecentModel[] = [];
  for (const model of used.toSorted((a, b) => b.at - a.at)) {
    const key = `${model.ref.connection}/${model.ref.model}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(model);
    if (kept.length === limit) break;
  }
  return kept;
}

export const recentIn = (messages: Message[]): RecentModel[] =>
  latest(messages.flatMap(({ versions }) => versions.flatMap((version) => (version.receipt ? [{ at: version.at, ref: callRef(version.receipt) }] : []))), 3);

export const recentModels = (chats: RecentModel[][], limit: number): ModelRef[] => latest(chats.flat(), limit).map(({ ref }) => ref);
