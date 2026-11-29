import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Icon } from '../foundation/Icon';
import styles from './ActionCard.module.css';
import { classNames } from '../foundation/classNames';

type Props = {
  tone?: 'plain' | 'accent';
  size?: 'md' | 'sm';
  icon: LucideIcon;
  title: string;
  description: string;
  onClick: () => void;
  // A second, lesser act of the same choice, under its words; the card's own press stays the whole card.
  act?: ReactNode;
};

export function ActionCard({ tone = 'plain', size = 'md', icon, title, description, onClick, act }: Props) {
  const look = classNames(styles.card, tone === 'accent' && styles.accent, size === 'sm' && styles.sm);
  const words = (
    <>
      <span className={styles.icon}>
        <Icon icon={icon} />
      </span>
      <span className={styles.title}>{title}</span>
      <span className={styles.description}>{description}</span>
    </>
  );
  if (!act) {
    return (
      <button type="button" className={classNames(look, styles.words)} onClick={onClick}>
        {words}
      </button>
    );
  }
  return (
    <div className={classNames(look, styles.split)}>
      <button type="button" className={classNames(styles.open, styles.words)} onClick={onClick}>
        {words}
      </button>
      <div className={styles.act}>{act}</div>
    </div>
  );
}
