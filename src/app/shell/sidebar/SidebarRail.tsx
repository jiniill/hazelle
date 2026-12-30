import type { ChatSummary } from '../../../model/chat';
import type { Shelf } from '../../../model/library';
import { ACTS } from '../../common/acts';
import { PLACES } from '../../common/places';
import { ShelfFace, shelfName } from '../../library/shelf';
import { SHORTCUTS } from '../../shortcuts';
import { useStanding } from '../../session';
import { FaceButton, IconButton, Rail, titled, Viewport } from '../../ui';
import { navigate, type RouteLink } from '../router';
import { AddMenu } from './AddMenu';
import { NoticesButton } from '../../common/NoticesBox';
import { HOME } from '../routes';
import { settingsEntry } from '../settings/SettingsNav';

type Props = {
  shelves: Shelf<ChatSummary>[];
  current: Shelf<ChatSummary> | undefined;
  home: boolean;
  search: boolean;
  board: boolean;
  hasUnread: (shelf: Shelf<ChatSummary>) => boolean;
  activity: (shelf: Shelf<ChatSummary>) => string | undefined;
  linkOf: (shelf: Shelf<ChatSummary>) => RouteLink;
  fold: { open: boolean; dot?: string; onToggle: () => void } | undefined;
};

// On wide screens these places live only here; the list page shows them on phones.
export function SidebarRail({ shelves, current, home, search, board, activity, hasUnread, linkOf, fold }: Props) {
  const { unreadBoard } = useStanding();
  return (
    <Rail
      fold={fold}
      actions={
        <>
          <IconButton {...PLACES.gallery} rail current={home} onClick={() => navigate(HOME)} />
          <IconButton {...PLACES.search} title={titled(PLACES.search.label, SHORTCUTS.search.keys)} rail current={search} onClick={() => navigate({ kind: 'search', query: '' })} />
          <AddMenu trigger={(opener) => <IconButton icon={ACTS.create.icon} label={ACTS.create.label} rail {...opener} />} />
        </>
      }
      places={
        <>
          <NoticesButton rail />
          <IconButton {...PLACES.board} rail current={board} count={unreadBoard} onClick={() => navigate({ kind: 'board', operator: false })} />
          <IconButton {...PLACES.settings} rail onClick={() => navigate(settingsEntry())} />
        </>
      }
    >
      <Viewport keys={shelves.map((shelf) => shelf.id ?? 'none')} variant="rail" current={current && (current.id ?? 'none')}>{(index) => {
        const shelf = shelves[index]!;
        return (
          <FaceButton key={shelf.id ?? 'none'} label={shelfName(shelf)} current={shelf === current} unread={hasUnread(shelf)} activity={activity(shelf)} {...linkOf(shelf)}>
            <ShelfFace shelf={shelf} size="rail" />
          </FaceButton>
        );
      }}</Viewport>
    </Rail>
  );
}
