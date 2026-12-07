import type { ReactNode } from 'react';
import styles from './Timeline.module.css';

export function Timeline({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className={styles.timeline} aria-label={label}>
      {children}
    </ul>
  );
}

type Props = {
  // muted: a thing over, its mark filled.
  tone?: 'plain' | 'muted';
  // Over the words: when and where it happened, as quiet words and tags.
  head?: ReactNode;
  // Under the words: where it stands, as links and quiet words.
  foot?: ReactNode;
  children: ReactNode;
};

export function TimelineItem({ tone = 'plain', head, foot, children }: Props) {
  return (
    <li className={tone === 'muted' ? `${styles.item} ${styles.muted}` : styles.item}>
      <span className={styles.mark} aria-hidden />
      {head && <div className={styles.head}>{head}</div>}
      <div className={styles.words}>{children}</div>
      {foot && <div className={styles.foot}>{foot}</div>}
    </li>
  );
}
