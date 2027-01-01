import { ArrowDownToLine, ArrowUpToLine, FolderInput, FolderPlus, FolderTree as SubfolderIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { kindOf, type Filed, type FolderContents, type FolderIndex, type FolderSet, type FolderTree } from '../../../model/folders';
import { Button, Divider, FolderCard, IconButton, Menu, MenuItem, MoreMenu, PathBar, Row, useWide, type TableColumn } from '../../ui';
import { ACTS, newOf } from '../acts';
import { NameDialog } from '../NameDialog';
import { useSelection } from '../useSelection';
import { THINGS } from '../words';
import { filedCount, folderNote, folderPaths } from './filing';
import { useFolderActions } from './useFolderActions';

const newFolderIn = (parent: string | undefined) => (parent === undefined ? newOf('폴더') : `'${parent}' 안에 ${newOf('폴더')}`);

// What a card dragged onto a folder does; to: the folder's id, null for out of every folder.
export type Drop = (to: string | null) => (key: string) => void;

// A card's place among its own in 직접 순서: let go beside another card, or sent to either end.
export type Ordering = { onPlace: (key: string, after: boolean) => void; first: () => void; last: () => void };

export function OrderItems({ order }: { order: Ordering }) {
  return (
    <>
      <MenuItem icon={ArrowUpToLine} label="맨 앞으로" onClick={order.first} />
      <MenuItem icon={ArrowDownToLine} label="맨 뒤로" onClick={order.last} />
    </>
  );
}

// A folder as the naming dialog and its ⋯ see it.
// A table of folders, over the table of what is filed beside them.
export const FOLDER_COLUMNS: TableColumn[] = [
  { label: '폴더', track: 'name' },
  { label: '포함된 항목', track: 'fill', keep: true },
];

export type NamedFolder = { id: string; name: string };
export const named = (folder: FolderTree): NamedFolder => ({ id: folder.id, name: folder.value.name });

// What writes one owner's folders: the library's (useFolderActions) or an owner's lorebook folders (runtime/library/lore).
// deepest: the deepest level a folder stands at, 1 where folders hold no folders. remove: false when it is already gone.
export type FolderActions = {
  deepest: number;
  create: (name: string, parent: string | null) => void;
  rename: (id: string, name: string) => void;
  remove: (folder: NamedFolder) => boolean;
};

// A folder being named: a new one (id null), inside parent when it has one, or one being renamed.
export type Naming = { id: string | null; name: string; parent?: NamedFolder };

// The naming dialog's state and the dialog itself, which saves through the owner's folder actions.
export function useNaming({ create, rename }: FolderActions) {
  const [naming, setNaming] = useState<Naming | null>(null);
  const save = ({ id, name, parent }: Naming) => {
    setNaming(null);
    if (id === null) create(name, parent?.id ?? null);
    else rename(id, name);
  };
  const dialog = naming && (
    <NameDialog
      title={naming.id ? '폴더 이름 바꾸기' : newFolderIn(naming.parent?.name)}
      value={naming.name}
      onSave={(name) => save({ ...naming, name })}
      onClose={() => setNaming(null)}
    />
  );
  return { name: setNaming, dialog };
}

type PathProps = {
  kind: Exclude<Filed, 'chat'>;
  path: FolderTree[];
  onGo: (place: string | null) => void;
  // Absent where folders are only walked, not made or changed, as in a picker.
  onName?: (naming: Naming) => void;
  dropInto?: Drop;
  // A place after the folders, such as 휴지통, where no folder is made.
  trail?: { key: string; name: string; onClick: () => void };
  children?: ReactNode;
};

// Where an explorer stands, from the top down, with 새 폴더 and the current folder's ⋯.
export function FolderPath({ kind, path, onGo, onName, dropInto, trail, children }: PathProps) {
  const actions = useFolderActions(kind);
  const here = path.at(-1);
  // Where nothing is made, the top alone is only the title again.
  if (!onName && !here && !trail && !children) return null;
  const parts = [
    { key: 'top', name: THINGS[kind].noun, onClick: () => onGo(null), onDropCard: dropInto?.(null) },
    ...path.map((folder) => ({ key: folder.id, name: folder.value.name, onClick: () => onGo(folder.id), onDropCard: dropInto?.(folder.id) })),
    ...(trail ? [trail] : []),
  ];
  return (
    <Row kind="toolbar">
      <PathBar label="폴더 경로" parts={parts} />
      {onName && !trail && path.length < actions.deepest && (
        <IconButton icon={FolderPlus} label={newFolderIn(here?.value.name)} size="sm" onClick={() => onName({ id: null, name: '', parent: here && named(here) })} />
      )}
      {onName && !trail && here && <FolderMenu actions={actions} folder={named(here)} depth={path.length} onName={onName} onRemoved={() => onGo(path.at(-2)?.id ?? null)} />}
      {children}
    </Row>
  );
}

// depth: the folder's level, 1 at the top. onRemoved: after it is removed, its things gone up to its parent.
type FolderMenuProps = {
  children?: ReactNode;
  actions: FolderActions;
  folder: NamedFolder;
  depth: number;
  onName: (naming: Naming) => void;
  onRemoved?: () => void;
  order?: Ordering;
  onRemoveAll?: () => void;
};

export function FolderMenu(props: FolderMenuProps | { level: string; onRemoveAll: () => void }) {
  const removeAll = props.onRemoveAll && <MenuItem icon={ACTS.remove.icon} label="폴더와 항목 삭제" tone="warn" onClick={props.onRemoveAll} />;
  if ('level' in props) return <MoreMenu of={`${props.level} 폴더`}>{removeAll}</MoreMenu>;
  const { actions, folder, depth, onName, onRemoved, order, children } = props;
  return (
    <MoreMenu of={`${folder.name} 폴더`}>
      {children}
      <MenuItem icon={ACTS.rename.icon} label={ACTS.rename.label} onClick={() => onName({ id: folder.id, name: folder.name })} />
      {depth < actions.deepest && <MenuItem icon={SubfolderIcon} label={newOf('하위 폴더')} onClick={() => onName({ id: null, name: '', parent: folder })} />}
      {order && <OrderItems order={order} />}
      <MenuItem
        icon={ACTS.remove.icon}
        label="폴더 삭제"
        tone="warn"
        onClick={() => {
          if (actions.remove(folder)) onRemoved?.();
        }}
      />
      {removeAll}
    </MoreMenu>
  );
}

// A folder among cards. faces: up to four of what it holds. drag: the card drags beside other folders (order.onPlace);
// arranging: 순서 바꾸기 is on, so it moves by its handle.
export function FolderTile<T>({ kind, contents, depth, faces, onOpen, onName, dropInto, order, drag = false, arranging = false }: { kind: Exclude<Filed, 'chat'>; contents: FolderContents<T>; depth: number; faces: { image: string | null; name: string }[]; onOpen: () => void; onName?: (naming: Naming) => void; dropInto?: Drop; order?: Ordering; drag?: boolean; arranging?: boolean }) {
  const { folder } = contents;
  const actions = useFolderActions(kind);
  return (
    <FolderCard
      name={folder.value.name}
      note={folderNote(kind, contents)}
      faces={faces}
      onClick={onOpen}
      onDropCard={dropInto?.(folder.id)}
      drag={drag ? folder.id : undefined}
      onPlace={drag || arranging ? order?.onPlace : undefined}
      arrange={arranging && order ? { key: folder.id, label: `${folder.value.name} 폴더 순서 바꾸기` } : undefined}
      menu={onName && <FolderMenu actions={actions} folder={named(folder)} depth={depth} onName={onName} order={order} />}
    />
  );
}

export const MOVE_TO_FOLDER = '폴더로 옮기기';
const NO_FOLDER = '옮길 폴더가 없어요';

// A move's places: every folder by its path, then out of every folder.
type Choices = { folders: readonly NamedFolder[]; onPick: (to: NamedFolder | null) => void };

export function FolderChoices({ folders, onPick }: Choices) {
  return (
    <>
      {folders.map((folder) => (
        <MenuItem key={folder.id} label={folder.name} onClick={() => onPick(folder)} />
      ))}
      <Divider variant="menu" />
      <MenuItem label="폴더에서 빼기" onClick={() => onPick(null)} />
    </>
  );
}

export function MoveMenu({ label, disabled, ...choices }: Choices & { label: string; disabled: boolean }) {
  return (
    <Menu place="above-end" label="이동할 폴더" trigger={(opener) => <Button size="sm" disabled={disabled} {...opener}>{label}</Button>}>
      <FolderChoices {...choices} />
    </Menu>
  );
}

// 선택해서 옮기기's pick and, on wide screens, the drags that move cards; off moves nothing (휴지통). folderOf: where a
// thing is by its id; carry: the ids a move of one takes along, such as a prompt's copies listed under it. remove: the
// pick can be deleted too, so it is offered with no folder yet. compact: the button is an icon (useSelection).
export function useMoving<T>(set: FolderSet, index: FolderIndex<T>, folderOf: (id: string) => string | null, { off = false, carry = (id: string) => [id], remove, compact = false }: { off?: boolean; carry?: (id: string) => string[]; remove?: (ids: string[]) => void; compact?: boolean } = {}) {
  const kind = kindOf(set);
  const { move } = useFolderActions(set);
  const wide = useWide();
  const selection = useSelection();
  const picked = off ? null : selection.picked;

  function moveIds(ids: string[], to: string | null) {
    const moving = ids.filter((id) => folderOf(id) !== to);
    const folder = to === null ? null : index.byFolder.get(to)?.folder;
    if (moving.length > 0 && folder !== undefined) move(moving.flatMap(carry), folder && { id: folder.id, name: folder.value.name }, moving.length);
  }

  // A dragged card that is one of the pick moves the whole pick.
  const dropInto: Drop | undefined = wide && !off ? (to) => (id) => {
    moveIds(picked?.has(id) ? [...picked] : [id], to);
    if (picked?.has(id)) selection.clear();
  } : undefined;

  // Only the bar, shown while picking, moves the pick.
  const moveTo = (to: NamedFolder | null) => {
    moveIds([...picked!], to?.id ?? null);
    selection.clear();
  };
  const foldered = index.folders.length > 0;
  // Beside a delete, the move shows once a folder exists; alone, it stays disabled and the bar says why.
  const bar = !off && selection.bar(
    { counted: (count) => filedCount(kind, count), why: remove || foldered ? undefined : NO_FOLDER },
    <>
      {(!remove || foldered) && (
        <MoveMenu label={MOVE_TO_FOLDER} disabled={!picked?.size || !foldered} folders={folderPaths(index)} onPick={moveTo} />
      )}
      {remove && (
        <Button size="sm" variant="danger" disabled={!picked?.size} onClick={() => {
          remove([...picked!]);
          selection.clear();
        }}>
          {ACTS.remove.label}
        </Button>
      )}
    </>,
  );
  const button = !off && selection.button(remove ? ACTS.pick.icon : FolderInput, remove ? ACTS.pick.label : '선택 이동', compact);
  return { picked, toggle: selection.toggle, range: selection.range, dropInto, bar, button };
}
