import { toolId } from '../model/tool';
import { autoDiagnose, openFailure } from '../runtime/diagnostics/auto-diagnosis';
import type { ToolFrames, ToolMenu, ToolRooms } from '../runtime/tools/facade';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { PictureUrl } from '../engine/assets';
import type { ChatScope } from '../engine/render';
import { nest, type FolderSet } from '../model/folders';
import { binned, live } from '../model/library';
import type { Kind, Stored } from '../model/kinds';
import type { Summary } from '../model/chat';
import type { AccountFacts, Standing } from '../runtime/account/account';
import type { Memory } from '../model/memory';
import type { Files } from '../runtime/files/files';
import type { Illustrating } from '../runtime/tasks/illustrate';
import type { Reading } from '../runtime/tasks/speech';
import type { Commenting } from '../runtime/tasks/mascot';
import type { StatusWriting } from '../runtime/tasks/status';
import type { Polishing } from '../runtime/tasks/agents';
import type { Likenesses, LikenessRuns } from '../runtime/tasks/likeness';
import type { Remembering } from '../runtime/tasks/memory';
import { modulesAndPlugins, modulesOf } from '../runtime/library/modules';
import { draftsOf } from '../runtime/tools/drafts';
import type { Session } from '../runtime/session';
import { CapturedRead, type ChatScopeRead, type Opening } from '../runtime/store/read-model';
import type { ScriptsState } from '../runtime/scripts/interactions';
import { isHalted, type ObjectStore } from '../runtime/store/store';
import type { Turn } from '../runtime/chat/talk';
import type { TranslatorFailure } from '../runtime/tasks/translate';
import { Saves } from './common/saveQueue';

// admin/localProviders/proxy come from session opening; facts track later server answers.
// Guests have no lock/logout, only signup/sign-in doors; signupOpen follows the operator cap.
export type GuestDoors = { signupOpen: boolean; onSignup: () => void; onSignIn: () => void };
export type Account = { admin: boolean; localProviders: readonly string[]; proxy: boolean; facts: AccountFacts } & (
  | { guest: null; onChangePassword: (current: string, password: string) => Promise<string | null>; onLock: () => void; onLogout: () => Promise<string | null> }
  | { guest: GuestDoors }
);

// Allow two slow save round trips, but bound outage waits so leaving cannot hang forever.
const LEAVING_WAIT = 10_000;

// A leave held back by unsaved work, which goes anyway when pressed.
type HeldLeave ={ go: () => Promise<string | null> | void };

const SessionContext = createContext<{ session: Session; account: Account; saves: Saves; held: HeldLeave | null } | null>(null);

export function SessionProvider({ session, account, children }: { session: Session; account: Account; children: ReactNode }) {
  // One session's save queues, closed with it: a queue kept past it would write its change into the next account.
  const saves = useMemo(() => new Saves(window, session.store.unsentWrites), [session]);
  useEffect(() => () => saves.close(), [saves]);
  const [held, setHeld] = useState<HeldLeave | null>(null);
  // Leaving closes the session, which drops what has not been written: it waits for the saves, and when they are not
  // stored by the bound it stays and holds the leave for the user to confirm.
  const leaving = useMemo<Account>(() => {
    const after = (go: HeldLeave['go']) => async () => {
      if (await saves.settled(LEAVING_WAIT)) return (await go()) ?? null;
      setHeld({ go });
      return null;
    };
    const quiet = (go: () => void) => () => void after(go)();
    if (account.guest) return { ...account, guest: { ...account.guest, onSignup: quiet(account.guest.onSignup), onSignIn: quiet(account.guest.onSignIn) } };
    return { ...account, onLock: quiet(account.onLock), onLogout: after(account.onLogout) };
  }, [account, saves]);
  return <SessionContext value={{ session, account: leaving, saves, held }}>{children}</SessionContext>;
}

function useOpen() {
  const open = useContext(SessionContext);
  if (!open) throw new Error('session hook outside SessionProvider');
  return open;
}

export const useSession = (): Session => useOpen().session;
export const useAccount = (): Account => useOpen().account;
// For what only an account has, such as 탈퇴: a guest's screens never render it.
export function useSignedIn(): Extract<Account, { guest: null }> {
  const account = useAccount();
  if (account.guest) throw new Error('account-only part rendered for a guest');
  return account;
}
export const useSaves = (): Saves => useOpen().saves;
export const useHeldLeave = (): HeldLeave | null => useOpen().held;
export const useStore = (): ObjectStore => useSession().store;
export const useFiles = (): Files => useSession().files;

export function useStanding(): Standing {
  const { facts } = useAccount();
  return useSyncExternalStore(facts.subscribe, facts.snapshot);
}
export const useLikenesses = (): Likenesses => useSession().likenesses;

