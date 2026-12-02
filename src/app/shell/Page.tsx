import { lazy, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Stored } from '../../model/kinds';
import { entryOf } from '../../connectors/types';
import { binsChat, isBinned, isUntouchedStarter, live } from '../../model/library';
import { transportProblem } from '../../runtime/models/relay';
import type { SideAt } from '../chat/ChatScreen';
import { ACTS } from '../common/acts';
import { describeFailure } from '../common/failure';
import { GuestLine } from '../common/GuestNotice';
import { Missing, type Absent } from '../common/Missing';
import { ScreenLoad } from '../common/ScreenLoad';
import { findStarred } from '../common/RolePicker';
import { NO_CHARACTER, CHAT_LOADING } from '../common/words';
import { ShareArrival } from '../library/ShareArrival';
import { ShelfFace, shelfName } from '../library/shelf';
import { useAccount, useCharacter, useChatModel, useChatSummary, useConnections, useSession, useSettings, useStored, useTool } from '../session';
import { Button, Callout, Empty, Intro, ListDetail, NavBar, Progress, Screen, useWide } from '../ui';
import { backBar, closeLayer, navigate } from './router';
import { backTo, HOME, href, listOf, up, type Back, type Below, type Route } from './routes';
import { FeaturesList, SettingsList, settingsEntry } from './settings/SettingsNav';

