import { Tokens } from './models/token-calibration';
import type { Tools } from './tools/facade';
import { LocalServices } from './tools/local';
import { createTools } from './tools/host';
import type { LuaRunner } from './scripts/binding';
import type { VaultKey } from '../vault/keys';
import { withInside } from '../model/folders';
import { holdAccount, holdPulse, markSeen, type ApiResult } from './api';
import { serverBackend, type Backend } from './store/backend';
import { AssetUrls, UnfoundAssets } from './files/assets';
import { SentPictures } from './files/attachments';
import { Catalogs } from './models/catalog';
import { ChatFinder } from './chat/chat-search';
import { STARTER_CHARACTER_ID } from '../model/library';
import { begun, SETTINGS_ID } from '../model/settings';
import { addStarter, seedOrder, type Starter } from './library/characters';
import { purgeExpired } from './library/removal';
import { Costs } from './models/cost';
import { Credentials } from './models/credential';
import { Files } from './files/files';
import { Illustrator } from './tasks/illustrate';
import { pagePlayer, Speaker } from './tasks/speech';
import { Likenesses } from './tasks/likeness';
import { Commentator } from './tasks/mascot';
import { cutStatus, StatusWriter } from './tasks/status';
import { Polisher } from './tasks/agents';
import type { Briefs } from './tasks/preread';
import type { Additions } from './chat/additional';
import { deviceCache, logCache, type BrowserLogCache } from './device/device-cache';
import { Drafts } from './device/drafts';
import type { DeviceCache } from './store/object-cache';
import { Rememberer } from './tasks/memory';
import { RequestLog } from './models/request-log';
import { DeviceLog } from './device/device-log';
import { addFirstPersona, recordChatPersonas } from './library/personas';
import { addFirstProfile } from './models/profiles';
import { addDefaults } from './library/prompts';
import { holdDiagnosis, sharesDiagnosis } from './diagnostics/auto-diagnosis';
import { sharesPulse } from './service/pulse';
import { keepSynced, ObjectStore, type PullProgress } from './store/store';
import { accountSettings, changeSettings } from './account-settings';
import { Talk } from './chat/talk';
import { Translator } from './tasks/translate';
import { Cues } from './chat/cues';
import { Usage } from './models/usage';
import { devicePresence, recordPresence } from './presence';
import { LuaStuck, LuaWorker } from './scripts/lua/client';
import { ReadModels } from './store/read-model';
import { ScriptDisplay } from './scripts/display';
import { ScriptInteractions } from './scripts/interactions';
import { ScriptSchedule } from './scripts/schedule';
import { ScriptJournal } from './scripts/journal';
import { ScriptEffects } from './scripts/effects';
import { ScriptReach } from './scripts/reach';
import { ScriptPages } from './scripts/pages';
import { ScriptExecution } from './scripts/execution';
import { ScriptTurns } from './scripts/turns';
import { ScriptPreview } from './scripts/preview';
import { ScriptCommands } from './scripts/commands';
import { Streams } from './models/streams';
import { backfillSummaries } from './store/summary';
import { receiveReply, resumeSend } from './chat/turn';
import { moveTaskModels, saveUpgraded } from './store/upgrade';
import { rereadOriginals } from './import/reread';
import { accountTransport, callRoute, countGuest, directTransport, holdTransport, type Transport } from './models/relay';
import { guestAccount, dropGuestStore, guestBackend, throwawayGuest } from './account/guest-store';

export type Session = {
  addedStarter: string | null;
  transport: Transport;
  username: string;
  store: ObjectStore;
  files: Files;
  pictures: SentPictures;
  assets: AssetUrls;
  unfound: UnfoundAssets;
  talk: Talk;
  log: RequestLog;
  costs: Costs;
  usage: Usage;
  tokens: Tokens;
  translator: Translator;
  cues: Cues;
  memory: Rememberer;
  illustrator: Illustrator;
  speaker: Speaker;
  likenesses: Likenesses;
  commentator: Commentator;
  statusWriter: StatusWriter;
  polisher: Polisher;
  briefs: Briefs;
  additions: Additions;
  drafts: Drafts;
  streams: Streams;
  scriptInteractions: ScriptInteractions;
  scriptJournal: ScriptJournal;
  scriptPages: ScriptPages;
  scriptTurns: ScriptTurns;
  scriptPreview: ScriptPreview;
  scriptCommands: ScriptCommands;
  tools: Tools;
  localServices: LocalServices;
  credentials: Credentials;
  catalogs: Catalogs;
  read: ReadModels;
  display: ScriptDisplay;
  finder: ChatFinder;
  // Every way out of an open vault (잠그기, 로그아웃) and every restore the store hears end it (app/shell/Workspace).
  close: () => void;
  startBackground: () => void;
};

