import { useLayoutEffect, type RefObject } from 'react';
import { tokenPx } from '../foundation/tokenPx';

// Named in StoryMessage.module.css, as data-reading.
export const MESSAGE = 'data-story-message';
const READING = 'data-reading';
export const RAIL = 'data-rail';
// Not one view: a message a little taller than the screen kept a rail up nearly all the time (user, 2026-10-14).
const LONG = 2;

// Mark the middle-crossing message only when >=LONG view heights. Measure between header/composer,
// then bound rail length by sticky top → message end/composer; give it the share read above the composer.
// Off, no message is marked, so none draws its rail.
export function useReadingRail(scrollRef: RefObject<HTMLElement | null>, footerRef: RefObject<HTMLElement | null>, on: boolean) {
  useLayoutEffect(() => {
    if (!on) return;
    const scroll = scrollRef.current!;
    const footer = footerRef.current!;
    let marked: HTMLElement | null = null;
    let frame = 0;
    const place = () => {
      frame = 0;
      const gap = tokenPx('--space-16', scroll);
      const top = scroll.getBoundingClientRect().top + tokenPx('--header-height', scroll);
      const bottom = footer.getBoundingClientRect().top;
      const middle = (top + bottom) / 2;
      let reading: HTMLElement | null = null;
      let box: DOMRect | null = null;
      for (const message of scroll.querySelectorAll<HTMLElement>(`[${MESSAGE}]`)) {
        box = message.getBoundingClientRect();
        if (box.top <= middle && box.bottom >= middle) {
          reading = message;
          break;
        }
      }
      if (reading && box!.height < (bottom - top) * LONG) reading = null;
      if (reading !== marked) {
        marked?.removeAttribute(READING);
        reading?.setAttribute(READING, '');
        marked = reading;
      }
      if (!reading) return;
      // On the rail, which alone reads them: on the message, each frame's values would restyle its whole story.
      const rail = reading.querySelector<HTMLElement>(`[${RAIL}]`)!;
      const share = Math.min(1, Math.max(0, (bottom - box!.top) / box!.height));
      rail.style.setProperty('--reading-length', `${Math.min(box!.bottom, bottom - gap) - Math.max(rail.getBoundingClientRect().top, top + gap)}px`);
      rail.style.setProperty('--reading-share', String(share));
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(place);
    };
    scroll.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(scroll);
    observer.observe(scroll.firstElementChild!);
    observer.observe(footer);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scroll.removeEventListener('scroll', schedule);
      marked?.removeAttribute(READING);
    };
  }, [scrollRef, footerRef, on]);
}
