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

it('keeps the selection words separate from a wrapping group of actions', () => {
  const bar = renderToStaticMarkup(<SelectionBar label="채팅을 선택해 주세요"><button>취소</button><button>삭제</button></SelectionBar>);
  expect(bar).toMatch(/<span>채팅을 선택해 주세요<\/span><div[^>]*><button>취소<\/button><button>삭제<\/button><\/div>/);
});