const ToolPageScreen = lazy(() => import('../modules/ToolPageScreen').then(({ ToolPageScreen }) => ({ default: ToolPageScreen })));
const AdminScreen = lazy(() => import('../admin/AdminScreen').then(({ AdminScreen }) => ({ default: AdminScreen })));
const AdminListScreen = lazy(() => import('../admin/AdminListScreen').then(({ AdminListScreen }) => ({ default: AdminListScreen })));
const ChatScreen = lazy(() => import('../chat/ChatScreen').then(({ ChatScreen }) => ({ default: ChatScreen })));
const ConnectionAddScreen = lazy(() => import('../connections/ConnectionAddScreen').then(({ ConnectionAddScreen }) => ({ default: ConnectionAddScreen })));
const ConnectionDirectScreen = lazy(() => import('../connections/ConnectionDirectScreen').then(({ ConnectionDirectScreen }) => ({ default: ConnectionDirectScreen })));
const ConnectionKeyScreen = lazy(() => import('../connections/ConnectionKeyScreen').then(({ ConnectionKeyScreen }) => ({ default: ConnectionKeyScreen })));
const ConnectionModelsScreen = lazy(() => import('../connections/ConnectionModelsScreen').then(({ ConnectionModelsScreen }) => ({ default: ConnectionModelsScreen })));
const ConnectionRefusedScreen = lazy(() => import('../connections/ConnectionRefusal').then(({ ConnectionRefusedScreen }) => ({ default: ConnectionRefusedScreen })));
const ConnectionSignInScreen = lazy(() => import('../connections/ConnectionSignInScreen').then(({ ConnectionSignInScreen }) => ({ default: ConnectionSignInScreen })));
const ConnectionsScreen = lazy(() => import('../connections/ConnectionsScreen').then(({ ConnectionsScreen }) => ({ default: ConnectionsScreen })));
const CharacterEditScreen = lazy(() => import('../library/CharacterEditScreen').then(({ CharacterEditScreen }) => ({ default: CharacterEditScreen })));
const GalleryScreen = lazy(() => import('../library/gallery/GalleryScreen').then(({ GalleryScreen }) => ({ default: GalleryScreen })));
const HomeScreen = lazy(() => import('../library/HomeScreen').then(({ HomeScreen }) => ({ default: HomeScreen })));
const ModelScreen = lazy(() => import('../models/ModelScreen').then(({ ModelScreen }) => ({ default: ModelScreen })));
const ProfileScreen = lazy(() => import('../models/ProfileScreen').then(({ ProfileScreen }) => ({ default: ProfileScreen })));
const ModelsScreen = lazy(() => import('../models/ModelsScreen').then(({ ModelsScreen }) => ({ default: ModelsScreen })));
const MarketScreen = lazy(() => import('../modules/MarketScreen').then(({ MarketScreen }) => ({ default: MarketScreen })));
const MarketPluginScreen = lazy(() => import('../modules/MarketPluginScreen').then(({ MarketPluginScreen }) => ({ default: MarketPluginScreen })));
const ModuleScreen = lazy(() => import('../modules/ModuleScreen').then(({ ModuleScreen }) => ({ default: ModuleScreen })));
const ModulesScreen = lazy(() => import('../modules/ModulesScreen').then(({ ModulesScreen }) => ({ default: ModulesScreen })));
const PluginScreen = lazy(() => import('../modules/PluginScreen').then(({ PluginScreen }) => ({ default: PluginScreen })));
const PluginTestScreen = lazy(() => import('../modules/PluginTestScreen').then(({ PluginTestScreen }) => ({ default: PluginTestScreen })));
const PluginPublishScreen = lazy(() => import('../modules/PluginPublishScreen').then(({ PluginPublishScreen }) => ({ default: PluginPublishScreen })));
const NewPluginScreen = lazy(() => import('../modules/NewPluginScreen').then(({ NewPluginScreen }) => ({ default: NewPluginScreen })));
const StudioScreen = lazy(() => import('../modules/StudioScreen').then(({ StudioScreen }) => ({ default: StudioScreen })));
const PluginsScreen = lazy(() => import('../modules/PluginsScreen').then(({ PluginsScreen }) => ({ default: PluginsScreen })));
const PersonaEditor = lazy(() => import('../personas/PersonaEditor').then(({ PersonaEditor }) => ({ default: PersonaEditor })));
const PersonaList = lazy(() => import('../personas/PersonaList').then(({ PersonaList }) => ({ default: PersonaList })));
const PromptScreen = lazy(() => import('../prompts/PromptScreen').then(({ PromptScreen }) => ({ default: PromptScreen })));
const PromptsScreen = lazy(() => import('../prompts/PromptsScreen').then(({ PromptsScreen }) => ({ default: PromptsScreen })));
const AccountScreen = lazy(() => import('../settings/AccountScreen').then(({ AccountScreen }) => ({ default: AccountScreen })));
const FeatureScreen = lazy(() => import('../settings/FeatureScreen').then(({ FeatureScreen }) => ({ default: FeatureScreen })));
const SetupScreen = lazy(() => import('../settings/SetupScreen').then(({ SetupScreen }) => ({ default: SetupScreen })));
const ChatSettingsScreen = lazy(() => import('../settings/ChatSettingsScreen').then(({ ChatSettingsScreen }) => ({ default: ChatSettingsScreen })));
const ThemeScreen = lazy(() => import('../settings/ThemeScreen').then(({ ThemeScreen }) => ({ default: ThemeScreen })));
const DisplayScreen = lazy(() => import('../settings/DisplayScreen').then(({ DisplayScreen }) => ({ default: DisplayScreen })));
const ControlsScreen = lazy(() => import('../settings/ControlsScreen').then(({ ControlsScreen }) => ({ default: ControlsScreen })));
const SoundsScreen = lazy(() => import('../settings/SoundsScreen').then(({ SoundsScreen }) => ({ default: SoundsScreen })));
const CacheScreen = lazy(() => import('../settings/CacheScreen').then(({ CacheScreen }) => ({ default: CacheScreen })));
const UsageScreen = lazy(() => import('../settings/UsageScreen').then(({ UsageScreen }) => ({ default: UsageScreen })));
const NoticesScreen = lazy(() => import('../settings/NoticesSection').then(({ NoticesScreen }) => ({ default: NoticesScreen })));
const BoardScreen = lazy(() => import('../board/BoardScreen').then(({ BoardScreen }) => ({ default: BoardScreen })));
const PostScreen = lazy(() => import('../board/PostScreen').then(({ PostScreen }) => ({ default: PostScreen })));
const WriteScreen = lazy(() => import('../board/WriteScreen').then(({ WriteScreen }) => ({ default: WriteScreen })));
const EditScreen = lazy(() => import('../board/WriteScreen').then(({ EditScreen }) => ({ default: EditScreen })));
const ActivityScreen = lazy(() => import('../board/ActivityScreen').then(({ ActivityScreen }) => ({ default: ActivityScreen })));
const MineScreen = lazy(() => import('../board/MineScreen').then(({ MineScreen }) => ({ default: MineScreen })));
const LabsScreen = lazy(() => import('../settings/LabsScreen').then(({ LabsScreen }) => ({ default: LabsScreen })));
const TranslatorScreen = lazy(() => import('../tools/TranslatorScreen').then(({ TranslatorScreen }) => ({ default: TranslatorScreen })));
const SpeakerScreen = lazy(() => import('../tools/SpeakerScreen').then(({ SpeakerScreen }) => ({ default: SpeakerScreen })));
const CalculatorScreen = lazy(() => import('../tools/CalculatorScreen').then(({ CalculatorScreen }) => ({ default: CalculatorScreen })));
const SearchScreen = lazy(() => import('../search/SearchScreen').then(({ SearchScreen }) => ({ default: SearchScreen })));
const ChatSide = lazy(() => import('./ChatSide').then(({ ChatSide }) => ({ default: ChatSide })));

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
        return wide ? <Replace to={settingsEntry(true)} /> : <SettingsList onClose={closeLayer} />;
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
        return <FeaturesList back={sideBack(at)} />;
      case 'chat-settings':
        return <ChatSettingsScreen back={sideBack(at)} />;
      case 'feature':
        return <FeatureScreen key={at.feature} feature={at.feature} back={sideBack(at)} />;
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
  if (!list) return <ScreenLoad at={at}>{screen(route)}</ScreenLoad>;
  const detail = route.kind === list.kind ? null : screen(route);
  const pane = detail ?? LANDS[list.kind];
  // One boundary for the pair, so a first visit shows one loader, and one inside for the detail alone.
  // Wide, 설정 is a window, and its list and the item picked from it stand side by side.
  if (wide) return <ScreenLoad at={at}><ListDetail list={screen(list)} detail={<ScreenLoad at={at}>{pane}</ScreenLoad>} /></ScreenLoad>;
  return <ScreenLoad at={at}>{detail ?? screen(list)}</ScreenLoad>;
}

