import { createContext, useContext, type ReactNode } from 'react';
import { PlaceMark, type PlaceKind } from '../feedback/PlaceMark';
import { classNames } from '../foundation/classNames';
import { Tag } from '../foundation/Tag';
import styles from './PluginCard.module.css';

// cards: the whole list, two across where they fit. rows: a ranked few, numbered. tiles: a few newest, each a large
// face over its words.
type Kind = 'cards' | 'rows' | 'tiles';
const Shelf = createContext<Kind>('cards');

export function PluginShelf({ label, kind = 'cards', children }: { label: string; kind?: Kind; children: ReactNode }) {
  const List = kind === 'rows' ? 'ol' : 'ul';
  return (
    <List className={classNames(styles.shelf, styles[kind])} aria-label={label}>
      <Shelf value={kind}>{children}</Shelf>
    </List>
  );
}

type Props = {
  name: string;
  line: string;
  // Where it shows: its words stand over the name, and its drawing is the face of a plugin with no picture.
  place: PlaceKind;
  placeLabel: string;
  picture?: string | null;
  // The uses it asks for, as Tags.
  tags?: ReactNode;
  author: string;
  // The mark of the operator's own, by the author.
  official?: string;
  // Quiet figures after the author: how many took it (a PostStat), when it last published.
  stat?: ReactNode;
  when?: string;
  // 받기 or 업데이트, or what stands for a plugin already held; pressed without opening the card.
  act: ReactNode;
  // None: a card shown as a sample, which opens nothing.
  onClick?: () => void;
};

export function PluginCard({ name, line, place, placeLabel, picture, tags, author, official, stat, when, act, onClick }: Props) {
  const kind = useContext(Shelf);
  const row = kind === 'rows';
  const byline = (
    <span className={styles.byline}>
      <span className={styles.author}>{author}</span>
      {official && <Tag tone="accent">{official}</Tag>}
      {stat}
      {when && <span>{when}</span>}
    </span>
  );
  return (
    <li className={styles.card}>
      <div className={styles.face}>{picture ? <img className={styles.picture} src={picture} alt="" /> : <PlaceMark place={place} />}</div>
      <div className={styles.words}>
        {!row && <span className={classNames(styles.where, styles[place])}>{placeLabel}</span>}
        <h3 className={row ? styles.rowName : styles.name}>
          {/* The name's button covers the whole card (::after); the act stands above it. */}
          {onClick ? (
            <button type="button" className={styles.open} onClick={onClick}>
              {name}
            </button>
          ) : (
            name
          )}
        </h3>
        <p className={row ? styles.rowLine : styles.line}>{line}</p>
        {row && byline}
      </div>
      <div className={styles.act}>{act}</div>
      {!row && (
        <div className={styles.foot}>
          {tags && <span className={styles.tags}>{tags}</span>}
          {byline}
        </div>
      )}
    </li>
  );
}
