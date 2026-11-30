import { createContext, useContext, type ReactNode } from 'react';
import { PLACE_HUE, PlaceMark, type PlaceKind } from '../feedback/PlaceMark';
import { classNames } from '../foundation/classNames';
import { Tag } from '../foundation/Tag';
import styles from './PluginCard.module.css';

// list: the whole list on one surface, a row each, what it is and does read before its picture. rows: a ranked few,
// numbered. tiles: a few newest, each a large face over its words.
type Kind = 'list' | 'rows' | 'tiles';
// A face's width over its height, as PluginCard.module.css and Gallery.module.css draw one: what a picture is cut to
// so that all of it shows there.
export const PLUGIN_FACE_SHAPE = 3 / 2;
const Shelf = createContext<Kind>('list');

export function PluginShelf({ label, kind = 'list', children }: { label: string; kind?: Kind; children: ReactNode }) {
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
  // Where it shows: its words stand by the name in the place's hue, and its drawing is the face of a plugin with no picture.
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
  const list = kind === 'list';
  const where = <Tag hue={PLACE_HUE[place]}>{placeLabel}</Tag>;
  const mark = official && <Tag tone="accent">{official}</Tag>;
  const title = (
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
  );
  const foot = (
    <div className={styles.foot}>
      {!row && tags && <span className={styles.tags}>{tags}</span>}
      <span className={styles.byline}>
        <span className={styles.author}>{author}</span>
        {!list && mark}
        {stat}
        {when && <span>{when}</span>}
      </span>
    </div>
  );
  return (
    <li className={styles.card}>
      {list && (
        <div className={styles.emblem}>
          <PlaceMark place={place} size="emblem" />
        </div>
      )}
      <div className={styles.face}>{picture ? <img className={styles.picture} src={picture} alt="" /> : <PlaceMark place={place} />}</div>
      <div className={styles.words}>
        {kind === 'tiles' && <span className={styles.head}>{where}</span>}
        {list ? (
          <div className={styles.head}>
            {title}
            {where}
            {mark}
          </div>
        ) : (
          title
        )}
        <p className={row ? styles.rowLine : styles.line}>{line}</p>
        {kind !== 'tiles' && foot}
      </div>
      <div className={styles.act}>{act}</div>
      {kind === 'tiles' && foot}
    </li>
  );
}
