import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Stored } from '../../model/kinds';
import { OPENING_MESSAGES } from '../../model/chat';
import { entryOf } from '../../connectors/types';
import { binsChat, isBinned, isUntouchedStarter, live } from '../../model/library';
import { transportProblem } from '../../runtime/models/relay';
import { useUnreadReplies } from '../common/unreadReplies';
import type { SideAt } from '../chat/ChatScreen';
import { useFreshChat } from '../common/NewChat';
import { ACTS } from '../common/acts';
import { describeFailure } from '../common/failure';
import { GuestLine } from '../common/GuestNotice';
import { Missing, type Absent } from '../common/Missing';
import { ScreenLoad, overlayChunk, screenChunk } from '../common/ScreenLoad';
import { findStarred } from '../common/RolePicker';
import { NO_CHARACTER, CHAT_LOADING } from '../common/words';
import { useWorn } from '../display';
import { HomeScreen } from '../library/HomeScreen';
import { ShelfFace, shelfName } from '../library/shelf';
import { useAccount, useCharacter, useChatModel, useChatPreview, useChatSummary, useConnections, useSession, useSettings, useStored, useTool } from '../session';
import { useSettingsScope } from '../settings/SettingsScope';
import { Button, Callout, Empty, Intro, ListDetail, NavBar, prepareReading, Progress, Screen, Section, Stack, Text, useWide } from '../ui';
import { backBar, closeLayer, navigate, useRoute } from './router';
import { backTo, HOME, href, listOf, up, type Back, type Below, type Route } from './routes';
import { SettingsList, settingsEntry } from './settings/SettingsNav';

