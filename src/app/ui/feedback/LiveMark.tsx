import { classNames } from '../foundation/classNames';
import styles from './LiveMark.module.css';

// A sound playing: three bars in the accent rising and falling, still and muted while it is held.
export function LiveMark({ still = false }: { still?: boolean }) {
  return (
    <span className={classNames(styles.mark, still && styles.still)} aria-hidden>
      <span className={styles.bar} />
      <span className={styles.bar} />
      <span className={styles.bar} />
    </span>
  );
}
