import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { BASE, ThemeContext } from '../foundation/theme';
import { SelectionBar } from './CardGrid';
import { ChatRow } from './ItemRow';

it.each(['cards', 'channels', 'titles', 'people'] as const)('distinguishes picked %s from the open chat', (list) => {
  const row = (selected?: boolean) => renderToStaticMarkup(
    <ThemeContext value={{ ...BASE, shapes: { ...BASE.shapes, list } }}>
      <ChatRow current selected={selected} title="봄" time="" preview="" sought={false} face={null} onClick={() => {}} />
    </ThemeContext>,
  );
  expect(row()).toContain('aria-current="true"');
  expect(row(false)).not.toContain('aria-current');
  expect(row(false)).not.toContain('lucide-check');
  expect(row(true)).toContain('aria-pressed="true"');
  expect(row(true)).toContain('lucide-check');
});

it('keeps the selection words and what changes the count apart from a wrapping group of actions', () => {
  const bar = renderToStaticMarkup(<SelectionBar label="0개 선택됨" beside={<button>모두 선택</button>}><button>취소</button><button>삭제</button></SelectionBar>);
  expect(bar).toMatch(/<span>0개 선택됨<\/span><button>모두 선택<\/button><\/div><div[^>]*><button>취소<\/button><button>삭제<\/button><\/div>/);
});
