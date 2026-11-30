import { Image, MessageSquareDot, MessageSquareMore, NotebookText, PanelRight, Radio, TextCursorInput, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { classNames } from '../foundation/classNames';
import { Icon } from '../foundation/Icon';
import styles from './PlaceMark.module.css';

// Where a plugin shows in the app, as the names its owner gives them (contracts/plugins PLUGIN_PLACES).
export type PlaceKind = 'badge' | 'menu' | 'composer' | 'illustration' | 'memory' | 'page' | 'background';

// The faces' tint each place takes: its drawing's, and its words' as a Tag.
export const PLACE_HUE: Record<PlaceKind, 1 | 2 | 3 | 4 | 5> = { badge: 4, menu: 4, composer: 3, illustration: 5, memory: 1, background: 1, page: 2 };
const HUES = { 1: styles.hue1, 2: styles.hue2, 3: styles.hue3, 4: styles.hue4, 5: styles.hue5 };
const GLYPH: Record<PlaceKind, LucideIcon> = { badge: MessageSquareDot, menu: MessageSquareMore, composer: TextCursorInput, illustration: Image, memory: NotebookText, page: PanelRight, background: Radio };

const quiet = (x: number, y: number, width: number) => <rect className={styles.quiet} x={x} y={y} width={width} height="6" rx="3" />;
const composer = <rect className={styles.line} x="12" y="44" width="72" height="11" rx="5.5" strokeWidth="1.5" />;
// A message's two lines over the composer, which every place but one is drawn on.
const chat = (
  <>
    {quiet(12, 12, 40)}
    {quiet(12, 23, 28)}
    {composer}
  </>
);

// The chat screen in small with the one place lit: what stands in that place is the plugin's.
const DRAWN: Record<PlaceKind, ReactNode> = {
  badge: (
    <>
      {chat}
      <rect className={styles.lit} x="56" y="12" width="18" height="6" rx="3" />
    </>
  ),
  menu: (
    <>
      {chat}
      {[66, 73, 80].map((x) => (
        <circle key={x} className={styles.lit} cx={x} cy="15" r="2.4" />
      ))}
    </>
  ),
  composer: (
    <>
      {chat}
      <rect className={styles.lit} x="70" y="46.5" width="11" height="6" rx="3" />
    </>
  ),
  illustration: (
    <>
      {quiet(12, 10, 40)}
      <rect className={styles.wash} x="12" y="20" width="46" height="20" rx="3" />
      <circle className={styles.lit} cx="22" cy="27" r="3" />
      <path className={styles.lit} d="M14 38l10-8 7 5 9-9 16 12z" />
      {composer}
    </>
  ),
  memory: (
    <>
      {chat}
      {[12, 19, 26].map((y) => (
        <rect key={y} className={styles.lit} x="64" y={y} width="20" height="4" rx="2" />
      ))}
    </>
  ),
  page: (
    <>
      {quiet(12, 12, 34)}
      {quiet(12, 23, 24)}
      <rect className={styles.line} x="12" y="44" width="42" height="11" rx="5.5" strokeWidth="1.5" />
      <rect className={styles.lit} x="62" y="9" width="24" height="46" rx="4" />
    </>
  ),
  background: (
    <>
      {chat}
      <path className={styles.out} d="M62 20h18m-6-6l6 6-6 6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
};

// face: the drawing, filling the width it is given, as a card's face. mark: the drawing beside a plugin page's name.
// emblem: the place's glyph on its tint, a square as wide as it is given, before a row's words. dot: the hue alone,
// before a filter's words.
export function PlaceMark({ place, size = 'face' }: { place: PlaceKind; size?: 'face' | 'mark' | 'emblem' | 'dot' }) {
  return (
    <span className={classNames(styles.place, HUES[PLACE_HUE[place]], size !== 'face' && styles[size])} aria-hidden>
      {size === 'emblem' && <Icon icon={GLYPH[place]} />}
      {(size === 'face' || size === 'mark') && (
        <svg className={styles.drawing} viewBox="0 0 96 64">
          {DRAWN[place]}
        </svg>
      )}
    </span>
  );
}