// Its worker starts, and the VM loads, when a chat's bot first runs Lua, never with the page.
const luaWorker = (): Promise<LuaRunner> => Promise.resolve(new LuaWorker());

// Aborted opens start nothing; cached opens never wait on network. Caller keeps drafts for the unlocked vault.
// Guests use their browser master directly, without a redundant device cache.
export async function openSession(accountId: string, vaultKey: VaultKey, username: string, signal: AbortSignal, progress?: (progress: PullProgress) => void, kept: { backend: Backend; cache?: DeviceCache; log?: BrowserLogCache; transport?: Transport } = { backend: serverBackend(), cache: deviceCache(accountId), log: logCache(accountId) }, bindings: { lua?: () => Promise<LuaRunner>; tools?: typeof createTools; drafts?: Drafts; starter?: Starter; localProviders?: readonly string[] } = {}): Promise<ApiResult<Session>> {
  const opening = async () => {
    const store = await ObjectStore.open(accountId, vaultKey, kept.backend, kept.cache, signal);
    const pulled = signal.aborted ? { ok: false as const, error: 'stopped' as const } : store.cached ? null : await store.pull({ signal, progress });
    if (!pulled) return { ok: true as const, data: store };
    store.close();
    return pulled;
  };
  let opened = await opening();
  // A store that heard a restore as it opened has ended (ObjectStore.rewind); the next one bootstraps the restored account.
  if (!opened.ok && opened.error === 'timeline-changed') opened = await opening();
  if (!opened.ok) return opened;
  const store = opened.data;
  const files = new Files(kept.backend, store);
  const pictures = new SentPictures(files);
  const assets = new AssetUrls(store, files);
  // A new account sees its defaults on the first screen; a cached account fills missing defaults after catch-up.
  // The task models move once the row upgrades are written, so the two never write one object at once.
  const defaults = () => Promise.all([addDefaults(store), addFirstPersona(store, username).then(() => recordChatPersonas(store)), addFirstProfile(store), saveUpgraded(store).then(() => moveTaskModels(store))]);
  // Read before the defaults write the settings: only an account holding nothing yet starts with the character and as
  // one begun now (model/settings begun), and a failed write is not tried again, since the next open cannot tell this
  // account from an older one.
  const fresh = !store.cached && !store.get('settings', SETTINGS_ID);
  let addedStarter: string | null = null;
  if (!store.cached) {
    const starter = fresh && !store.get('character', STARTER_CHARACTER_ID) && bindings.starter;
    const [, added] = await Promise.all([defaults(), starter && addStarter(store, files, starter)]);
    if (added && added.ok) addedStarter = added.data;
  }
  // After the defaults, so the two never write the settings at once.
  if (fresh) await changeSettings(store, begun);
  if (signal.aborted) {
    store.close();
    return { ok: false, error: 'stopped' };
  }
  const transport = kept.transport ?? accountTransport(() => callRoute(accountSettings(store)));
  // The opening pull is sent before the switch is read, so the page-load mark rides the next request.
  holdTransport(transport);
  const holdSharing = () => {
    const settings = accountSettings(store);
    holdPulse(transport.account && sharesPulse(settings));
    holdDiagnosis(transport.account && sharesDiagnosis(settings));
  };
  holdSharing();
  markSeen();
  const stopSharing = store.subscribe((changes) => {
    if (changes.some(({ kind }) => kind === 'settings')) holdSharing();
  });

  const credentials = new Credentials();
  const catalogs = new Catalogs(credentials);
  const costs = new Costs(store);
  const usage = new Usage(store);
  const tokens = new Tokens(usage);
  const drafts = bindings.drafts ?? new Drafts();
  const reading = new Set<string>();
  const log = new RequestLog(store, kept.log ? new DeviceLog(accountId, vaultKey, kept.log) : null);
  const cues = new Cues();
  let runner: Promise<LuaRunner> | null = null;
  // Asked for once the session has closed, it makes none: nothing would be left to end it.
  const machine = () => (closing.signal.aborted ? Promise.reject<LuaRunner>(new LuaStuck('closed')) : (runner ??= (bindings.lua ?? luaWorker)()));
  const scriptClosing = new AbortController();
  const scriptInteractions = new ScriptInteractions(store, scriptClosing.signal);
  const scriptSchedule = new ScriptSchedule(store, scriptInteractions, scriptClosing.signal);
  const scriptJournal = new ScriptJournal(store, scriptInteractions, scriptClosing.signal);
  const unfound = new UnfoundAssets();
  const read = new ReadModels(store);
  const finder = new ChatFinder(store);
  const speaker = new Speaker({ store, read, credentials, files, log, tokens, costs, player: pagePlayer() });
  const localServices = new LocalServices(accountId, store, scriptClosing.signal, bindings.localProviders);
  const scriptReach = new ScriptReach({ localServices, tokens, store, read, credentials, log, costs, catalogs, speaker }, scriptInteractions, scriptClosing.signal);
  const likenesses = new Likenesses({ tokens, store, credentials, log, files, catalogs });
  const illustrator = new Illustrator({ tokens, store, credentials, log, files, likenesses }, (...handed) => scriptCommands.illustrate(...handed), (...told) => scriptCommands.illustrating(...told));
  const commentator = new Commentator({ tokens, store, credentials, log });
  const statusWriter = new StatusWriter({ tokens, store, credentials, log, costs });
  const polisher = new Polisher({ tokens, store, credentials, log });
  const briefs: Briefs = new Map();
  const additions: Additions = new Map();
  const scriptEffects = new ScriptEffects({ store, read }, scriptInteractions);
  const scriptPages = new ScriptPages({ store, read }, scriptInteractions, scriptSchedule, scriptReach, scriptEffects, scriptClosing.signal);
  const tools = (bindings.tools ?? createTools)({ store, files, log }, { pages: scriptPages, journal: scriptJournal, turn: (chat) => talk.snapshot(chat), drawings: illustrator });
  const scriptExecution: ScriptExecution = new ScriptExecution({ store, read }, { lua: machine, tools }, scriptSchedule, scriptReach, scriptEffects, scriptJournal, scriptClosing.signal);
  const display = new ScriptDisplay(store, machine, (chat, result) => scriptJournal.report(chat, result), unfound, scriptExecution, scriptEffects);
  const scriptTurns = new ScriptTurns({ store, read }, scriptInteractions, scriptSchedule, scriptExecution, scriptClosing.signal);
  const translator = new Translator(store, credentials, log, costs, tokens, reading, cues, scriptTurns);
  const scriptPreview = new ScriptPreview({ store }, machine, scriptReach, scriptTurns, tools);
  const scriptCommands = new ScriptCommands({ store, read }, tools, scriptSchedule, scriptExecution, scriptInteractions, scriptClosing.signal);
  const stopScripts = store.subscribe(() => {
    scriptJournal.prune();
    scriptTurns.prune();
  });
  const memory = new Rememberer({ store, read, tools, credentials, log, costs, scriptTurns, tokens, additions }, reading);
  const talk = new Talk(
    store,
    credentials,
    log,
    costs,
    tokens,
    (chat, reply, by, signal, running) => scriptTurns.ending(chat, cutStatus(store, chat, reply), by, signal, running),
    // Keep the chat leased past Talk: onOutput can edit the reply, and continuations/translations must read that result.
    (chat, reply) => {
      const lease = store.retainChat(chat);
      // Here, before Talk ends the turn: the reply goes from live to awaited with no render between.
      const settle = translator.expect(chat, reply);
      void scriptTurns.ended(chat, reply).finally(() => {
        void receiveReply(session, chat, reply).finally(() => {
          settle();
          lease.release();
        });
        memory.check(chat);
      });
    },
    reading,
    cues,
  );
  const stopFollowing = talk.subscribe(() => {
    illustrator.follow(talk);
    scriptCommands.follow(talk);
  });
  const closing = new AbortController();
  const streams: Streams = new Streams(store, reading, (stream) => {
    const purpose = stream.value.for;
    if (purpose.kind === 'reply') void talk.resume(stream);
    else if (purpose.kind === 'translation') translator.resume(stream, purpose.version);
    else if (purpose.kind === 'memory') memory.resume(stream);
    else void resumeSend({ store, credentials, log, streams }, stream, closing.signal);
  });
  let started = false;
  let stopPresence = () => {};
  const stopSync = keepSynced(store, () => { if (started && !closing.signal.aborted) streams.pickUp(); });
  const startBackground = () => {
    if (started || closing.signal.aborted) return;
    started = true;
    stopPresence = recordPresence(store, devicePresence(accountId));
    void (async () => {
      if (store.cached) {
        const failure = await store.pull();
        if (failure || closing.signal.aborted) return;
        await defaults();
      }
      if (closing.signal.aborted) return;
      streams.pickUp();
      const library = read.library.snapshot();
      void seedOrder(store, [...library.folders.flatMap(withInside), ...library.characters].map(({ id }) => id));
      void backfillSummaries(store, closing.signal);
      void rereadOriginals(store, files, closing.signal);
      // A purge before the ledger's fills took a chat's calls and their purposes would lose them: the trash empties only
      // once both have.
      void usage.fill(closing.signal).then(() => usage.fillPurposes(closing.signal)).then(() => {
        const { ledger, purposes } = accountSettings(store);
        if (ledger === 'filled' && purposes === 'filled') void purgeExpired(store, files, Date.now(), closing.signal);
      });
    })();
  };

  const close = () => {
    closing.abort();
    transport.close();
    stopSharing();
    holdPulse(false);
    holdDiagnosis(false);
    stopSync();
    stopPresence();
    read.close();
    finder.close();
    display.close();
    streams.close();
    stopFollowing();
    talk.close();
    log.close();
    scriptClosing.abort();
    stopScripts();
    scriptTurns.close();
    scriptJournal.close();
    scriptInteractions.close();
    tools.close();
    // One still being made is ended as it is made.
    void runner?.then((made) => made.close());
    translator.close();
    memory.close();
    illustrator.close();
    speaker.close();
    likenesses.close();
    commentator.close();
    statusWriter.close();
    polisher.close();
    costs.close();
    usage.close();
    tokens.clear();
    catalogs.close();
    credentials.close();
    assets.close();
    store.close();
  };
  const session: Session = { addedStarter, transport, tools, localServices, username, store, files, pictures, assets, unfound, talk, log, costs, usage, tokens, translator, cues, memory, illustrator, speaker, likenesses, commentator, statusWriter, polisher, briefs, additions, drafts, streams, scriptInteractions, scriptJournal, scriptTurns, scriptPreview, scriptCommands, scriptPages, credentials, catalogs, read, display, finder, close, startBackground };
  return { ok: true, data: session };
}

