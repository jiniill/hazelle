import { Fragment, useState, type FragmentInstance, type ReactNode, type Ref } from 'react';
import type { ApiResult } from '../../runtime/api';
import { useToast } from '../toast';
import { Button, ListItem, openingFocus, Row, Stack, Tag, Text, type Marked } from '../ui';
import { withParticle } from './particles';
import { useRemoval, type Removal } from './useRemoval';

// On wide layouts several lore entries stay open for reading and copying (owner ruling). Narrow layouts drill into one.
export function useOpenRows() {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const setOpen = (id: string, on: boolean) =>
    setOpened((now) => {
      const next = new Set(now);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  return { isOpen: (id: string) => opened.has(id), setOpen };
}

// setOpen: how a row opens and closes. opening: the ref for a row's fields, by which the row the add just made takes
// the focus in its first field, which brings it into view.
export function useRowEdits(setOpen: (id: string, on: boolean) => void) {
  const toast = useToast();
  const removal = useRemoval();
  const [added, setAdded] = useState<string | null>(null);
  const opening = (id: string) => (id === added ? openingFocus : undefined);

  // The row opens as added, before the store holds it.
  async function add(noun: string, task: (id: string) => Promise<ApiResult<unknown>>) {
    const id = crypto.randomUUID();
    setAdded(id);
    setOpen(id, true);
    const saved = await task(id);
    if (!saved.ok) toast.failed(saved, `${withParticle(noun, '을/를')} 추가하지 못했어요.`);
  }

  // queue: the row's save queue, so a save still waiting never writes after the delete.
  async function remove<R>({ id, name, ...removing }: Pick<Removal<R>, 'noun' | 'task' | 'queue' | 'restore'> & { id: string; name: string }) {
    if (await removal({ ...removing, name: () => name })) setOpen(id, false);
  }

  return { added, opening, add, remove };
}

export type RowEdits = ReturnType<typeof useRowEdits>;

type OpenRowProps = {
  ref?: Ref<HTMLButtonElement>;
  title: string;
  description?: Marked;
  tone?: 'muted';
  tagTone?: 'accent' | 'faint';
  note?: string;
  tag: string | null;
  open: boolean | undefined;
  onOpen: (open: boolean) => void;
  opening: Ref<FragmentInstance> | undefined;
  // While the list's rows are picked (useSelection), whether this one is: it stays shut, and a press picks it.
  picked?: boolean;
  onPick?: () => void;
  children: ReactNode;
};

export function OpenRow({ ref, title, description, tone, note, tag, tagTone, open, onOpen, opening, picked, onPick, children }: OpenRowProps) {
  const picking = picked !== undefined;
  return (
    <ListItem
      ref={ref}
      title={title}
      description={description}
      tone={tone}
      note={note}
      trailing={tag && <Tag tone={tagTone}>{tag}</Tag>}
      selected={picked}
      expanded={picking ? undefined : open}
      onClick={picking ? onPick : () => onOpen(!open)}
      detail={open && !picking && <Stack gap="group"><Fragment ref={opening}>{children}</Fragment></Stack>}
    />
  );
}

// An open row's foot: its save state and its delete. children: tools before the save state, such as moves.
export function RowFoot({ noun, words, onRemove, children }: { noun: string; words: string | undefined; onRemove: () => void; children?: ReactNode }) {
  return (
    <Row kind="spread">
      <Row kind="toolbar">
        {children}
        <Text variant="note">{words}</Text>
      </Row>
      <Button variant="danger" size="sm" onClick={onRemove}>
        {`이 ${noun} 삭제`}
      </Button>
    </Row>
  );
}