// What this session's open chats of the character asked for by name and found no picture for (runtime/files/assets).
export function useUnfoundAssets(character: string): ReadonlySet<string> {
  const { unfound } = useSession();
  return useSyncExternalStore(unfound.subscribe, () => unfound.of(character));
}

// The function is a new one when a picture has loaded, so what shows pictures renders again.
export function useAssetUrl(inputs: readonly unknown[]): PictureUrl {
  const { assets } = useSession();
  // Keep the chat-id key stable on first save so mounted picture URLs survive.
  // Inputs must cover every condition that changes this consumer's lookups, including no longer showing a picture.
  const watch = useMemo(() => assets.watch(), [assets]);
  const version = useSyncExternalStore(assets.subscribe, watch.snapshot);
  const view = useMemo(() => watch.view(), [watch, version, ...inputs]);
  useLayoutEffect(view.hold, [view]);
  return view.url;
}

// Every snapshot below is held until its own inputs change: fresh selector arrays would make React re-render forever.
export function useChats() {
  const { read } = useSession();
  return useSyncExternalStore(read.chats.subscribe, read.chats.snapshot);
}

// Holds a chat open while it is there. reports: a failure to open is this holder's to diagnose. there: whether it is.
// retry: opens it again.
function useChatLease(id: string | null, reports: boolean) {
  const { store } = useSession();
  const there = id !== null && live(store.get('chat', id)) !== null;
  const [attempt, retry] = useReducer((value: number) => value + 1, 0);
  useEffect(() => {
    if (id === null || !there) return;
    store.evaluation.prepareDisplay();
    const lease = store.retainChat(id);
    if (reports) void lease.ready.then((failure) => {
      // A lease released before its chat opened ends it stopped, which is leaving the chat, not a failure.
      if (failure && !isHalted(failure)) autoDiagnose({ event: 'chat-unopened', detail: openFailure(failure.error) });
    });
    // Released once the commit's effects have all run: a chat that passes from one holder to another in one commit
    // (useChatOpening to the chat's page) is never without one, which would unload it.
    return () => queueMicrotask(lease.release);
  }, [store, id, attempt, there, reports]);
  return { there, retry };
}

export function useChatModel(id: string | null) {
  const { read } = useSession();
  const { retry } = useChatLease(id, true);
  const value = useRead(id === null ? null : read.chat(id), snapshotNull);
  const { state, error } = useRead(id === null ? null : read.scope(id), snapshotUnloaded);
  return { model: value, state, error, retry };
}

// Whether the chat is still opening, neither loaded nor failed, held open from here meanwhile: for what stays on
// screen until it has (Layout.tsx). A failure is its page's to report, which opens it once more. Read as the one
// flag, so its reader draws again only when the answer changes.
export function useChatOpening(id: string | null) {
  const { read } = useSession();
  const { there } = useChatLease(id, false);
  const scope = id === null ? null : read.scope(id);
  return useSyncExternalStore(scope?.subscribe ?? subscribeNothing, () => {
    const state = there ? scope!.snapshot().state : null;
    return state === 'unloaded' || state === 'loading';
  });
}

export function useChatSummary(id: string | null) {
  const { read } = useSession();
  return useRead(id === null ? null : read.summary(id), snapshotNull);
}

export function useChatPreview(id: string | null) {
  const store = useStore();
  const saved = useSyncExternalStore(store.subscribe, () => id === null ? null : store.projections.opening(id));
  const [confirmed, setConfirmed] = useState<Summary | null>(null);
  useEffect(() => {
    if (id === null || !saved) return;
    const controller = new AbortController();
    void store.confirmEntryHead(id, saved.head, controller.signal).then((current) => {
      if (!controller.signal.aborted && current) setConfirmed(saved);
    });
    return () => controller.abort();
  }, [store, id, saved]);
  return saved === confirmed ? saved : null;
}

export function useSummaries() {
  const summaries = useKind('summary');
  const chats = useChats();
  return useMemo(() => {
    const ids = new Set(chats.map((chat) => chat.id));
    return summaries.filter((summary) => summary.parent !== null && ids.has(summary.parent));
  }, [summaries, chats]);
}

export function useLibrary() {
  const { read } = useSession();
  return useSyncExternalStore(read.library.subscribe, read.library.snapshot);
}

function useKind<K extends Kind>(kind: K) {
  const model = useSession().read.kind(kind);
  return useSyncExternalStore(model.subscribe, model.snapshot);
}

