import { ChatToolLayers } from './ChatToolLayers';
import { useEffect, type ReactNode } from 'react';
import type { ChatItem, ChatSummary } from '../../model/chat';
import type { CharacterShelf } from '../../model/library';
import { navigate } from '../shell/router';
import type { Back } from '../shell/routes';
import { useShortcut } from '../shortcuts';
import { useToastFloor } from '../toast';
import { useDisplay, useWorn } from '../display';
import { overlayChunk } from '../common/ScreenLoad';
import { backdropShades } from '../common/reading';
import { useAssetUrl } from '../session';
import { day } from '../common/time';
import { aimedAtPanel, BackdropPicture, ChatFrame, Pill, Scrubber, SidePeeks, StepButtons, StoryBackdrop, ToolsFollowContext, usePanelsBeside, useWide } from '../ui';
import { ChatAutopilot } from './ChatAutopilot';
import { ChatBookmarks } from './ChatBookmarks';
import { ChatLineage } from './ChatLineage';
import { ChatComposer } from './ChatComposer';
import { ChatChoices, ChatHeaderActions, ChatHeading } from './ChatHeader';
import { ChatLog } from './ChatLog';
import { ChatState } from './ChatState';
import { ChatSearch } from './ChatSearch';
import { ChatStatusPeek } from './ChatStatus';
import { ChatToggles } from './ChatToggles';
import { useEditBeside } from './characterBeside';
import { toggleEditor, type Panel, type Side } from './panels';
import { useAutopilot } from './useAutopilot';
import { useChat } from './useChat';
import { useComposerFold } from './useComposerFold';
import { PACES, useGlide } from './useGlide';
import type { SearchSeed } from './useChatSearch';

// Keep the story and composer mounted while a panel or dialog loads.
const ChatInspect = overlayChunk(() => import('./ChatInspect'), (module) => module.ChatInspect);
const ChatInfo = overlayChunk(() => import('./ChatInfo'), (module) => module.ChatInfo);
const ChatMemory = overlayChunk(() => import('./ChatMemory'), (module) => module.ChatMemory);
const ChatMemoryRecord = overlayChunk(() => import('./ChatMemoryRecord'), (module) => module.ChatMemoryRecord);
const ChatPhone = overlayChunk(() => import('./ChatPhone'), (module) => module.ChatPhone);
const ChatStateDetail = overlayChunk(() => import('./ChatStateDetail'), (module) => module.ChatStateDetail);
const ChatQuickSettings = overlayChunk(() => import('./ChatQuickSettings'), (module) => module.ChatQuickSettings);
const ChatToolPanel = overlayChunk(() => import('./ChatToolPanel'), (module) => module.ChatToolPanel);
const ChatDialogs = overlayChunk(() => import('./ChatDialogs'), (module) => module.ChatDialogs);

// The lorebook panel brings the lorebook editor and the CBS language with it, so a chat loads them only when it opens.
const ChatLore = overlayChunk(() => import('./ChatLore'), (module) => module.ChatLore);

const STEP_LABELS = { up: '위로 · 길게 누르면 맨 위로', down: '아래로 · 길게 누르면 맨 아래로' };

// What the shell draws for a Side: the persona, prompt and character screens are other features, which only the shell composes.
export type SideAt = { open: Side; inUse: string | null; onOpen: (open: Panel) => void; onClose: () => void };

type Props = {
  id: string;
  // null for a new chat, which is saved with its first message.
  item: ChatItem | null;
  shelf: CharacterShelf<ChatSummary> | null;
  find: SearchSeed | null;
  back: (Back & { dot?: string }) | null;
  side: (at: SideAt) => ReactNode;
  // Told while two panels stand beside the story, so the shell can make room.
  onPaired: (paired: boolean) => void;
};

