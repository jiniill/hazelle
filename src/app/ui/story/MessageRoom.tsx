import { ChevronDown, ChevronUp, Puzzle } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { IconButton } from '../controls/IconButton';
import { Icon } from '../foundation/Icon';
import { ROOM } from './place';
import styles from './MessageRoom.module.css';

type Props = {
  // The plugin's name on the line over the room.
  name: string;
  // Who keeps the room: the layer laid over the story finds it by this name (roomPlaces).
  owner: string;
  // As asked, in CSS px; no taller than a pinned 상태창, past which the room cuts what it holds.
  height: number;
  // Folded keeps the name line alone.
  folded: boolean;
  labels: { open: string; close: string };
  onFold: (folded: boolean) => void;
  // What the app itself draws in the room, if anything; a layer laid over it draws there otherwise.
  children?: ReactNode;
};

// A plugin's room under a message's words: a line with its name and a fold, and under it the room.
export function MessageRoom({ name, owner, height, folded, labels, onFold, children }: Props) {
  return (
    <section className={styles.room} aria-label={name}>
      <div className={styles.head}>
        <Icon icon={Puzzle} size="sm" />
        <span className={styles.name}>{name}</span>
        <IconButton icon={folded ? ChevronDown : ChevronUp} size="xs" label={folded ? labels.open : labels.close} expanded={!folded} onClick={() => onFold(!folded)} />
      </div>
      {!folded && <div className={styles.space} style={{ '--room-height': `${height}px` } as CSSProperties} {...{ [ROOM]: owner }}>{children}</div>}
    </section>
  );
}
