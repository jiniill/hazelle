import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TAB_STOPS } from '../overlays/layers';
import { RowMemoryContext, type RowMemory } from './row-memory';
import { RowSizes } from './viewport-size';
import styles from './Viewport.module.css';
import { tokenPx } from '../foundation/tokenPx';

type Props = {
  keys: readonly string[];
  children: (index: number) => ReactNode;
  variant?: 'story' | 'list' | 'items' | 'rail' | 'grid';
  list?: string;
  // When it changes, a current row out of the list's view is brought into it.
  current?: string;
  keep?: readonly string[];
  seek?: Seek | null;
  // Tab past a row's last control mounts the next row and focuses its first; false leaves Tab to the browser.
  traverse?: boolean;
};

// lands: where the row lands in the view. top: its top at the scroller's scroll-padding-top, which a header floating
// over it sets; bottom: its end at its scroll-padding-bottom, which a composer floating over it sets.
export type Seek = { key: string; revision: number; lands: 'center' | 'top' | 'bottom' };

// Sent from the root once a row's new height is in place, before the scroll events of that frame: a follower that waits
// for its own resize observer would read the old bottom from them.
export const ROWS_RESIZED = 'rowsresized';
const rowsResized = (element: HTMLElement) => element.dispatchEvent(new Event(ROWS_RESIZED, { bubbles: true }));

// The scroller's view between what floats over its ends (its scroll padding), in client px.
export function viewLines(frame: HTMLElement) {
  const box = frame.getBoundingClientRect();
  const padding = scrollPadding(frame);
  return { top: box.top + padding.top, bottom: box.bottom - padding.bottom };
}

// auto, the scroller's default, is no padding. --scroll-covered-top is what stays stuck at the scroller's top, under
// what floats over it: scroll padding cannot hold it, since the browser would then scroll to bring the stuck thing's
// own controls out from under it when one takes the focus.
function scrollPadding(frame: HTMLElement) {
  const style = getComputedStyle(frame);
  return { top: (parseFloat(style.scrollPaddingTop) || 0) + (parseFloat(style.getPropertyValue('--scroll-covered-top')) || 0), bottom: parseFloat(style.scrollPaddingBottom) || 0 };
}

// The mounted row across y (client px), or the first below it where y falls between rows; above and below are how far
// its top and end are from y. Rows around the view are always mounted.
export function rowAt(frame: HTMLElement, y: number): { key: string; above: number; below: number } | null {
  for (const row of frame.querySelectorAll<HTMLElement>(`.${styles.row}`)) {
    const box = row.getBoundingClientRect();
    if (box.bottom > y) return { key: row.dataset.key!, above: y - box.top, below: box.bottom - y };
  }
  return null;
}

// Reuse the feature's scroller/follow policy; null means the page itself scrolls.
export function scrollAncestor(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement;
  while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement;
  return parent;
}

