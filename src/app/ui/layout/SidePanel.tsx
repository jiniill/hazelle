import { Maximize2, Minimize2, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from '../controls/IconButton';
import { classNames } from '../foundation/classNames';
import { useLeaves } from '../foundation/leave';
import { usePanelCovers, useWide } from '../foundation/media';
import { useFocusTrap, useLayer } from '../overlays/layers';
import { NavBar, type NavBarProps } from './NavBar';
import styles from './SidePanel.module.css';

// page resets scroll; expandable preserves the underlying page, and onExpand says whether the panel stands expanded
// over it (never where it covers the page); fill delegates scrolling to its child.
type Props = { title: string; description?: string; nav?: NavBarProps; page?: string; actions?: ReactNode; footer?: ReactNode; sheet?: boolean; expandable?: boolean; onExpand?: (expanded: boolean) => void; fill?: boolean; onClose: () => void; children: ReactNode };

// A key aimed at a side panel or a dialog rather than the page under it: focus in one or, with focus nowhere, the pointer
// over a panel.
export function aimedAtPanel({ target }: KeyboardEvent): boolean {
  return target instanceof Element && target !== document.body ? !!target.closest('[data-side-panel], [role="dialog"]') : !!document.querySelector('[data-side-panel]:hover');
}

// The foot of the panel that stands over the page, covering it or expanded. What the page shows by its composer and the
// reader must not miss (a plugin's question, asked from the very panel that hides it) is drawn there instead.
let foot: HTMLElement | null = null;
const watching = new Set<() => void>();
const stand = (element: HTMLElement | null) => {
  foot = element;
  for (const told of watching) told();
};
const watch = (told: () => void) => {
  watching.add(told);
  return () => void watching.delete(told);
};

// Its children in place, or at that foot while a panel stands over the page.
export function OverPanel({ children }: { children: ReactNode }) {
  const over = useSyncExternalStore(watch, () => foot);
  return over ? createPortal(children, over) : children;
}

// Overlay panels close on outside/Esc; beside panels leave Esc to page actions such as stop reply (user, 2026-10-02).
export function SidePanel({ title, description, nav, page, actions, footer, sheet = false, expandable = false, onExpand, fill = false, onClose, children }: Props) {
  const covers = usePanelCovers();
  // The sheet's shape is a narrow screen's (SidePanel.module.css); wider, a covering panel still comes from its edge.
  const rises = !useWide() && sheet;
  const [expanded, setExpanded] = useState(false);
  const widens = expandable && !covers;
  const wide = widens && expanded;
  useLayoutEffect(() => {
    onExpand?.(wide);
  }, [onExpand, wide]);
  const over = covers || wide;
  const footRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = footRef.current;
    if (!element) return;
    stand(element);
    return () => {
      if (foot === element) stand(null);
    };
  }, [over]);
  const body = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const leaving = useLeaves(panel);
  const latest = useRef(onClose);
  latest.current = onClose;
  useLayer(covers, {
    // A toast lies over the page too and is no part of it.
    outside: (target) => !panel.current?.contains(target) && !(target instanceof Element ? target : target.parentElement)?.closest('[role="status"], [role="alert"]'),
    // Close after click only if still the same panel: opener/another-panel actions may already replace it.
    // Drags have no click and must not leave a stale pending outside press.
    close: (refocus) => {
      if (refocus) return onClose();
      const done = () => panel.current && latest.current();
      document.addEventListener('click', done, { once: true });
      document.addEventListener('pointerdown', () => document.removeEventListener('click', done), { once: true });
    },
    takesBack: true,
  });
  // Covering, its head's back is a step of its own: the browser's back leaves the open part, not the panel. Named by
  // where it goes, which differs between one level and the next where a title may not (a character's part and a script
  // in it share the character's name).
  useLayer(covers && nav?.onBack !== undefined, { outside: () => false, close: () => nav?.onBack?.(), takesBack: true, step: nav?.backLabel });
  // Covering, it holds the focus from itself; beside, the page keeps it.
  const trap = useFocusTrap(panel, covers);
  useLayoutEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [page]);
  return (
    <aside ref={covers ? leaving : panel} className={classNames(styles.panel, wide && styles.expanded, covers ? (rises ? styles.sheet : styles.covers) : styles.beside)} aria-label={title} data-side-panel tabIndex={covers ? -1 : undefined} data-autofocus={covers || undefined} onKeyDown={trap}>
      <div className={styles.head}>
        {nav ? (
          <NavBar {...nav} line />
        ) : (
          <div className={styles.titles}>
            <h2 className={styles.title}>{title}</h2>
            {description && <p className={styles.subtitle}>{description}</p>}
          </div>
        )}
        {actions}
        {widens && <IconButton icon={expanded ? Minimize2 : Maximize2} label={expanded ? '좁게 보기' : '넓게 보기'} size="sm" onClick={() => setExpanded(!expanded)} />}
        <IconButton icon={X} label={`${title} 닫기`} size="sm" onClick={onClose} />
      </div>
      <div ref={body} className={fill ? `${styles.body} ${styles.fill}` : styles.body}>
        {children}
      </div>
      {footer && <div className={styles.footer}>{footer}</div>}
      {over && <div ref={footRef} className={styles.foot} />}
    </aside>
  );
}