const ToolPageScreen = screenChunk(() => import('../modules/ToolPageScreen'), (module) => module.ToolPageScreen);
const AdminScreen = screenChunk(() => import('../admin/AdminScreen'), (module) => module.AdminScreen);
const AdminListScreen = screenChunk(() => import('../admin/AdminListScreen'), (module) => module.AdminListScreen);
const ChatScreen = screenChunk(() => import('../chat/ChatScreen'), (module) => module.ChatScreen);
const ConnectionAddScreen = screenChunk(() => import('../connections/ConnectionAddScreen'), (module) => module.ConnectionAddScreen);
const ConnectionDirectScreen = screenChunk(() => import('../connections/ConnectionDirectScreen'), (module) => module.ConnectionDirectScreen);
const ConnectionKeyScreen = screenChunk(() => import('../connections/ConnectionKeyScreen'), (module) => module.ConnectionKeyScreen);
const ConnectionModelsScreen = screenChunk(() => import('../connections/ConnectionModelsScreen'), (module) => module.ConnectionModelsScreen);
const ConnectionRefusedScreen = screenChunk(() => import('../connections/ConnectionRefusal'), (module) => module.ConnectionRefusedScreen);
const ConnectionSignInScreen = screenChunk(() => import('../connections/ConnectionSignInScreen'), (module) => module.ConnectionSignInScreen);
const ConnectionsScreen = screenChunk(() => import('../connections/ConnectionsScreen'), (module) => module.ConnectionsScreen);
const CharacterEditScreen = screenChunk(() => import('../library/CharacterEditScreen'), (module) => module.CharacterEditScreen);
const ShareArrival = screenChunk(() => import('../library/ShareArrival'), (module) => module.ShareArrival);
const GalleryScreen = screenChunk(() => import('../library/gallery/GalleryScreen'), (module) => module.GalleryScreen);
const ModelScreen = screenChunk(() => import('../models/ModelScreen'), (module) => module.ModelScreen);
const ProfileScreen = screenChunk(() => import('../models/ProfileScreen'), (module) => module.ProfileScreen);
const ModelsScreen = screenChunk(() => import('../models/ModelsScreen'), (module) => module.ModelsScreen);
const MarketScreen = screenChunk(() => import('../modules/MarketScreen'), (module) => module.MarketScreen);
const MarketPluginScreen = screenChunk(() => import('../modules/MarketPluginScreen'), (module) => module.MarketPluginScreen);
const ModuleScreen = screenChunk(() => import('../modules/ModuleScreen'), (module) => module.ModuleScreen);
const ModulesScreen = screenChunk(() => import('../modules/ModulesScreen'), (module) => module.ModulesScreen);
const PluginScreen = screenChunk(() => import('../modules/PluginScreen'), (module) => module.PluginScreen);
const PluginTestScreen = screenChunk(() => import('../modules/PluginTestScreen'), (module) => module.PluginTestScreen);
const PluginPublishScreen = screenChunk(() => import('../modules/PluginPublishScreen'), (module) => module.PluginPublishScreen);
const NewPluginScreen = screenChunk(() => import('../modules/NewPluginScreen'), (module) => module.NewPluginScreen);
const StudioScreen = screenChunk(() => import('../modules/StudioScreen'), (module) => module.StudioScreen);
const PluginsScreen = screenChunk(() => import('../modules/PluginsScreen'), (module) => module.PluginsScreen);
const PersonaEditor = screenChunk(() => import('../personas/PersonaEditor'), (module) => module.PersonaEditor);
const PersonaList = screenChunk(() => import('../personas/PersonaList'), (module) => module.PersonaList);
const PromptScreen = screenChunk(() => import('../prompts/PromptScreen'), (module) => module.PromptScreen);
const PromptsScreen = screenChunk(() => import('../prompts/PromptsScreen'), (module) => module.PromptsScreen);
const AccountScreen = screenChunk(() => import('../settings/AccountScreen'), (module) => module.AccountScreen);
const FeatureScreen = screenChunk(() => import('../settings/FeatureScreen'), (module) => module.FeatureScreen);
const SetupScreen = screenChunk(() => import('../settings/SetupScreen'), (module) => module.SetupScreen);
const SettingsHome = screenChunk(() => import('../settings/SettingsHome'), (module) => module.SettingsHome);
const ChatSettingsScreen = screenChunk(() => import('../settings/ChatSettingsScreen'), (module) => module.ChatSettingsScreen);
const ThemeScreen = screenChunk(() => import('../settings/ThemeScreen'), (module) => module.ThemeScreen);
const DisplayScreen = screenChunk(() => import('../settings/DisplayScreen'), (module) => module.DisplayScreen);
const ControlsScreen = screenChunk(() => import('../settings/ControlsScreen'), (module) => module.ControlsScreen);
const SoundsScreen = screenChunk(() => import('../settings/SoundsScreen'), (module) => module.SoundsScreen);
const CacheScreen = screenChunk(() => import('../settings/CacheScreen'), (module) => module.CacheScreen);
const UsageScreen = screenChunk(() => import('../settings/UsageScreen'), (module) => module.UsageScreen);
const NoticesScreen = screenChunk(() => import('../settings/NoticesSection'), (module) => module.NoticesScreen);
const BoardScreen = screenChunk(() => import('../board/BoardScreen'), (module) => module.BoardScreen);
const PostScreen = screenChunk(() => import('../board/PostScreen'), (module) => module.PostScreen);
const WriteScreen = screenChunk(() => import('../board/WriteScreen'), (module) => module.WriteScreen);
const EditScreen = screenChunk(() => import('../board/WriteScreen'), (module) => module.EditScreen);
const ActivityScreen = screenChunk(() => import('../board/ActivityScreen'), (module) => module.ActivityScreen);
const MineScreen = screenChunk(() => import('../board/MineScreen'), (module) => module.MineScreen);
const LabsScreen = screenChunk(() => import('../settings/LabsScreen'), (module) => module.LabsScreen);
const TranslatorScreen = screenChunk(() => import('../tools/TranslatorScreen'), (module) => module.TranslatorScreen);
const SpeakerScreen = screenChunk(() => import('../tools/SpeakerScreen'), (module) => module.SpeakerScreen);
const CalculatorScreen = screenChunk(() => import('../tools/CalculatorScreen'), (module) => module.CalculatorScreen);
const SearchScreen = screenChunk(() => import('../search/SearchScreen'), (module) => module.SearchScreen);
const ChatSide = overlayChunk(() => import('./ChatSide'), (module) => module.ChatSide);

// Start with the requested route, even while Layout is still showing the previous page during a chat's load.
export function usePreparePage(kind: Route['kind']) {
  useEffect(() => {
    if (kind === 'chat' || kind === 'new-chat') void ChatScreen.start();
  }, [kind]);
}