export function ChatScreen({ id: chatId, item, shelf, find, back, side, onPaired }: Props) {
  const { reading, display } = useDisplay();
  const chat = useChat(chatId, item, shelf, reading.reply, find);
  const worn = useWorn(shelf?.character.look);
  const { id, busy, panel, scroll, prompt, actions } = chat;
  const autopilot = useAutopilot(chat);
  const wide = useWide();
  const fold = useComposerFold((display.foldComposer && scroll.away) || (!wide && chat.editing !== null), scroll.scrollRef);
  const url = useAssetUrl([display.portrait, display.hidePictures, shelf?.avatar]);
  // The thumbnail stands in until the full picture is read.
  const portrait = display.portrait && !display.hidePictures && shelf?.avatar ? (url('avatar', shelf.avatar) ?? shelf.face ?? undefined) : undefined;
  useShortcut('personas', () => actions.openDialog('persona'));
  useShortcut('prompts', () => actions.openDialog('prompt'));
  useEditBeside(shelf?.id ?? null, () => shelf && actions.side({ kind: 'character', id: shelf.id, part: null }));
  useShortcut('status', () => {
    if (!chat.status.length) return false;
    actions.hold(!chat.held);
  });
  // The chat's search reads only the story; a panel's text is the browser's to find.
  useShortcut('find', (event) => {
    if (event && aimedAtPanel(event)) return false;
    actions.openSearch();
  });
  useShortcut('inspect', () => {
    if (chat.inspect) actions.closeInspect();
    else actions.openInspect('request');
  });
  const inUse = prompt.kind === 'prompt' ? prompt.prompt.id : null;
  const inspect = chat.inspect && <ChatInspect chat={chatId} tab={chat.inspect.tab} call={chat.inspect.call} notes={chat.sendNotes} busy={busy} stuck={chat.stuck} prompt={prompt} character={shelf?.id ?? null} onTab={actions.switchInspectTab} onClose={actions.closeInspect} onEdit={actions.side} />;
  const beside = usePanelsBeside();
  const paired = beside && !!panel && !!chat.inspect;
  // Not read past: a message being edited in place, and a story a panel covers.
  const read = chat.editing === null && (beside || (!panel && !chat.inspect));
  useGlide(scroll.scrollRef, display.glide && read ? PACES[display.glidePace] * worn.reading.size : 0);
  useEffect(() => {
    onPaired(paired);
    return () => onPaired(false);
  }, [paired, onPaired]);
  return (
    <>
      <ChatToolLayers chat={chatId} scrollRef={scroll.scrollRef} />
      <ChatFrame
        back={back ? { label: back.label, dot: back.dot, onClick: () => navigate(back.to) } : undefined}
        title={<ChatHeading chat={chat} />}
        choices={<ChatChoices chat={chat} />}
        search={chat.search && <ChatSearch search={chat.search} onSearch={actions.searchFor} onStep={actions.stepSearch} onClose={actions.closeSearch} />}
        actions={<ChatHeaderActions chat={chat} />}
        above={scroll.pill && <Pill label={scroll.pill} live={busy} onClick={actions.follow} />}
        footer={<ChatComposer chat={chat} fold={fold} />}
        dockRef={useToastFloor()}
        panel={
          panel?.kind === 'settings' ? (
            <ChatQuickSettings chat={chat} onClose={actions.closePanel} />
          ) : panel?.kind === 'toggles' ? (
            <ChatToggles card={chat.card} toggles={chat.toggles} toggleOwner={chat.toggleOwner} onFlip={actions.flip} onWrite={actions.writeToggle} onReset={actions.resetToggles} onKeep={actions.keepDefault} onPreset={actions.pickPreset} sectionNow={actions.sectionNow} onEdit={(section) => actions.side(toggleEditor(section))} onClose={actions.closePanel} />
          ) : panel?.kind === 'info' ? (
            <ChatInfo id={id} shelf={shelf} messages={chat.messages} infoPick={chat.infoPick} tab={panel.tab} onTab={actions.switchInfoTab} onPick={actions.pickInfo} onRecord={chat.features.memory ? actions.memory : undefined} onEdit={actions.side} onCache={() => actions.openInspect('cache')} onClose={actions.closePanel} />
          ) : panel?.kind === 'memory' ? (
            chat.item && <ChatMemory
              record={panel.record}
              item={chat.item}
              messages={chat.messages}
              busy={busy}
              stuck={chat.stuck}
              onClose={actions.closePanel}
              onTool={actions.openTool}
              onEditPrompt={prompt.kind === 'prompt' ? () => actions.side({ kind: 'prompts', id: prompt.prompt.id, pane: null }) : undefined}
              onRecord={actions.memory}
              onCarry={() => actions.openDialog('carry')}
              onFind={actions.find}
              onResponse={(call) => actions.openInspect('log', call)}
              renderRecord={(record) => <ChatMemoryRecord {...record} actions={actions} onClose={actions.closePanel} />}
            />
          ) : panel?.kind === 'bookmarks' ? (
            chat.item && <ChatBookmarks item={chat.item} messages={chat.messages} texts={chat.texts} names={chat.names} onShow={actions.showBookmark} onUnmark={actions.bookmark} onRename={actions.renameBookmark} onClose={actions.closePanel} />
          ) : panel?.kind === 'lineage' ? (
            id && <ChatLineage current={id} shelf={shelf} onClose={actions.closePanel} />
          ) : panel?.kind === 'autopilot' ? (
            <ChatAutopilot autopilot={autopilot} busy={busy} onClose={actions.closePanel} />
          ) : panel?.kind === 'state' ? (
            <ChatStateDetail chat={chat} onClose={actions.closePanel} />
          ) : panel?.kind === 'phone' ? (
            <ChatPhone chat={chat} onClose={actions.closePanel} />
          ) : panel?.kind === 'lore' ? (
            id && <ChatLore id={id} onClose={actions.closePanel} />
          ) : panel?.kind === 'tool' ? (
            id && <ChatToolPanel key={panel.module} chat={id} module={panel.module} onClose={actions.closePanel} />
          ) : panel ? (
            side({ open: panel, inUse, onOpen: actions.side, onClose: actions.closePanel })
          ) : (
            inspect
          )
        }
        beside={panel && inspect}
        edge={
          <>
            {display.scrubber && <Scrubber scrollRef={scroll.scrollRef} keys={chat.keys} stops={chat.stops} label={(index) => `#${index + 1} · ${day(chat.messages[index]!.at)}`} onSeek={actions.seek} />}
            {display.stepButtons && chat.messages.length > 0 && <StepButtons scrollRef={scroll.scrollRef} labels={STEP_LABELS} onStep={actions.step} onEnd={actions.toEnd} />}
          </>
        }
        peek={
          <SidePeeks>
            {chat.peeking && <ChatStatusPeek status={chat.status} held={chat.held} decor={chat.decor} onHold={actions.hold} onPress={actions.press} onUnmark={(script) => actions.markStatus(script, false)} />}
          </SidePeeks>
        }
        backdrop={
          (chat.backdropPicture || chat.backdrop) && (
            <>
              {chat.backdropPicture && <BackdropPicture src={chat.backdropPicture} {...backdropShades(shelf?.character.backdrop)} />}
              {chat.backdrop && <StoryBackdrop html={chat.backdrop} />}
            </>
          )
        }
        pinned={chat.stateShown.pinned && chat.states.length > 0 && <ChatState chat={chat} pinned />}
        reading={worn.reading}
        scheme={worn.scheme}
        hideHeader={display.hideHeader}
        readingRail={display.readingRail}
        stage={chat.stage && !display.inlineIllustrations}
        side={display.pictureSide}
        portrait={portrait}
        pictures={{ ...shelf?.character.pictures, widest: shelf?.character.pictures?.widest ?? display.pictureWidest, wideFill: display.wideFill }}
        compact={fold.folded}
        scrollRef={scroll.scrollRef}
        onScroll={scroll.onScroll}
      >
        <ToolsFollowContext value={display.toolsFollow}>
          <ChatLog chat={chat} />
        </ToolsFollowContext>
      </ChatFrame>
      {(chat.dialog || chat.reshaping) && <ChatDialogs chat={chat} onClose={chat.reshaping ? () => actions.reshape(null) : actions.closeDialog} />}
    </>
  );
}
