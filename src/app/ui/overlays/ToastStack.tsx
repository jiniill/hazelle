import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type Key, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { classNames } from '../foundation/classNames';
import { leaves, useLeaves } from '../foundation/leave';
import { useWide } from '../foundation/media';
import { tokenPx } from '../foundation/tokenPx';
import { Tight } from './Toast';
import styles from './ToastStack.module.css';

type Props = {
  // Newest first. Only the first is drawn: the others are counted on its corner, and each comes up as the one before it
  // leaves, so pointing at the stack never spreads it over what stands above. onClose: a finger sliding the notice
  // sideways puts it away.
  items: { key: Key; toast: ReactNode; onClose?: () => void }[];
  // How many more wait their turn, counted with the ones behind.
  waiting: number;
  // Held while a mouse is over the notice or the focus is in it: the notices' time stopped. The caller keeps it, since
  // the time it stops outlives the stack.
  held: boolean;
  onHold: (held: boolean) => void;
  // What the stack stands by while it is on screen: the chat's composer with the cards over it, such as a bot's
  // question. Past its end where the floor's parent leaves a notice's room there, by what was just pressed; else above
  // it, so it hides none of its buttons.
  floor: HTMLElement | null;
};

export function ToastStack({ items, waiting, held, onHold, floor }: Props) {
  const holding = useHold(held, onHold);
  // The stack goes with its last notice, and leaves with it.
  const leaving = useLeaves(holding.ref);
  const wide = useWide();
  const stands = useFloor(holding.ref, floor, items.length > 0);
  if (items.length === 0) return null;
  // Away from where the stack stands: down from the bottom, or up past the header on a phone with no floor.
  const away = wide || stands ? 1 : -1;
  const { key, toast, onClose } = items[0]!;
  const behind = items.length - 1 + waiting;
  return (
    <div className={classNames(styles.stack, stands && styles[stands])} {...holding} ref={leaving}>
      <div key={key} ref={leaves} className={classNames(styles.item, away === 1 ? styles.rises : styles.drops)}>
        <Swiped away={away} onClose={onClose}>
          <Tight.Provider value={stands === 'above'}>{toast}</Tight.Provider>
          {behind > 0 && <span className={styles.behind}>+{behind}</span>}
        </Swiped>
      </div>
    </div>
  );
}

// Where the stack stands by its floor. The floor's place is written past React, so the stack follows the composer frame
// by frame as it folds or a card comes and goes.
function useFloor(stack: RefObject<HTMLDivElement | null>, floor: HTMLElement | null, shown: boolean): 'above' | 'beside' | null {
  const [stands, setStands] = useState<'above' | 'beside' | null>(null);
  useLayoutEffect(() => {
    const element = stack.current;
    if (!element) return;
    // Not in the cleanup: the stack keeps its place while it leaves.
    if (!floor) return setStands(null);
    const room = floor.parentElement!;
    const measure = () => {
      const { top, right, height } = floor.getBoundingClientRect();
      // Suspense hides the chat, composer and all, while the next screen loads: then the stack stands at the bottom.
      if (!height) return setStands(null);
      element.style.setProperty('--floor-top', `${top}px`);
      element.style.setProperty('--floor-end', `${right}px`);
      // A notice's width with the gaps on both sides (ToastStack.module.css).
      const needs = tokenPx('--toast-width') + tokenPx('--space-16') + tokenPx('--space-24');
      setStands(room.getBoundingClientRect().right - right >= needs ? 'beside' : 'above');
    };
    measure();
    // The parent too: a panel opening beside the chat moves the floor without resizing it.
    const observer = new ResizeObserver(measure);
    observer.observe(floor);
    observer.observe(room);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [stack, floor, shown]);
  return stands;
}

export function useHold(held: boolean, hold: (held: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const pointed = useRef(false);
  const focused = () => ref.current?.contains(document.activeElement) ?? false;
  // Recheck focus/hover after render: removed focused notices emit no React blur,
  // and removing the last hovered notice emits no pointerleave.
  useEffect(() => {
    if (!ref.current) pointed.current = false;
    if (held && !pointed.current && !focused()) hold(false);
  });
  return {
    ref,
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      pointed.current = true;
      hold(true);
    },
    onPointerLeave: (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      pointed.current = false;
      hold(focused());
    },
    onFocus: () => hold(true),
    onBlur: (event: FocusEvent) => event.currentTarget.contains(event.relatedTarget) || hold(pointed.current),
  };
}

// Past this a finger's move is a slide, not a press: 되돌리기 under it is not pressed. A move inside a long notice's
// words scrolls them instead (Toast's pan-y).
const SLIDE = 8;

type Shift = { axis: 'x' | 'y'; by: number };

// A finger slides a notice sideways, or away (1 down, -1 up), to put it away; a mouse's drag is left to selecting text,
// and its notices have a ×.
function Swiped({ away, onClose, children }: { away: 1 | -1; onClose?: () => void; children: ReactNode }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [shift, setShift] = useState<Shift | null>(null);
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (onClose && event.pointerType !== 'mouse') start.current = { x: event.clientX, y: event.clientY };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const x = event.clientX - start.current.x;
    const y = event.clientY - start.current.y;
    if (shift) return setShift({ axis: shift.axis, by: shift.axis === 'x' ? x : Math.sign(y) === away ? y : 0 });
    const axis = Math.abs(x) > Math.abs(y) ? 'x' : 'y';
    if (Math.max(Math.abs(x), Math.abs(y)) <= SLIDE) return;
    if (axis === 'y' && Math.sign(y) !== away) return void (start.current = null);
    event.currentTarget.setPointerCapture(event.pointerId);
    setShift({ axis, by: axis === 'x' ? x : y });
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    start.current = null;
    const room = shift?.axis === 'x' ? event.currentTarget.offsetWidth / 3 : event.currentTarget.offsetHeight / 2;
    if (shift && Math.abs(shift.by) > room) onClose!();
    else setShift(null);
  };
  return (
    <div
      className={shift === null ? styles.swiped : `${styles.swiped} ${styles.sliding}`}
      style={shift === null ? undefined : ({ '--shift': shift.axis === 'x' ? `${shift.by}px 0` : `0 ${shift.by}px` } as CSSProperties)}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => ((start.current = null), setShift(null))}
    >
      <div className={styles.front}>{children}</div>
    </div>
  );
}