// A chat opened by its address can fetch the screen while its store opens, after the account is unlocked.
export function PreparePage() {
  usePreparePage(useRoute().kind);
  return null;
}

const side = (at: SideAt) => <ScreenLoad at={`${at.open.kind}/${at.open.id ?? ''}`}><ChatSide {...at} /></ScreenLoad>;
type At<K extends Route['kind']> = Extract<Route, { kind: K }>;
const missing = (what: Absent, wide: boolean) => <Missing what={what} back={backTo(HOME, wide)} />;
type ItemKind = 'character' | 'prompt' | 'persona' | 'module' | 'profile';
const absentItem = <K extends ItemKind>(kind: K, stored: Stored<K> | null): K | `deleted-${K}` =>
  stored && isBinned(stored.value) ? `deleted-${kind}` : kind;

// The chat, character or connection a route names is looked up here, so each screen is given what it
// shows, and Missing stands in when that is not there.
export function Page({ route, onPaired }: { route: Route; onPaired: (paired: boolean) => void }) {
  const { guest } = useAccount();
  const wide = useWide();
  const back = (at: Below) => backTo(up(at), wide);
  // On wide screens the sidebar beside the library's pages, or 설정's, is their way back.
  const sideBack = (at: Below) => (wide ? null : back(at));

  function screen(at: Route): ReactNode {
    switch (at.kind) {
      case 'home':
        return <HomePage />;
      case 'gallery':
        return <GalleryScreen place={at.place} back={sideBack(at)} />;
      case 'shelf':
      case 'edit':
        return <CharacterPage at={at} wide={wide} back={sideBack(at)} />;
      case 'new-chat':
      case 'chat':
        return <ChatPage at={at} wide={wide} onPaired={onPaired} />;
      case 'search':
        return <SearchScreen query={at.query} back={sideBack(at)} face={(shelf) => <ShelfFace shelf={shelf} />} name={shelfName} />;
      case 'settings':
        return wide ? <Replace to={settingsEntry(at.here)} /> : <SettingsList onClose={closeLayer} />;
      case 'connections':
        return <ConnectionsScreen back={sideBack(at)} />;
      case 'add-connection':
        return <ConnectionAddScreen back={back(at)} />;
      case 'connect-direct':
        return <ConnectionDirectScreen key={at.address} address={at.address} back={back(at)} />;
      case 'connect': {
        const { type } = at;
        const refusal = transportProblem(type);
        if (refusal) return <ConnectionRefusedScreen key={type.id} type={type} refusal={refusal} back={back(at)} />;
        if (type.signIn) return <ConnectionSignInScreen key={type.id} type={type} signIn={type.signIn} back={back(at)} />;
        return <ConnectionKeyScreen key={type.id} type={type} back={back(at)} />;
      }
      case 'connection':
        return <ConnectionPage at={at} back={back(at)} />;
      case 'prompts':
        return <PromptsScreen place={at.place} sort={at.sort} back={sideBack(at)} />;
      case 'prompt':
        return <ItemPage at={at} back={back(at)}>{(stored) => <PromptScreen key={stored.id} stored={stored} at={at} back={back(at)} />}</ItemPage>;
      case 'personas':
        return <PersonaList place={at.place} back={sideBack(at)} />;
      case 'persona':
        return <ItemPage at={at} back={back(at)}>{(stored) => <PersonaEditor key={stored.id} stored={stored} back={back(at)} />}</ItemPage>;
      case 'modules':
        return <ModulesScreen place={at.place} back={sideBack(at)} />;
      case 'module':
        return <ItemPage at={at} back={back(at)}>{(stored) => <ModulePage key={stored.id} stored={stored} at={at} back={back(at)} />}</ItemPage>;
      case 'plugins':
        return <PluginsScreen back={sideBack(at)} />;
      case 'plugin':
        return <PluginItem id={at.id} back={back(at)}>{(stored) => <PluginScreen key={stored.id} stored={stored} back={back(at)} />}</PluginItem>;
      case 'plugin-page':
        return <PluginItem id={at.id} back={backTo({ kind: 'plugins' }, wide)}>{(stored) => <ToolPageScreen key={stored.id} stored={stored} back={back(at)} />}</PluginItem>;
      case 'plugin-test':
        return <PluginItem id={at.id} back={backTo({ kind: 'plugins' }, wide)}>{(stored) => <PluginTestScreen key={stored.id} stored={stored} back={back(at)} />}</PluginItem>;
      case 'plugin-publish':
        return <PluginItem id={at.id} back={back(at)}>{(stored) => <PluginPublishScreen key={stored.id} stored={stored} back={back(at)} />}</PluginItem>;
      case 'market':
        return <MarketScreen back={back(at)} />;
      case 'market-plugin':
        return <MarketPluginScreen key={at.share} share={at.share} back={back(at)} />;
      case 'plugin-new':
        return <NewPluginScreen place={at.place} back={back(at)} />;
      case 'plugin-draft':
        return <DraftPage id={at.id} back={back(at)} />;
      case 'models':
        return <ModelsScreen back={sideBack(at)} />;
      case 'profile':
        return <ItemPage at={at} back={back(at)}>{(stored) => <ProfileScreen key={stored.id} stored={stored} back={back(at)} />}</ItemPage>;
      case 'model':
        return <ModelPage at={at} back={back(at)} />;
      case 'account':
        return <AccountScreen section={at.section} back={sideBack(at)} />;
      case 'usage':
        return <UsageScreen back={back(at)} />;
      case 'cache-report':
        return <CacheScreen back={back(at)} />;
      case 'notices':
        if (guest) return <Replace to={{ kind: 'account', section: null }} />;
        return <NoticesScreen back={back(at)} />;
      case 'setup':
        return <SetupScreen back={sideBack(at)} />;
      case 'features':
        return <SettingsHome />;
      case 'chat-settings':
        return <ChatSettingsScreen back={back(at)} />;
      case 'feature':
        return <FeatureScreen key={at.feature} feature={at.feature} back={back(at)} />;
      case 'theme':
        return <ThemeScreen back={sideBack(at)} />;
      case 'display':
        return <DisplayScreen back={sideBack(at)} />;
      case 'controls':
        return <ControlsScreen back={sideBack(at)} />;
      case 'sounds':
        return <SoundsScreen back={sideBack(at)} />;
      case 'translator':
        return <TranslatorScreen back={sideBack(at)} />;
      case 'speaker':
        return <SpeakerScreen back={sideBack(at)} />;
      case 'calculator':
        return <CalculatorScreen back={sideBack(at)} />;
      case 'board':
        return <BoardScreen key={String(at.operator)} operator={at.operator} category={at.category ?? null} query={at.q ?? ''} back={sideBack(at)} />;
      case 'post':
        return <PostScreen key={at.id} id={at.id} back={back(at)} />;
      case 'board-write':
        return <WriteScreen key={`${at.operator}:${at.category}`} editing={null} operator={at.operator} category={at.category} back={back(at)} />;
      case 'board-edit':
        return <EditScreen key={at.id} id={at.id} back={back(at)} />;
      case 'board-activity':
        if (guest) return <Replace to={{ kind: 'board', operator: false }} />;
        return <ActivityScreen back={back(at)} />;
      case 'board-mine':
        return <MineScreen back={back(at)} />;
      case 'labs':
        return <LabsScreen back={sideBack(at)} />;
      // Its path can be typed by anyone; the server refuses every call but the operator's.
      case 'admin':
        return <AdminPage closeSettings={closeLayer}><AdminScreen back={sideBack(at)} /></AdminPage>;
      case 'admin-list':
        return <AdminPage closeSettings={closeLayer}><AdminListScreen list={at.list} back={back(at)} /></AdminPage>;
      case 'share':
        return <ShareArrival id={at.id} />;
    }
  }

  const at = href(route);
  const list = listOf(route);
  if ('here' in route && route.here) return <ForChat><ScreenLoad at={at}>{screen(route)}</ScreenLoad></ForChat>;
  if (!list) return <ScreenLoad at={at}>{screen(route)}</ScreenLoad>;
  const detail = route.kind === list.kind ? null : screen(route);
  const pane = detail ?? LANDS[list.kind];
  // One boundary for the pair, so a first visit shows one loader, and one inside for the detail alone.
  // Wide, 설정 is a window, and its list and the item picked from it stand side by side.
  if (wide) return <ScreenLoad at={at}><ListDetail list={screen(list)} detail={<ScreenLoad at={at}>{pane}</ScreenLoad>} /></ScreenLoad>;
  return <ScreenLoad at={at}>{detail ?? screen(list)}</ScreenLoad>;
}

