import { Bookmark, Languages, Pin, Settings, Square, SquareCheck, Star, ZoomIn } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { IconButton } from './IconButton';

it('fills only solid toggle symbols and keeps the check readable while selecting', () => {
  const draw = (icon: typeof Star, pressed = true) => renderToStaticMarkup(<IconButton icon={icon} label="선택" pressed={pressed} onClick={vi.fn()} />);
  for (const icon of [Star, Bookmark, Pin, Square]) {
    expect(draw(icon)).toContain('fill="currentColor"');
    expect(draw(icon, false)).toContain('fill="none"');
  }
  for (const icon of [SquareCheck, Languages, Settings, ZoomIn]) {
    expect(draw(icon)).toContain('aria-pressed="true"');
    expect(draw(icon)).toContain('fill="none"');
  }
});
