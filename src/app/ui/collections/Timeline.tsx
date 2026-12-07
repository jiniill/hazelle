import type { ReactNode } from 'react';
import { classNames } from '../foundation/classNames';
import styles from './Timeline.module.css';

export function Timeline({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className={styles.timeline} aria-label={label}>
      {children}
    </ul>
  );
}

type Props = {
  // muted: a thing over, its mark filled. selected: one picked of them, its mark in the accent.
  tone?: 'plain' | 'muted';
  selected?: boolean;
  control?: ReactNode;
  // Under the words: where and when it stands, as links and quiet words, and one act at the line's end.
  foot?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
};

export function TimelineItem({ tone = 'plain', selected = false, control, foot, action, children }: Props) {
  return (
    <li className={classNames(styles.item, tone === 'muted' && styles.muted, selected && styles.selected)}>
      <span className={styles.mark} aria-hidden />
      <div className={styles.head}>
        <div className={styles.words}>{children}</div>
        {control && <span className={styles.control}>{control}</span>}
      </div>
      {(foot || action) && (
        <div className={styles.foot}>
          <span className={styles.notes}>{foot}</span>
          {action && <span className={styles.action}>{action}</span>}
        </div>
      )}
    </li>
  );
}
