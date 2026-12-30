import { useMemo } from 'react';
import type { ChatSummary } from '../../../model/chat';
import type { FolderTree } from '../../../model/folders';
import { characterTexts, isUntouchedStarter, type Shelf } from '../../../model/library';
import { ACTS } from '../../common/acts';
import { useUnreadReplies } from '../../common/unreadReplies';
import { useSearch } from '../../common/useSearch';
import { ago } from '../../common/time';
import { GuestLine } from '../../common/GuestNotice';
import { PLACES } from '../../common/places';
import { searchOf, THINGS } from '../../common/words';
import { TUTORIAL, useTutorials } from '../../common/Tutorial';
import { Welcome } from '../../library/HomeScreen';
import { NO_CHATS, ShelfFace, shelfName } from '../../library/shelf';
import { useCharacterSort, useSortedLibrary } from '../../common/characterOrder';
import { Button, Empty, FolderRow, ItemRow, Row, Sidebar, Tag, TreeRow, Viewport } from '../../ui';
import { navigate, type RouteLink } from '../router';
import { AddMenu } from './AddMenu';
import { LayerButtons } from './LayerButtons';

type Props = {
  activity: (shelf: Shelf<ChatSummary>) => string | undefined;
  linkOf: (shelf: Shelf<ChatSummary>) => RouteLink;
  query: string;
  onQuery: (query: string) => void;
  openFolders: string[];
  onToggleFolder: (id: string) => void;
};

export function CharacterTree({ activity, linkOf, query, onQuery, openFolders, onToggleFolder }: Props) {
  const [sort] = useCharacterSort();
  const { firstByCharacter } = useUnreadReplies();
  const { characters, none, folders, byFolder, loose } = useSortedLibrary(sort);
  const empty = characters.every(isUntouchedStarter) && none.chats.length === 0;
  const search = useSearch(characters, searchOf(THINGS.character.noun), ({ character }) => characterTexts(character), { query: [query, onQuery] });
  const { words } = search;
  const opened = useMemo(() => new Set(openFolders), [openFolders]);
  const tutorials = useTutorials();
  const door = !words && tutorials.offered.length > 0 ? 1 : 0;

  const row = (shelf: Shelf<ChatSummary>) => {
    const next = firstByCharacter.get(shelf.id);
    const chat = next ? shelf.chats.find((chat) => chat.id === next) : shelf.chats[0];
    return (
      <ItemRow
        key={shelf.id ?? 'none'}
        avatar={<ShelfFace shelf={shelf} />}
        title={shelfName(shelf)}
        time={chat?.at ? ago(chat.at) : ''}
        activity={next ? undefined : activity(shelf)}
        dot={next ? '새 응답' : undefined}
        preview={chat ? chat.preview || chat.title : shelf.character ? NO_CHATS : '모델과 대화해요'}
        {...linkOf(shelf)}
      />
    );
  };
  type TreeItem = { key: string; depth: number } & ({ folder: FolderTree } | { shelf: Shelf<ChatSummary> });
  const items = useMemo(() => {
    const result: TreeItem[] = [];
    const add = (shelf: Shelf<ChatSummary>, depth: number) => result.push({ key: shelf.id ?? 'none', depth, shelf });
    const visit = (folder: FolderTree, depth: number) => {
      result.push({ key: folder.id, depth, folder });
      if (!opened.has(folder.id)) return;
      folder.children.forEach((child) => visit(child, depth + 1));
      byFolder.get(folder.id)!.direct.forEach((shelf) => add(shelf, depth + 1));
    };
    if (words) search.found.forEach((shelf) => add(shelf, 0));
    else { folders.forEach((folder) => visit(folder, 0)); loose.forEach((shelf) => add(shelf, 0)); add(none, 0); }
    return result;
  }, [words, search.found, folders, loose, none, opened, byFolder]);

  return (
    <Sidebar
      page
      actions={
        <>
          <Row kind="toolbar">
            <AddMenu
              trigger={(opener) => (
                <Button variant="secondary" size="sm" icon={ACTS.create.icon} {...opener}>
                  {ACTS.create.label}
                </Button>
              )}
            />
            <Button variant="secondary" size="sm" icon={PLACES.gallery.icon} onClick={() => navigate({ kind: 'gallery', place: null })}>
              {PLACES.gallery.label}
            </Button>
            <Button variant="secondary" size="sm" icon={PLACES.search.icon} onClick={() => navigate({ kind: 'search', query: '' })}>
              {PLACES.search.label}
            </Button>
          </Row>
          {search.field}
          {!empty && <GuestLine />}
        </>
      }
      corner={<LayerButtons />}
    >
      {empty && <Welcome />}
      {!empty && search.none && <Empty variant="side">{search.none}</Empty>}
      {!empty && <Viewport keys={[...(door ? ['tutorial'] : []), ...items.map(({ key }) => key)]}>{(slot) => {
        if (slot < door) return <ItemRow avatar={<Tag tone="accent" icon={TUTORIAL.icon} />} title={TUTORIAL.open} time="" preview={tutorials.listed} onClick={tutorials.open} />;
        const item = items[slot - door]!;
        return <TreeRow depth={item.depth}>{'shelf' in item ? row(item.shelf) :
          <FolderRow name={item.folder.value.name} count={byFolder.get(item.folder.id)!.inside.length}
            dot={!opened.has(item.folder.id) && byFolder.get(item.folder.id)!.inside.some((shelf) => firstByCharacter.has(shelf.id)) ? '새 응답' : undefined}
            open={opened.has(item.folder.id)} onToggle={() => onToggleFolder(item.folder.id)} />}</TreeRow>;
      }}</Viewport>}

    </Sidebar>
  );
}
