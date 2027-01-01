import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { List, ListItem } from './List';

it('marks a picked tree row by its checkbox alone, and a row elsewhere by its fill and ✓', () => {
  const draw = (tree: boolean, selected?: boolean) => renderToStaticMarkup(<List label="목록" tree={tree}><ListItem title="인물" selected={selected} onClick={() => {}} /></List>);
  expect(draw(true)).not.toContain('type="checkbox"');
  expect(draw(true, false)).toContain('type="checkbox"');
  expect(draw(true, true)).toMatch(/type="checkbox"[^>]*checked/);
  expect(draw(true, true)).not.toContain('aria-pressed');
  expect(draw(false, true)).not.toContain('type="checkbox"');
  expect(draw(false, true)).toContain('aria-pressed="true"');
});