// A stale link, or a chat removed on another device, must never turn a chat edit into a shared one.
function ForChat({ children }: { children: ReactNode }) {
  const { present } = useSettingsScope();
  return present ? children : <Missing what="chat" back={{ to: settingsEntry(), label: '공용 설정으로 가기' }} />;
}

// What stands beside a list while nothing is picked from it.
const LANDS: Record<NonNullable<ReturnType<typeof listOf>>['kind'], ReactNode> = {
  connections: <Landing />,
  'add-connection': <Empty variant="pane">연결할 제공자를 선택해 주세요.</Empty>,
};

// API 연결 opens on its connection: the 대화 모델's, else the first, replaced before paint so 뒤로 does not land here again.
// With none, the list's own empty state speaks, and nothing stands under it.
function Landing() {
  const { models: { main } } = useSettings();
  const connections = useConnections();
  useLayoutEffect(() => {
    const id = (main && findStarred(main, connections) ? main.connection : undefined) ?? connections[0]?.id;
    if (id) navigate({ kind: 'connection', id }, { replace: true });
  }, [main, connections]);
  return null;
}

// 설정's own list is the phone's; a wide screen reached at /settings, by its address or by widening, opens the first
// page instead, replaced so 뒤로 does not land here again.
function Replace({ to }: { to: Route }) {
  useLayoutEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}