export function Viewport({ keys: given, children, variant = 'list', list, keep = [], seek, current, traverse = true }: Props) {
  const stable = useRef(given);
  if (given !== stable.current && (given.length !== stable.current.length || given.some((key, index) => key !== stable.current[index]))) stable.current = given;
  const keys = stable.current;
  const [initial] = useState(() => new Set(keys));
  const opened = useRef(false);
  const reveal = useMemo<Seek | null>(() => current ? { key: current, revision: 0, lands: 'center' } : null, [current]);
  const target = seek ?? reveal;
  const keyboard = useRef<{ key: string; back: boolean } | null>(null);
  const root = useRef<HTMLDivElement & HTMLUListElement>(null);
  const cache = useRef(new Map<string, { height: number; memory: RowMemory }>());
  const [widthRevision, setWidthRevision] = useState(0);
  const [estimate, setEstimate] = useState(1);
  // As last read, past React: a scroll draws again only when the rows to mount change.
  const view = useRef({ top: 0, height: 0 });
  const [focused, setFocused] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const sizes = useMemo(() => {
    const next = new RowSizes(keys.length, estimate);
    keys.forEach((key, index) => {
      const row = cache.current.get(key);
      if (row?.height) next.set(index, row.height);
    });
    return next;
  }, [keys, estimate, widthRevision]);
  const scroll = useRef<HTMLElement | null>(null);
  const anchor = useRef<{ index: number; inside: number } | null>(null);
  const jump = useRef<Props['seek']>(null);
  // Anchor until reader input; correct upstream row heights, and this row's height when anchored by its end.
  const held = useRef<{ key: string; end: boolean } | null>(null);
  // Keep enough room below a top seek to hold its row even with short following content.
  // Measure from row top to root end so upstream resizes remain independent.
  const room = useRef<{ key: string; below: number } | null>(null);
  const rootHeight = () => {
    const index = room.current ? keys.indexOf(room.current.key) : -1;
    return Math.max(sizes.offset(keys.length), index < 0 ? 0 : sizes.offset(index) + room.current!.below);
  };
  // Remeasure after-row space (e.g. composer unfolding): shrinkage clamps the held row and cannot self-correct.
  const fit = useRef<(seek?: boolean) => void>(() => {});
  fit.current = (seek = false) => {
    const frame = scroll.current;
    const element = root.current;
    const index = room.current ? keys.indexOf(room.current.key) : -1;
    if (!frame || !element || index < 0) return;
    const line = scrollPadding(frame).top;
    const offset = offsetIn(element, frame);
    const end = frame.scrollHeight - offset - element.offsetHeight;
    room.current!.below = frameHeight(frame) - line - end;
    // Before the scroll, which the old height would clamp.
    element.style.height = `${rootHeight()}px`;
    // After the seek, only up to the line: a scroll past it is the view sent down from outside, such as to follow the reply.
    const at = offset + sizes.offset(index) - line;
    if (seek || (held.current?.key === room.current!.key && frame.scrollTop < at)) frame.scrollTop = at;
  };
  const drawn = useRef({ from: 0, through: 0 });
  const reading = useRef<Reading | null>(null);
  const update = useRef<() => void>(() => {});
  const active = useRef(sizes);
  active.current = sizes;

  const rows = useMemo(() => rowMeasurements(measure), [sizes]);
  const adjustment = useRef<{ scrolled: number; by: number } | null>(null);

  function correct() {
    const frame = scroll.current;
    const change = adjustment.current;
    if (!frame || !change) return;
    adjustment.current = null;
    // Apply to the original position once the scroll range has changed, so a clamp is never counted twice.
    if (change.by) frame.scrollTop = change.scrolled + change.by;
    reading.current = across(root.current!, frame);
    if (!anchor.current) rowsResized(root.current!);
  }

  useLayoutEffect(() => {
    // A resize observer must leave the ancestor's height to React, or it starts another resize in its own delivery.
    correct();
    // Newly mounted rows must already have their heights when this commit seeks or follows the end.
    rows.read();
    if (adjustment.current) {
      root.current!.style.height = `${rootHeight()}px`;
      correct();
    }
  });

  useLayoutEffect(() => {
    const element = root.current!;
    const parent = scrollAncestor(element);
    const frame = parent ?? document.scrollingElement as HTMLElement;
    scroll.current = frame;
    const events = parent ? frame : window;
    let width = element.clientWidth;
    const read = () => {
      reading.current = across(element, frame);
      view.current = { top: frame.scrollTop - offsetIn(element, frame), height: frameHeight(frame) };
      const [from, through] = around(active.current, view.current);
      if (from !== drawn.current.from || through !== drawn.current.through) redraw((n) => n + 1);
    };
    update.current = read;
    setEstimate(tokenPx('--viewport-estimate', element));
    const observer = new ResizeObserver(() => {
      if (width !== element.clientWidth) {
        const offset = offsetIn(element, frame);
        const top = frame.scrollTop - offset;
        const index = active.current.at(Math.max(0, top));
        anchor.current = { index, inside: top - active.current.offset(index) };
        width = element.clientWidth;
        cache.current.forEach((row) => { row.height = 0; });
        setWidthRevision((revision) => revision + 1);
      }
      fit.current();
      read();
    });
    observer.observe(element);
    observer.observe(frame);
    if (element.parentElement !== frame) observer.observe(element.parentElement!, { box: 'border-box' });
    events.addEventListener('scroll', read, { passive: true });
    window.addEventListener('resize', read);
    const moved = () => { held.current = null; opened.current = true; };
    for (const type of MOVES) events.addEventListener(type, moved, { passive: true });
    read();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', read);
      events.removeEventListener('scroll', read);
      for (const type of MOVES) events.removeEventListener(type, moved);
      scroll.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (focused && !root.current?.contains(document.activeElement)) setFocused(null);
  });

  useLayoutEffect(() => {
    const live = new Set(keys);
    for (const key of cache.current.keys()) if (!live.has(key)) cache.current.delete(key);
  }, [keys]);

  useLayoutEffect(() => {
    const frame = scroll.current;
    const element = root.current;
    if (!frame || !element || estimate === 1) return;
    if (anchor.current) {
      const { index, inside } = anchor.current;
      const offset = offsetIn(element, frame);
      frame.scrollTop = offset + sizes.offset(Math.min(index, keys.length)) + inside;
      anchor.current = null;
      // The follower gets the last word after a width change restores the reading position.
      rowsResized(element);
    }
    if (target && (jump.current !== target || !view.current.height)) {
      const index = keys.indexOf(target.key);
      if (index >= 0) {
        const offset = offsetIn(element, frame);
        const top = offset + sizes.offset(index);
        const bottom = offset + sizes.offset(index + 1);
        if (seek || top < frame.scrollTop || bottom > frame.scrollTop + frameHeight(frame)) {
          held.current = { key: target.key, end: target.lands === 'bottom' };
          if (target.lands === 'top') {
            room.current = { key: target.key, below: 0 };
            fit.current(true);
          } else if (target.lands === 'bottom') frame.scrollTop = bottom - frameHeight(frame) + scrollPadding(frame).bottom;
          else frame.scrollTop = (top + bottom) / 2 - frameHeight(frame) / 2;
          opened.current = true;
        }
      }
    }
    jump.current = target;
    update.current();
  }, [sizes, estimate, seek, target]);

  const [from, through] = around(sizes, view.current);
  drawn.current = { from, through };
  const indexes = new Set<number>();
  for (let i = from; i <= through && i < keys.length; i++) indexes.add(i);
  for (const key of [...keep, ...(focused ? [focused] : [])]) {
    const index = keys.indexOf(key);
    if (index >= 0) indexes.add(index);
  }
  if (target && jump.current !== target) {
    const index = keys.indexOf(target.key);
    if (index >= 0) indexes.add(index);
  }

  useLayoutEffect(() => {
    const pending = keyboard.current;
    if (!pending) return;
    const row = [...root.current!.children].find((node) => (node as HTMLElement).dataset.key === pending.key);
    const controls = row?.querySelectorAll<HTMLElement>(TAB_STOPS);
    const control = controls?.[pending.back ? controls.length - 1 : 0];
    if (control) { keyboard.current = null; control.focus(); }
  });

  function measure(heights: Height[]) {
    if (active.current !== sizes) return;
    // Every change is relative to the same view, including rows above a paragraph that itself moved.
    const changes = heights.flatMap(({ index, height }) => {
      const key = keys[index]!;
      const row = cache.current.get(key)!;
      if (Math.abs(row.height - height) < 0.5) return [];
      row.height = height;
      return [{ index, key, height, start: sizes.offset(index), end: sizes.offset(index + 1) }];
    });
    if (!changes.length) return;
    const frame = scroll.current;
    const scrolled = frame?.scrollTop ?? 0;
    const top = frame ? scrolled - offsetIn(root.current!, frame) : 0;
    const anchor = held.current === null ? -1 : keys.indexOf(held.current.key);
    let correction = 0;
    for (const { index, key, height, start, end } of changes) {
      const delta = sizes.set(index, height);
      if (anchor >= 0 ? index < anchor || (index === anchor && held.current!.end) : end <= top) {
        correction += delta;
      } else if (anchor < 0 && start < top && reading.current?.row.dataset.key === key) {
        // Redrawing replaces nodes; recover the reading position by its element path.
        const crossed = reading.current;
        const read = crossed.element.isConnected ? crossed.element : at(crossed.row, crossed.path);
        if (read) correction += inside({ row: crossed.row, element: read }) - crossed.inside;
      }
    }
    if (frame) adjustment.current = { scrolled, by: correction };
    redraw((n) => n + 1);
  }

  const Root = list === undefined ? 'div' : 'ul';
  return <Root ref={root} className={`${styles.viewport} ${styles[variant]}`} style={{ height: rootHeight() }} aria-label={list}>
    {[...indexes].sort((a, b) => a - b).map((index) => {
      const key = keys[index]!;
      let row = cache.current.get(key);
      if (!row) cache.current.set(key, row = { height: 0, memory: { visited: initial.has(key), state: new Map() } });
      if (!opened.current) row.memory.visited = false;
      return <Measured key={key} item={list !== undefined} offset={sizes.offset(index)} last={index === keys.length - 1} memory={row.memory}
        index={index} observe={rows.observe}
        rowKey={key} onTab={(back) => {
          if (!traverse) return false;
          const next = keys[index + (back ? -1 : 1)];
          if (!next) return false;
          keyboard.current = { key: next, back };
          setFocused(next);
          return true;
        }} onFocus={() => setFocused(key)} onBlur={() => setFocused(null)}>{children}</Measured>;
    })}
  </Root>;
}

