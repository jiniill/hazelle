import { ChevronDown, ChevronRight } from 'lucide-react';
import type { MouseEvent, ReactNode, Ref } from 'react';
import { DotMark, Icon } from '../foundation/Icon';
import { Press } from '../foundation/Press';
import styles from './Item.module.css';
import { classNames } from '../foundation/classNames';

type Props = {
  ref?: Ref<HTMLButtonElement>;
  density: 'tree' | 'chip' | 'compact' | 'regular' | 'tall';
  scheme: 'side' | 'list' | 'tab';
  leading?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  dot?: string;
  preview?: ReactNode;
  trailing?: ReactNode;
  // Words in trailing move under the title when they do not fit beside it, so the title keeps its width.
  trailingWraps?: boolean;
  // 'page': the item open beside its list (ListDetail).
  current?: boolean | 'page';
  pressed?: boolean;
  expanded?: boolean;
  role?: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox';
  checked?: boolean;
  tone?: 'plain' | 'muted' | 'warn';
  disabled?: boolean;
  // With onClick the whole row is one button, so trailing must not hold a control then; with href too, one link.
  href?: string;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
};

// Visual current/pressed state must derive from ARIA so it cannot disagree with accessibility state.
export function Item({ ref, density, scheme, leading, title, meta, dot, preview, trailing, trailingWraps = false, current, pressed, expanded, role, checked, tone = 'plain', disabled, href, onClick }: Props) {
  const branch = expanded !== undefined;
  const line = density === 'tall' && meta === undefined && preview === undefined;
  const classes = classNames(styles.item, styles[density], styles[scheme], !!dot && styles.marked, line && styles.line, onClick && styles.pressable, branch && styles.branch, tone !== 'plain' && styles[tone]);
  const clip = density === 'regular' || density === 'tree';
  const titleClass = classNames(styles.title, density === 'regular' && styles.rowTitle, (density === 'tall' || density === 'tree') && styles.tallTitle, clip && styles.clip);
  const previewClass = density === 'compact' ? styles.sub : clip ? `${styles.preview} ${styles.clip}` : density === 'tall' ? styles.tallPreview : styles.preview;
  // meta and preview are drawn even when empty: an empty time still keeps its gap beside the title.
  const text = (
    <span className={styles.text}>
      <span className={styles.head}>
        <span className={titleClass}>{title}</span>
        {(meta !== undefined || dot) && <span className={styles.meta}>{meta}{dot && <DotMark label={dot} />}</span>}
      </span>
      {preview !== undefined && <span className={previewClass}>{preview}</span>}
    </span>
  );
  const content = (
    <>
      {branch && <Icon icon={expanded ? ChevronDown : ChevronRight} size="sm" />}
      {leading}
      {trailingWraps ? (
        <span className={styles.wraps}>
          {text}
          {trailing}
        </span>
      ) : (
        <>
          {text}
          {trailing}
        </>
      )}
    </>
  );
  if (!onClick) return <div className={classes}>{content}</div>;
  return (
    <Press ref={ref} href={href} className={classes} role={role} aria-checked={checked} aria-current={current || undefined} aria-pressed={pressed} aria-expanded={expanded} disabled={disabled} onClick={onClick}>
      {content}
    </Press>
  );
}
