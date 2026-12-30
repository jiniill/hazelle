import { useMemo, useState } from 'react';
import { toggle } from '../../../connectors/values';
import type { ChatSummary } from '../../../model/chat';
import type { FolderTree } from '../../../model/folders';
import type { Shelf } from '../../../model/library';
import { storedStrings, usePersisted } from '../../common/usePersisted';
import { useSortedLibrary } from '../../common/characterOrder';
import { useCharacter, useChatSummary, useReplyActivity } from '../../session';
import { useWide } from '../../ui';
import { useUnreadReplies } from '../../common/unreadReplies';
import { linkTo, useRoute } from '../router';
import { enterShelf, onBoard, shelfOf } from '../routes';
import { CharacterTree } from './CharacterTree';
import { ShelfChats } from './ShelfChats';
import { SidebarRail } from './SidebarRail';

const OPEN_FOLDERS = 'risu-alpha:open-folders';

type Props = {
  page: boolean;
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
};

// Wide layouts use rail + active character chats, rail alone elsewhere (user, 2026-10-11).
// Phone home is the character list; preserve search/folder state across visits.
export function LibrarySidebar({ page, collapsed, onCollapse }: Props) {
  const { none, folders, byFolder, loose } = useSortedLibrary('own');
  const activity = useReplyActivity();
  const { firstByCharacter } = useUnreadReplies();
  const route = useRoute();
  const chat = useChatSummary(route.kind === 'chat' ? route.id : null);
  const wide = useWide();
  const [query, setQuery] = useState('');
  const [openFolders, setOpenFolders] = usePersisted(OPEN_FOLDERS, storedStrings, []);

  // The rail keeps every face in one place, 직접 순서 whatever the list shows: folders as the tree shows them, loose ones
  // last. Never recency, which the panel shows (user rulings, 2026-10-04 and 2026-10-19).
  const railShelves = useMemo(() => {
    const result: Shelf<ChatSummary>[] = [];
    const visit = (folder: FolderTree) => {
      folder.children.forEach(visit);
      result.push(...byFolder.get(folder.id)!.direct);
    };
    folders.forEach(visit);
    result.push(...loose, none);
    return result;
  }, [folders, byFolder, loose, none]);

  const here = shelfOf(route, chat?.chat.character);
  const character = useCharacter(here ?? null);
  const current = here === null ? none : (character ?? undefined);
  const hasUnread = (shelf: Shelf<ChatSummary>) => firstByCharacter.has(shelf.id);
  const busy = (shelf: Shelf<ChatSummary>) => {
    for (const chat of shelf.chats) {
      const state = activity(chat.id);
      if (state) return state;
    }
  };
  const linkOf = (shelf: Shelf<ChatSummary>) => linkTo(enterShelf(shelf, wide, firstByCharacter));

  const fold = current && {
    open: !collapsed,
    dot: collapsed && hasUnread(current) ? '새 응답' : undefined,
    onToggle: () => onCollapse(!collapsed),
  };
  const chats = current && <ShelfChats key={current.id ?? 'none'} page={page} shelf={current} />;
  if (page) return chats || (
    <CharacterTree
      activity={busy}
      linkOf={linkOf}
      query={query}
      onQuery={setQuery}
      openFolders={openFolders}
      onToggleFolder={(id) => setOpenFolders(toggle(openFolders, id))}
    />
  );
  return (
    <>
      <SidebarRail shelves={railShelves} current={current} home={route.kind === 'home' || route.kind === 'gallery'} search={route.kind === 'search'} board={onBoard(route)} activity={busy} hasUnread={hasUnread} linkOf={linkOf} fold={fold} />
      {!collapsed && chats}
    </>
  );
}