function HomePage() {
  const { read } = useSession();
  const populated = useSyncExternalStore(read.library.subscribe, () => !read.library.snapshot().characters.every(isUntouchedStarter));
  return populated ? <GalleryScreen place={null} back={null} lead={<GuestLine />} /> : <HomeScreen />;
}

function CharacterPage({ at, wide, back }: { at: At<'shelf' | 'edit'>; wide: boolean; back: Back | null }) {
  const shelf = useCharacter(at.character);
  const stored = useStored('character', at.character);
  if (at.character === null) return (
    <Screen align="center">
      <Intro title={NO_CHARACTER} />
      <Button icon={ACTS.newChat.icon} onClick={() => navigate({ kind: 'new-chat', character: null })}>{ACTS.newChat.label}</Button>
    </Screen>
  );
  if (!shelf) return missing(absentItem('character', stored), wide);
  return <CharacterEditScreen key={shelf.id} shelf={shelf} at={at.kind === 'edit' ? at : {}} back={back} />;
}

function ChatProgress({ id, look, name }: { id: string | null; look: string | undefined; name: string }) {
  const { reading } = useWorn(look);
  useEffect(() => prepareReading(reading.font), [reading.font]);
  const recent = useChatPreview(id);
  const line = (role: 'user' | 'assistant', text: string) => (
    <Stack gap="related">
      <Text variant="note">{role === 'user' ? '나' : name}</Text>
      <Text>{text}</Text>
    </Stack>
  );
  return (
    <>
      <Progress late={!recent} steps={[{ label: CHAT_LOADING }]} />
      {recent && (
        <Section title="최근 대화">
          {recent.opening ? (
            <Stack>
              {line(recent.opening.previousRole, recent.opening.previous)}
              {line(recent.opening.lastRole, recent.preview)}
            </Stack>
          ) : <Text>{recent.preview}</Text>}
        </Section>
      )}
    </>
  );
}

