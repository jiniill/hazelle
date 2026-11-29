import { PlaceMark, type PlaceKind } from '../feedback/PlaceMark';
import styles from './PlaceTiles.module.css';

// One place picked from a few, each a tile of its drawing over its words, such as where a plugin shows.
export function PlaceTiles<T extends PlaceKind>({ label, options, value, onChange }: { label: string; options: readonly { value: T; label: string }[]; value: T | null; onChange: (value: T) => void }) {
  return (
    <div className={styles.tiles} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={option.value === value} className={styles.tile} onClick={() => onChange(option.value)}>
          <PlaceMark place={option.value} />
          <span className={styles.label}>{option.label}</span>
        </button>
      ))}
    </div>
  );
}
