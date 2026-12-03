import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import css from './MessageRoom.module.css?raw';
import { MessageRoom } from './MessageRoom';
import { ROOM } from './place';

const LABELS = { open: '펼치기', close: '접기' };

test("a plugin's room stands under its name line, folds to that line alone, and is cut at a pinned 상태창's height", () => {
  const room = (folded: boolean) => renderToStaticMarkup(<MessageRoom name="메이드" owner="maid" height={120} folded={folded} labels={LABELS} onFold={() => {}} />);
  const open = room(false);
  expect(open.indexOf('메이드')).toBeLessThan(open.indexOf(`${ROOM}="maid"`));
  expect(open).toContain('--room-height:120px');
  expect(open).toContain('aria-label="접기"');
  const folded = room(true);
  expect(folded).toContain('메이드');
  expect(folded).not.toContain(ROOM);
  expect(folded).toContain('aria-label="펼치기"');
  expect(css).toMatch(/max-height: var\(--story-pinned-most\);\s*overflow: hidden/);
});