function ChatPage({ at, wide, onPaired }: { at: At<'new-chat' | 'chat'>; wide: boolean; onPaired: (paired: boolean) => void }) {
  const stored = useStored('chat', at.kind === 'chat' ? at.id : null);
  const summary = useChatSummary(at.kind === 'chat' ? at.id : null);
  const chatModel = useChatModel(at.kind === 'chat' ? at.id : null);
  const character = at.kind === 'new-chat' ? at.character : stored?.value.character;
  const shelf = useCharacter(character ?? null);
  const characterStored = useStored('character', character ?? null);
  const newChat = useFreshChat();
  const { chats: unread } = useUnreadReplies();
  const back = { ...backTo(up(at, summary?.chat.character), wide), dot: unread.size ? '새 응답' : undefined };
  if (at.kind === 'new-chat') {
    if (at.character !== null && !shelf) return missing(absentItem('character', characterStored), wide);
    return <ChatScreen key={newChat!.id} id={newChat!.id} item={null} shelf={shelf} find={null} back={wide ? null : back} side={side} onPaired={onPaired} />;
  }
  if (!summary) {
    return missing(stored && binsChat(stored.value, () => shelf !== null) ? 'deleted-chat' : 'chat', wide);
  }
  const item = chatModel.model;
  // Leave the progress bar in place when a confirmed preview arrives below it.
  const preview = !at.find && (summary.count ?? 0) >= OPENING_MESSAGES && chatModel.state !== 'failed';
  if (!item || chatModel.state !== 'loaded') return (
    <Screen align={preview ? 'start' : 'center'} top={<NavBar title={summary.title} {...backBar(back)} />}>
      {chatModel.state === 'failed' ? (
        <Callout tone="warn" action={{ label: ACTS.retry.label, onClick: chatModel.retry }}>
          {describeFailure(chatModel.error!)}
        </Callout>
      ) : (
        <ChatProgress id={preview ? at.id : null} look={shelf?.character.look} name={shelf ? shelfName(shelf) : '모델'} />
      )}
    </Screen>
  );
  if (character !== null && !shelf) return missing('orphaned-chat', wide);
  return <ChatScreen key={item.id} id={item.id} item={item} shelf={shelf} find={at.find ?? null} back={wide ? null : back} side={side} onPaired={onPaired} />;
}

function ItemPage<K extends 'prompt' | 'persona' | 'module' | 'profile'>({ at, back, children }: { at: { kind: K; id: string }; back: Back; children: (stored: Stored<K>) => ReactNode }) {
  const stored = useStored(at.kind, at.id);
  const shown = live(stored);
  if (!shown) return <Missing what={absentItem(at.kind, stored)} back={back} />;
  return children(shown);
}

// A plugin's own pages: its module, named a plugin where it is missing.
function PluginItem({ id, back, children }: { id: string; back: Back; children: (stored: Stored<'module'>) => ReactNode }) {
  const stored = useStored('module', id);
  const shown = live(stored);
  if (!shown) return <Missing what={stored && isBinned(stored.value) ? 'deleted-plugin' : 'plugin'} back={back} />;
  return children(shown);
}

// A plugin's page was a module's until 플러그인 had a page of its own, so an old link to one lands on its new place.
function ModulePage({ stored, at, back }: { stored: Stored<'module'>; at: At<'module'>; back: Back }) {
  const plugin = useTool(stored.id) !== null;
  useLayoutEffect(() => {
    if (plugin) navigate({ kind: 'plugin', id: stored.id }, { replace: true });
  }, [plugin, stored.id]);
  return plugin ? null : <ModuleScreen stored={stored} at={at} back={back} />;
}

function DraftPage({ id, back }: { id: string; back: Back }) {
  const stored = useStored('tooldraft', id);
  return stored ? <StudioScreen key={stored.id} stored={stored} back={back} /> : <Missing what="draft" back={back} />;
}

function ConnectionPage({ at, back }: { at: At<'connection'>; back: Back }) {
  const stored = useStored('connection', at.id);
  // A cached screen can mount with the settings window. Its dialog must join the focus and Escape stack last.
  const [ready, setReady] = useState(!at.credentials);
  useEffect(() => setReady(true), []);
  return stored ? <ConnectionModelsScreen key={stored.id} stored={stored} credentials={ready && at.credentials} back={back} /> : <Missing what="connection" back={back} />;
}

function ModelPage({ at, back }: { at: At<'model'>; back: Back }) {
  const connection = useStored('connection', at.connection);
  const model = connection && entryOf(connection.value, at.model);
  return connection && model ? <ModelScreen key={`${connection.id}/${at.model}`} connection={connection} model={model} back={back} /> : <Missing what="model" back={back} />;
}

function AdminPage({ closeSettings, children }: { closeSettings: () => void; children: ReactNode }) {
  const { admin } = useAccount();
  return admin ? children : <SettingsList onClose={closeSettings} />;
}