export const useConnections = () => useKind('connection');
// A model's reply received in this account, a deleted chat's too (a version with a receipt, Summary.recent): what stops
// offering the tutorials (design §6.17).
export function useReplied() {
  const summaries = useKind('summary');
  return useMemo(() => summaries.some(({ value }) => value.recent.length > 0), [summaries]);
}
export const useShares = () => useKind('share');
export const usePresence = () => useKind('presence');
// all is the memo's key only: it is a new array exactly when one changed.
function useLive<K extends 'prompt' | 'persona' | 'profile'>(kind: K) {
  const all = useKind(kind);
  return useMemo(() => all.filter(live), [all]);
}
// The folders of one kind as a tree; characters' come with the library (useLibrary).
// A chat folder set must keep its identity across renders (useMemo), or the tree is built again each time.
export function useFolders(set: Exclude<FolderSet, 'character'>) {
  const all = useKind('folder');
  return useMemo(() => nest(all, set), [all, set]);
}
export const usePrompts = () => useLive('prompt');
export const usePersonas = () => useLive('persona');
export const useProfiles = () => useLive('profile');
// A deleted one is not among them (runtime/library/modules modulesOf).
export function useModules() {
  const store = useStore();
  const all = useKind('module');
  return useMemo(() => modulesOf(store), [store, all]);
}
export function useModulesAndPlugins() {
  const store = useStore();
  const modules = useKind('module');
  const tools = useTools();
  return useMemo(() => modulesAndPlugins(store), [store, modules, tools]);
}
// 설정 › 플러그인's 만드는 중: the studio's drafts, last edited first.
export function usePluginDrafts() {
  const store = useStore();
  const all = useKind('tooldraft');
  return useMemo(() => draftsOf(store), [store, all]);
}
export function useBin() {
  const modules = useKind('module');
  const prompts = useKind('prompt');
  const personas = useKind('persona');
  const profiles = useKind('profile');
  return useMemo(() => ({ modules: binned(modules), prompts: binned(prompts), personas: binned(personas), profiles: binned(profiles) }), [modules, prompts, personas, profiles]);
}
// parent null is a chat not saved yet, which has none.
export function useChildren<K extends 'lore' | 'asset' | 'illustration' | 'speech' | 'remark' | 'toolchat' | 'toolfile' | 'inlay'>(kind: K, parent: string | null): Stored<K>[] {
  const { read } = useSession();
  return useRead(parent === null ? null : read.children(kind, parent), snapshotNone);
}
// Retain per-parent list identities; key parents by contents, not the caller's fresh array identity.
export function useChildrenOf<K extends 'lore' | 'asset'>(kind: K, parents: readonly string[]): Stored<K>[][] {
  const { read } = useSession();
  const key = parents.join();
  const { subscribe, snapshot } = useMemo(() => {
    const models = parents.map((parent) => read.children(kind, parent));
    let held: Stored<K>[][] = [];
    return {
      subscribe: (listener: () => void) => {
        const stops = models.map((model) => model.subscribe(listener));
        return () => stops.forEach((stop) => stop());
      },
      snapshot: () => {
        const lists = models.map((model) => model.snapshot());
        if (lists.length !== held.length || lists.some((list, index) => list !== held[index])) held = lists;
        return held;
      },
    };
  }, [read, kind, key]);
  return useSyncExternalStore(subscribe, snapshot);
}
export function useSettings() {
  const { read } = useSession();
  return useSyncExternalStore(read.settings.subscribe, read.settings.snapshot);
}
export function useUnreadable() {
  const { read } = useSession();
  return useSyncExternalStore(read.unreadable.subscribe, read.unreadable.snapshot);
}

const subscribeNothing = () => () => {};
const snapshotNull = () => null;
const NONE: never[] = [];
const snapshotNone = () => NONE;
const UNLOADED: ChatScopeRead = { state: 'unloaded', error: null };
const snapshotUnloaded = () => UNLOADED;

function useRead<T>(model: { subscribe: (listener: () => void) => () => void; snapshot: () => T } | null, absent: () => T): T {
  return useSyncExternalStore(model?.subscribe ?? subscribeNothing, model?.snapshot ?? absent);
}

export function useCharacter(id: string | null) {
  const { read } = useSession();
  return useRead(id === null ? null : read.character(id), snapshotNull);
}

export function useStored<K extends Kind>(kind: K, id: string | null): Stored<K> | null {
  const { read } = useSession();
  return useRead(id === null ? null : read.object(kind, id), snapshotNull);
}

// A render's read through runtime functions that take the store, subscribed to exactly what it read. inputs: every value
// besides the store that the read takes.
export function useCaptured<T>(read: (store: ObjectStore) => T, inputs: unknown[]): T {
  const { store } = useSession();
  const model = useMemo(() => new CapturedRead<T>(store), [store]);
  return useSyncExternalStore(model.subscribe, () => model.read(read, inputs));
}