// The whole app's engine for one page, for someone whose own data must not change: nothing it holds can be read after the page, and it counts toward nothing.
export async function openThrowawaySession(signal: AbortSignal, bindings: Parameters<typeof openSession>[6] = {}): Promise<ApiResult<Session>> {
  const { accountId, vaultKey } = await throwawayGuest();
  const forget = () => void dropGuestStore(accountId);
  const opened = await openSession(accountId, vaultKey, '손님', signal, undefined, { backend: guestBackend(accountId), transport: directTransport(null, 'needs-account') }, bindings);
  if (!opened.ok) {
    forget();
    return opened;
  }
  const { close } = opened.data;
  return { ok: true, data: { ...opened.data, close: () => { close(); forget(); } } };
}

export async function openGuestSession(signal: AbortSignal, progress?: (progress: PullProgress) => void, bindings: Parameters<typeof openSession>[6] = {}): Promise<ApiResult<Session>> {
  const { accountId, vaultKey } = await guestAccount();
  if (signal.aborted) return { ok: false, error: 'stopped' };
  holdAccount(null);
  const opened = await openSession(accountId, vaultKey, '손님', signal, progress, { backend: guestBackend(accountId), log: logCache(accountId), transport: directTransport(accountId, 'needs-account') }, bindings);
  if (opened.ok) countGuest(accountId, 'opened');
  return opened;
}
