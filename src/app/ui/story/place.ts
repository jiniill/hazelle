import { MESSAGE } from './readingRail';
import { inStories } from './Story';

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