// What stands beside a list while nothing is picked from it. 기능 opens on 대화, its first.
const LANDS: Record<NonNullable<ReturnType<typeof listOf>>['kind'], ReactNode> = {
  connections: <Landing />,
  'add-connection': <Empty variant="pane">연결할 제공자를 선택해 주세요.</Empty>,
  features: <Replace to={{ kind: 'chat-settings' }} />,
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

function ChatPage({ at, wide, onPaired }: { at: At<'new-chat' | 'chat'>; wide: boolean; onPaired: (paired: boolean) => void }) {
  const stored = useStored('chat', at.kind === 'chat' ? at.id : null);
  const summary = useChatSummary(at.kind === 'chat' ? at.id : null);
  const chatModel = useChatModel(at.kind === 'chat' ? at.id : null);
  const character = at.kind === 'new-chat' ? at.character : stored?.value.character;
  const shelf = useCharacter(character ?? null);
  const characterStored = useStored('character', character ?? null);
  // Keep new/saved chat routes under one component/key to avoid remounting on first save.
  // Preserve id for greeting/rollp seeds; discard it on other routes so later new chats never reuse a spent id.
  const [fresh, setFresh] = useState<{ character: string | null; id: string } | null>(null);
  let newChat = fresh;
  if (at.kind === 'new-chat' ? fresh?.character !== at.character : fresh !== null) {
    newChat = at.kind === 'new-chat' ? { character: at.character, id: crypto.randomUUID() } : null;
    setFresh(newChat);
  }
  const back = backTo(up(at, summary?.chat.character), wide);
  if (at.kind === 'new-chat') {
    if (at.character !== null && !shelf) return missing(absentItem('character', characterStored), wide);
    return <ChatScreen key={newChat!.id} id={newChat!.id} item={null} shelf={shelf} find={null} back={wide ? null : back} side={side} onPaired={onPaired} />;
  }
  if (!summary) {
    return missing(stored && binsChat(stored.value, () => shelf !== null) ? 'deleted-chat' : 'chat', wide);
  }
  const item = chatModel.model;
  if (!item || chatModel.state !== 'loaded') return (
    <Screen align="center" top={<NavBar title={summary.title} {...backBar(back)} />}>
      {chatModel.state === 'failed' ? (
        <Callout tone="warn" action={{ label: ACTS.retry.label, onClick: chatModel.retry }}>
          {describeFailure(chatModel.error!)}
        </Callout>
      ) : (
        <Progress late steps={[{ label: CHAT_LOADING }]} />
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
  return stored ? <ConnectionModelsScreen key={stored.id} stored={stored} back={back} /> : <Missing what="connection" back={back} />;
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
