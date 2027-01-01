import { FEATURE_ICONS } from '../common/featureIcons';
import { toolMenu } from './toolMenu';
import { BookKey, BookOpen, Bookmark, ClipboardList, FolderInput, GitGraph, Keyboard, Package, PanelRight, PlaneTakeoff, ScanSearch, Search, SlidersHorizontal, Smartphone, SquarePen, ToggleRight, UsersRound } from 'lucide-react';
import { entryName } from '../../connectors/types';
import { ACTS } from '../common/acts';
import { FeatureSwitches } from '../common/FeatureSwitches';
import { useWaitingNotices } from '../common/NoticesBox';
import { PLACES } from '../common/places';
import { AgentSwitches } from '../common/AgentSwitches';
import { BOOKMARK, CAST, CHARACTER_EDIT, CHAT_SETTINGS, CHAT_LORE, EXPORT, FEATURE_NAMES, FEATURES_TITLE, LINEAGE, NO_CHARACTER, ONBOARDING, PHONE, STATUS_DETAIL, READING_SETTINGS } from '../common/words';
import { useRemembering, useSession, useToolFrames } from '../session';
import { navigate } from '../shell/router';
import { runShortcut } from '../shortcuts';
import { Avatar, ChatTitle, Divider, hasFinePointer, IconButton, Menu, MenuGroup, MenuItem, MoreMenu, ToolButton, useAside, useMenuHandle, useMenuOpener, useWide } from '../ui';
import { ChatCastMenu } from './ChatCastMenu';
import { MOVE_TO_FOLDER } from '../common/folders/FolderParts';
import { ChatFolderMenu, useChatFolders } from './ChatFolderMenu';
import { useFamily } from './ChatLineage';
import { alone } from './lineage';
import { ChatModel } from './ChatModel';
import { useChatPresets } from './ChatPresets';
import { ChatPromptPicker } from '../common/ChatPromptPicker';
import type { OpenChat } from './useChat';

export function ChatHeading({ chat }: { chat: OpenChat }) {
  const { item, card, shelf, panel, route, actions } = chat;
  const aside = useAside();
  const preset = useChatPresets(chat).current;
  const open = panel?.kind === 'character';
  return (
    <ChatTitle
      name={card?.name ?? NO_CHARACTER}
      description={item?.title ?? ACTS.newChat.label}
      model={aside || 'kind' in route ? undefined : (preset?.name ?? entryName(route.model))}
      face={shelf && card && <Avatar face={card.name} image={shelf.face} size="sm" />}
      expanded={shelf ? open : undefined}
      onClick={shelf ? () => (open ? actions.closePanel() : actions.side({ kind: 'character', id: shelf.id, part: null })) : undefined}
      onRename={item ? () => actions.openDialog('rename') : undefined}
    />
  );
}

export function ChatChoices({ chat }: { chat: OpenChat }) {
  const aside = useAside();
  return (
    <>
      <ChatPromptPicker prompt={chat.prompt} out={chat.promptOut && chat.card === null} open={chat.dialog === 'prompt'} onOpen={() => chat.actions.openDialog('prompt')} />
      {!aside && <ChatModel chat={chat} />}
    </>
  );
}

