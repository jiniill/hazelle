import { viewLines } from '../collections/Viewport';
import { MESSAGE } from './readingRail';
import { inStories } from './Story';

// Named on a plugin's room under a message (MessageRoom), by its owner, and on a message's foot (StoryMessage).
export const ROOM = 'data-message-room';
export const FOOT = 'data-message-foot';

type Box = [number, number, number, number];
const boxOf = (element: Element): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return [left, top, right, bottom];
};

// Where the frame's footer, the composer, lies over the foot of the scroller, in the window: as tall as the frame says
// it is (ChatFrame's --footer-height, which the scroller inherits).
export function footPlace(scroll: HTMLElement): Box {
  const [left, , right, bottom] = boxOf(scroll);
  return [left, bottom - (parseFloat(getComputedStyle(scroll).getPropertyValue('--footer-height')) || 0), right, bottom];
}

// An owner's rooms drawn now, in the window: each whole, under its message by id, and the part of it in the story's
// view (shown), between what floats over the scroller's ends and above its message's foot, which may be stuck over
// it; null where none of it is.
export function roomPlaces(scroll: HTMLElement, owner: string): { message: string; box: Box; shown: Box | null }[] {
  const view = viewLines(scroll);
  return [...scroll.querySelectorAll(`[${ROOM}="${CSS.escape(owner)}"]`)].map((room) => {
    const row = room.closest(`[${MESSAGE}]`)!;
    const box = boxOf(room);
    const foot = row.querySelector(`[${FOOT}]`)!.getBoundingClientRect().top;
    return { message: row.getAttribute(MESSAGE)!, box, shown: between(box, view.top, Math.min(view.bottom, foot)) };
  });
}

// The part of a box between two lines, null where none of it is.
export function between([left, top, right, bottom]: Box, from: number, to: number): Box | null {
  const shown: Box = [left, Math.max(top, from), right, Math.min(bottom, to)];
  return shown[3] > shown[1] ? shown : null;
}

// Where the chat's screen is drawn, in the window: the scroller itself, the message of an id, or inside it the nth of
// the of nodes of its stories a selector finds. null: the message is not drawn now, or its stories hold another number
// of such nodes than of, so which one is meant cannot be told.
export function storyPlace(scroll: HTMLElement, message?: string, inside?: { selector: string; nth: number; of: number }): Box | null {
  if (message === undefined) return boxOf(scroll);
  const row = scroll.querySelector(`[${MESSAGE}="${CSS.escape(message)}"]`);
  if (!row) return null;
  if (!inside) return boxOf(row);
  const found = inStories(row, inside.selector);
  return found.length === inside.of ? boxOf(found[inside.nth]!) : null;
}
