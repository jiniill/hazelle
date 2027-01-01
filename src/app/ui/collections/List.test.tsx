import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { List, ListItem } from './List';

it('draws a checkbox on every tree row while several are picked, and the ✓ alone elsewhere', () => {
  const draw = (tree: boolean, selected?: boolean) => renderToStaticMarkup(<List label="목록" tree={tree}><ListItem title="인물" selected={selected} onClick={() => {}} /></List>);
  expect(draw(true)).not.toContain('type="checkbox"');
  expect(draw(true, false)).toContain('type="checkbox"');
  expect(draw(true, true)).toMatch(/type="checkbox"[^>]*checked/);
  expect(draw(false, true)).not.toContain('type="checkbox"');
});