export function ChatHeaderActions({ chat }: { chat: OpenChat }) {
  const { id, item, place, shelf, cast, toggles, panel, features, castMenu, actions } = chat;
  const remembering = useRemembering();
  const session = useSession();
  // Subscribed for items, which read the frame tools' registrations.
  useToolFrames();
  const tools = toolMenu(chat.tools, session.tools.items);
  const failed = features.memory && id !== null && remembering.failed.has(id);
  const indexing = features.memory && id !== null ? remembering.indexing.get(id) : undefined;
  const toggleMemory = () => (panel?.kind === 'memory' ? actions.closePanel() : actions.memory(null));
  const wide = useWide();
  const openCast = useMenuOpener(castMenu);
  const featuresMenu = useMenuHandle();
  const openFeatures = useMenuOpener(featuresMenu);
  const folderMenu = useMenuHandle();
  const openFolders = useMenuOpener(folderMenu);
  const folders = useChatFolders(shelf?.id ?? null);
  const fileable = item && folders.index.folders.length > 0;
  // A phone has no rail for 알림함's bell, so its chat keeps the way in here, and the ⋯ says when something waits.
  const waiting = useWaitingNotices();
  return (
    <>
      <ChatCastMenu handle={castMenu} cast={cast} character={shelf?.id ?? null} onChange={actions.setCast} />
      {fileable && <ChatFolderMenu handle={folderMenu} chat={item.id} folder={item.chat.folder ?? null} folders={folders} />}
      <Menu kind="dialog" size="form" handle={featuresMenu} place="below-end" label={FEATURES_TITLE} trigger={() => null}>
        <FeatureSwitches owner={{ kind: 'chat', chat: place }} own={place.features} onChange={actions.setFeature} />
        <AgentSwitches owner={{ kind: 'chat', chat: place }} own={place.agents ?? []} onChange={actions.setAgent} />
      </Menu>
      <ToolButton
        icon={SlidersHorizontal}
        label="토글"
        detail={toggles.changed ? `변경 ${toggles.changed}개` : undefined}
        mark={{ kind: 'count', count: toggles.changed }}
        phone="icon"
        expanded={panel?.kind === 'toggles'}
        onClick={actions.flipToggles}
      />
      {wide && <IconButton icon={ACTS.settings.icon} label={CHAT_SETTINGS} pressed={panel?.kind === 'settings'} size="sm" onClick={actions.flipSettings} />}
      {/* One press where the header has room; in the ⋯ where it does not. */}
      {item && wide && <IconButton icon={ACTS.star.icon} label={ACTS.star.label} size="sm" pressed={item.chat.starred ?? false} onClick={actions.star} />}
      <MoreMenu of="채팅" dot={failed || (!wide && waiting > 0)}>
        {!wide && <MenuItem icon={ACTS.settings.icon} label={CHAT_SETTINGS} onClick={actions.flipSettings} />}
        {!wide && <MenuItem icon={ACTS.newChat.icon} label={ACTS.newChat.label} onClick={() => navigate({ kind: 'new-chat', character: shelf?.id ?? null })} />}
        {item && !wide && <MenuItem icon={ACTS.star.icon} label={ACTS.star.label} checked={item.chat.starred ?? false} multiple onClick={actions.star} />}
        {!wide && <MenuItem icon={PLACES.notices.icon} label={PLACES.notices.label} description={waiting > 0 ? `${waiting}개` : undefined} onClick={() => actions.openDialog('notices')} />}
        {!wide && <Divider variant="menu" />}
        <MenuItem icon={Search} label="검색" onClick={actions.openSearch} />
        {item && !chat.displayPending && <MenuItem icon={Bookmark} label={BOOKMARK} onClick={actions.bookmarks} />}
        {item && features.memory && <MenuItem icon={FEATURE_ICONS.memory} label={FEATURE_NAMES.memory} description={failed ? '정리 실패' : indexing ? `검색 준비 ${indexing.done}/${indexing.total}` : undefined} onClick={toggleMemory} />}
        <MenuItem icon={UsersRound} label={CAST} description={cast.length ? `${cast.length}명` : undefined} onClick={openCast.onClick} />
        <MenuItem icon={BookOpen} label={READING_SETTINGS} onClick={() => actions.openDialog('reading')} />
        <Divider variant="menu" />
        {(item || shelf) && (
          <MenuGroup label="채팅 관리">
            {item && <MenuItem icon={ACTS.rename.icon} label={ACTS.rename.label} onClick={() => actions.openDialog('rename')} />}
            {item && <MenuItem icon={ACTS.duplicate.icon} label={ACTS.duplicate.label} onClick={actions.duplicate} />}
            {item && features.memory && <MenuItem icon={ACTS.carry.icon} label={ACTS.carry.label} onClick={() => actions.openDialog('carry')} />}
            {fileable && <MenuItem icon={FolderInput} label={MOVE_TO_FOLDER} onClick={openFolders.onClick} />}
            {item && !chat.displayPending && <MenuItem icon={ACTS.export.icon} label={EXPORT} onClick={() => actions.openDialog('export')} />}
            {item && <LineageItem current={item.id} shelf={shelf} onClick={actions.lineage} />}
            {shelf && <MenuItem icon={SquarePen} label={CHARACTER_EDIT} onClick={() => actions.side({ kind: 'character', id: shelf.id, part: null })} />}
          </MenuGroup>
        )}
        <MenuGroup label="세부 기능">
          <MenuItem icon={ToggleRight} label={FEATURES_TITLE} onClick={openFeatures.onClick} />
          {item && <MenuItem icon={BookKey} label={CHAT_LORE} onClick={actions.lore} />}
          {chat.states.length > 0 && <MenuItem icon={PanelRight} label={STATUS_DETAIL} onClick={actions.stateDetail} />}
          {chat.states.some(({ apps }) => apps.length > 0) && <MenuItem icon={Smartphone} label={PHONE} onClick={actions.phone} />}
          <MenuItem icon={ScanSearch} label="점검" onClick={() => actions.openInspect('request')} />
          {item && <MenuItem icon={PlaneTakeoff} label="오토파일럿" onClick={actions.autopilot} />}
          {chat.onboarding && <MenuItem icon={ClipboardList} label={ONBOARDING} onClick={() => actions.openDialog('onboarding')} />}
        </MenuGroup>
        {hasFinePointer() && <MenuItem icon={Keyboard} label="단축키" onClick={() => runShortcut('shortcutList')} />}
        {tools.length > 0 && <>
          <Divider variant="menu" />
          {tools.map((tool) => <MenuItem key={`${tool.module}:${tool.kind === 'page' ? 'page' : `menu:${tool.item}`}`} icon={Package} label={tool.label} description={tool.name} checked={tool.kind === 'page' ? panel?.kind === 'tool' && panel.module === tool.module : undefined} onClick={() => tool.kind === 'page' ? actions.tool(tool.module) : actions.toolMenu(tool.module, tool.item)} />)}
        </>}
        {item && (
          <>
            <Divider variant="menu" />
            <MenuItem icon={ACTS.remove.icon} label="이 채팅 삭제" tone="warn" onClick={actions.drop} />
          </>
        )}
      </MoreMenu>
    </>
  );
}

// 분기 지도 is offered where it has a family to draw: a branch, a copy or an original.
function LineageItem({ current, shelf, onClick }: { current: string; shelf: OpenChat['shelf']; onClick: () => void }) {
  return alone(useFamily(current, shelf)) ? null : <MenuItem icon={GitGraph} label={LINEAGE} onClick={onClick} />;
}