export function useChatDisplay(id: string, opening: Opening, screen: ChatScope['screen']) {
  const { read, talk, illustrator, translator, display } = useSession();
  const model = useMemo(() => read.screen(id, talk, illustrator, translator, opening, display), [read, talk, illustrator, translator, display, id]);
  // The first layout installs viewport/greeting inputs before the external-store subscription; evaluation publishes asynchronously.
  useLayoutEffect(() => {
    model.setInputs(opening, screen);
  }, [model, opening.chat, opening.messages, screen?.width, screen?.height]);
  const snapshot = useSyncExternalStore(model.subscribe, model.snapshot);
  return useMemo(() => ({ ...snapshot, retry: () => void model.refresh(), retryRegex: () => model.retryRegex() }), [snapshot, model]);
}

// The reply the chat's turn is writing, null with no turn. Not the turn: that is a new one with every chunk of its
// text, and a screen that read it would render again for each.
export function useReplying(chat: string): Turn['reply'] | null {
  const { talk } = useSession();
  return useSyncExternalStore(talk.subscribe, () => talk.snapshot(chat)?.reply ?? null);
}

export function useReplyActivity() {
  const { talk, translator } = useSession();
  const writing = useSyncExternalStore(talk.subscribe, talk.writing);
  const translating = useSyncExternalStore(translator.replyTranslations.subscribe, translator.replyTranslations.snapshot);
  return (id: string) => writing.has(id) ? '생성 중' : translating.has(id) ? '번역 중' : undefined;
}

// One version's translation run, read by the row showing it: the translator's state is new with every chunk of a
// text being translated, and a screen that read it whole would render again for each.
export function useTranslatingVersion(version: string): { text: string | null; failed: TranslatorFailure | null; awaited: boolean } {
  const { translator } = useSession();
  const text = useSyncExternalStore(translator.subscribe, () => translator.snapshot().live.get(version)?.text ?? null);
  const failed = useSyncExternalStore(translator.subscribe, () => translator.snapshot().failed.get(version) ?? null);
  const awaited = useSyncExternalStore(translator.subscribe, () => translator.snapshot().awaited.has(version));
  return { text, failed, awaited };
}

export function useChatMemory(id: string | null): Memory | null {
  const { read } = useSession();
  return useRead(id === null ? null : read.memory(id), snapshotNull);
}

export function useIllustrating(): Illustrating {
  const { illustrator } = useSession();
  return useSyncExternalStore(illustrator.subscribe, illustrator.snapshot);
}

// 음성's one reading, under way or failed.
export function useSpeechReading(): Reading | null {
  const { speaker } = useSession();
  return useSyncExternalStore(speaker.subscribe, speaker.snapshot);
}

export function useStatusWriting(): StatusWriting {
  const { statusWriter } = useSession();
  return useSyncExternalStore(statusWriter.subscribe, statusWriter.snapshot);
}

export function useCommenting(): Commenting {
  const { commentator } = useSession();
  return useSyncExternalStore(commentator.subscribe, commentator.snapshot);
}

export function usePolishing(): Polishing {
  const { polisher } = useSession();
  return useSyncExternalStore(polisher.subscribe, polisher.snapshot);
}

// The profiles themselves: useStored('likeness', likenessId(owner)).
export function useLikenessRuns(): LikenessRuns {
  const likenesses = useLikenesses();
  return useSyncExternalStore(likenesses.subscribe, likenesses.snapshot);
}

export function useScripts(): ScriptsState {
  const { scriptInteractions } = useSession();
  return useSyncExternalStore(scriptInteractions.subscribe, scriptInteractions.snapshot);
}

export function useRemembering(): Remembering {
  const { memory } = useSession();
  return useSyncExternalStore(memory.subscribe, memory.snapshot);
}

export function useTool(module: string | null) {
  const owner = useStored('module', module);
  const tool = useStored('tool', module === null ? null : toolId(module));
  return owner && live(owner) ? tool : null;
}
export const useTools = () => useKind('tool');

export function useToolFrames(): ToolFrames {
  const { tools } = useSession();
  return useSyncExternalStore(tools.subscribe, tools.frames);
}

export function useToolRooms(): ToolRooms {
  const { tools } = useSession();
  return useSyncExternalStore(tools.subscribe, tools.rooms);
}

export function useToolHosts(module: string): ReadonlyMap<string, number> | undefined {
  const { tools } = useSession();
  return useSyncExternalStore(tools.subscribe, tools.hosts).get(module);
}

export function useToolIssues(module: string) {
  const { tools } = useSession();
  return useSyncExternalStore(tools.subscribe, tools.issues).get(module);
}

export function useChatTools(chat: string | null): ToolMenu[] {
  const { read, tools } = useSession();
  return useRead(chat === null ? null : read.tools(chat, tools), snapshotNone);
}
