import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ThemeContext } from '../foundation/theme';
import { THEMES } from '../themes';
import { ChatBar, ChatTitle } from './ChatFrame';

const title = <ChatTitle name="미라" description="여관" model="아르곤" onClick={vi.fn()} expanded={false} onRename={vi.fn()} />;

it('gives search the row including back and actions only on a narrow header', () => {
  const draw = (narrow: boolean, search?: string) => renderToStaticMarkup(<ChatBar narrow={narrow} back={{ label: '뒤로', onClick: vi.fn() }} title={title} actions="토글" search={search} />);
  expect(draw(true, '검색')).toMatch(/>검색</);
  expect(draw(true, '검색')).not.toMatch(/뒤로|미라|토글/);
  expect(draw(false, '검색')).toMatch(/뒤로.*검색.*토글/);
  expect(draw(true)).toMatch(/뒤로.*미라.*토글/);
});

it('gives the quiet line to the model only where the header is narrow, still naming the chat to a screen reader', () => {
  const draw = (narrow: boolean, theme = THEMES.base) => renderToStaticMarkup(<ThemeContext value={theme}><ChatBar narrow={narrow} title={title} actions={null} /></ThemeContext>);
  expect(draw(true)).toMatch(/aria-label="여관 · 미라 · 아르곤".*>미라<.*>아르곤</);
  expect(draw(true)).not.toContain('>여관<');
  expect(draw(true, THEMES.slack)).toMatch(/>여관<.*>아르곤</);
  expect(draw(false)).not.toContain('아르곤');
  expect(draw(false)).toContain('>여관<');
});

it('combines the title into one character button, or plain text without a character, only when narrow', () => {
  const draw = (narrow: boolean, heading = title) => renderToStaticMarkup(<ChatBar narrow={narrow} title={heading} actions={null} />);
  expect(draw(true).match(/<button/g)).toHaveLength(1);
  expect(draw(true)).toMatch(/aria-expanded="false".*여관.*미라.*<\/button>/);
  expect(draw(true, <ChatTitle name="캐릭터 없이" description="여관" onRename={vi.fn()} />)).not.toContain('<button');
  expect(draw(false).match(/<button/g)).toHaveLength(2);
});
