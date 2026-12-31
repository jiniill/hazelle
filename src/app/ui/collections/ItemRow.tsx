import { Hash } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { CheckMark, Icon, StarMark } from '../foundation/Icon';
import { useShape, type Shapes } from '../foundation/theme';
import { Item } from './Item';
import { RowControl, type RowMenu } from './RowControl';
import styles from './ItemRow.module.css';

type Props = {
  avatar?: ReactNode;
  title: string;
  time: string;
  activity?: string;
  dot?: string;
  // Its star's name while it is starred, drawn before the time.
  starred?: string;
  preview: string;
  current?: boolean;
  // One of a pick of several; absent while not picking.
  selected?: boolean;
  // Beside the row, outside its button: a fold of the rows hung under it.
  control?: ReactNode;
  // The row can be dragged onto a folder row, carrying this key.
  drag?: string;
  menu?: RowMenu;
  // A dragged row's key, let go over this one.
  onDropCard?: (key: string) => void;
  // Where the row goes, which makes it a link (Press).
  href?: string;
  // event: its modifier keys pick several (Ctrl, Shift) where the list offers it.
  onClick: (event: MouseEvent<HTMLElement>) => void;
};

const pick = (current: boolean, selected?: boolean) => ({
  current: selected === undefined && current,
  pressed: selected,
  trailing: selected && <CheckMark />,
});

const ending = (starred: string | undefined, activity: string | undefined, rest: ReactNode) => (
  <>
    {starred !== undefined && <StarMark label={starred} />}
    {activity ? <span className={styles.activity}>{activity}</span> : rest}
  </>
);

export function ItemRow({ avatar, title, time, activity, dot, starred, preview, current = false, selected, control, drag, menu, onDropCard, href, onClick }: Props) {
  return (
    <RowControl control={control} drag={drag} onDropCard={onDropCard} menu={menu}>
      <Item
        density="regular"
        scheme="side"
        leading={avatar}
        title={title}
        dot={dot}
        meta={ending(starred, activity, time)}
        preview={preview}
        {...pick(current, selected)}
        href={href}
        onClick={onClick}
      />
    </RowControl>
  );
}

// sought: a search listed it, by its name or by what was said. place: where it is kept, said while a search lists chats
// out of their folders. face: whose chat it is, for a list that leads each row with it.
type ChatProps = Omit<Props, 'avatar'> & { sought: boolean; place?: string; face: ReactNode };

// A chat in its character's list, the region a theme's list shape draws. cards: its name and when, over a line of what
// was said. channels: its name alone after a #; when it was written is left out, and what was said shows only under a
// row a search found, which it may be what matched, with where the chat is kept at the row's end. titles: a channel
// with nothing before its name. people: a card led by the face.
const kept = (place: string | undefined, preview: string) => (place ? `${place} · ${preview}` : preview);
const line =
  (leading?: ReactNode) =>
  ({ title, activity, dot, starred, preview, sought, place, current = false, selected, control, drag, menu, onDropCard, href, onClick }: ChatProps) => (
    <RowControl control={control} drag={drag} onDropCard={onDropCard} menu={menu}>
      <Item
        density="compact"
        scheme="side"
        leading={leading}
        title={<span className={styles.line}>{title}</span>}
        dot={dot}
        meta={ending(starred, activity, place)}
        preview={sought ? <span className={styles.line}>{preview}</span> : undefined}
        {...pick(current, selected)}
        href={href}
        onClick={onClick}
      />
    </RowControl>
  );
const CHAT_ROWS: Record<Shapes['list'], (props: ChatProps) => ReactNode> = {
  cards: ({ place, preview, ...row }) => <ItemRow {...row} preview={kept(place, preview)} />,
  people: ({ place, preview, face, ...row }) => <ItemRow {...row} avatar={face} preview={kept(place, preview)} />,
  titles: line(),
  channels: line(<Icon icon={Hash} size="sm" />),
};

export function ChatRow(props: ChatProps) {
  return CHAT_ROWS[useShape('list')](props);
}