type Height = { index: number; height: number };

// One observer per window. Measure newly mounted rows together once their children have laid out.
function rowMeasurements(measure: (heights: Height[]) => void) {
  const mounted = new Map<Element, number>();
  const mounting = new Map<HTMLElement, number>();
  let observer: ResizeObserver | undefined;
  return {
    observe(index: number, element: HTMLElement) {
      mounting.set(element, index);
      mounted.set(element, index);
      observer ??= new ResizeObserver((entries) => {
        measure(entries.flatMap(({ target, borderBoxSize }) => {
          const index = mounted.get(target);
          return index === undefined ? [] : [{ index, height: borderBoxSize[0]!.blockSize }];
        }));
      });
      observer.observe(element, { box: 'border-box' });
      return () => {
        observer!.unobserve(element);
        mounted.delete(element);
        mounting.delete(element);
      };
    },
    read() {
      if (!mounting.size) return;
      const heights = [...mounting].map(([element, index]) => ({ index, height: element.getBoundingClientRect().height }));
      mounting.clear();
      measure(heights);
    },
  };
}

function Measured({ item, offset, last, memory, index, observe, onFocus, onBlur, rowKey, onTab, children }: {
  item: boolean; rowKey: string; onTab: (back: boolean) => boolean;
  offset: number; last: boolean; memory: RowMemory;
  index: number; observe: (index: number, element: HTMLElement) => () => void;
  onFocus: () => void; onBlur: () => void; children: Props['children'];
}) {
  const ref = useRef<HTMLDivElement & HTMLLIElement>(null);
  const Row = item ? 'li' : 'div';
  const content = useMemo(() => children(index), [children, index]);
  useLayoutEffect(() => {
    memory.visited = true;
    return observe(index, ref.current!);
  }, [memory, index, observe]);
  return <RowMemoryContext value={memory}><Row ref={ref} className={`${styles.row} ${last ? styles.last : ''}`}
    data-key={rowKey} onKeyDown={(event) => {
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      const controls = event.currentTarget.querySelectorAll<HTMLElement>(TAB_STOPS);
      if (event.target === controls[event.shiftKey ? 0 : controls.length - 1] && onTab(event.shiftKey)) event.preventDefault();
    }} style={{ top: offset }} onFocusCapture={onFocus}
    onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) onBlur(); }}>{content}</Row></RowMemoryContext>;
}

// inside is row-relative, independent of scroll corrections; path is child indices from the row, across shadow roots.
type Reading = { row: HTMLElement; element: Element; path: number[]; inside: number };
const inside = ({ row, element }: Pick<Reading, 'row' | 'element'>) => element.getBoundingClientRect().top - row.getBoundingClientRect().top;
const childrenOf = (parent: Element) => [...(parent.shadowRoot ?? parent).children];
const at = (row: Element, path: number[]) => path.reduce<Element | undefined>((parent, index) => parent && childrenOf(parent)[index], row) ?? null;

// Track the first in-flow element crossing the view top, including shadow roots.
// Skip decorations that span the whole message, including the column with its reading rail.
function across(root: HTMLElement, frame: HTMLElement): Reading | null {
  const line = frame === document.scrollingElement ? 0 : frame.getBoundingClientRect().top;
  const below = (element: Element) => element.getBoundingClientRect().bottom > line;
  const reaching = (parent: Element) => childrenOf(parent).findIndex((child) => !child.hasAttribute('data-viewport-aside') && below(child) && !/absolute|fixed/.test(getComputedStyle(child).position));
  const row = [...root.children].find(below) as HTMLElement | undefined;
  if (!row || row.getBoundingClientRect().top >= line) return null;
  let element: Element = row;
  const path: number[] = [];
  for (let index = reaching(element); index !== -1; ) {
    element = childrenOf(element)[index]!;
    path.push(index);
    index = element.getBoundingClientRect().top < line ? reaching(element) : -1;
  }
  return { row, element, path, inside: inside({ row, element }) };
}

// The rows mounted around a view: one view above it and two below.
const around = (sizes: RowSizes, { top, height }: { top: number; height: number }) => [sizes.at(Math.max(0, top - height)), sizes.at(Math.max(0, top + height * 2))] as const;

const MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
function frameHeight(frame: HTMLElement) { return frame === document.scrollingElement ? window.innerHeight : frame.clientHeight; }
function offsetIn(element: HTMLElement, frame: HTMLElement) {
  return element.getBoundingClientRect().top - (frame === document.scrollingElement ? 0 : frame.getBoundingClientRect().top) + frame.scrollTop;
}
