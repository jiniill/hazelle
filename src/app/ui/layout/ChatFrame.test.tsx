import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ThemeContext } from '../foundation/theme';
import { THEMES } from '../themes';
import { ChatBar, ChatTitle } from './ChatFrame';

const opener = { ref: { current: null }, popup: 'menu' as const, expanded: false, onClick: vi.fn() };
const title = <ChatTitle name="미라" description="여관" face={<i>얼굴</i>} setup={{ names: ['아르곤', '기본'], opener }} onClick={vi.fn()} expanded={false} onRename={vi.fn()} />;

it('gives search the row including back and actions only on a narrow header', () => {
  const draw = (narrow: boolean, search?: string) => renderToStaticMarkup(<ChatBar narrow={narrow} back={{ label: '뒤로', onClick: vi.fn() }} title={title} actions="토글" search={search} />);
  expect(draw(true, '검색')).toMatch(/>검색</);
  expect(draw(true, '검색')).not.toMatch(/뒤로|미라|토글/);
  expect(draw(false, '검색')).toMatch(/뒤로.*검색.*토글/);
  expect(draw(true)).toMatch(/뒤로.*미라.*토글/);
});

it('opens what the chat talks with by its words and the character by the face, only where the header is narrow', () => {
  const draw = (narrow: boolean, theme = THEMES.base) => renderToStaticMarkup(<ThemeContext value={theme}><ChatBar narrow={narrow} title={title} actions={null} /></ThemeContext>);
  expect(draw(true)).toMatch(/<button[^>]*aria-label="미라".*얼굴.*<button[^>]*aria-label="여관 · 미라 · 아르곤 · 기본".*>미라<.*>아르곤<.*>기본</);
  expect(draw(true)).not.toContain('>여관<');
  expect(draw(true, THEMES.slack)).toMatch(/>여관<.*>아르곤<.*>기본</);
  expect(draw(false)).not.toContain('아르곤');
  expect(draw(false)).toContain('>여관<');
});

it('combines a title with no setup into one character button, or plain text without a character, only when narrow', () => {
  const draw = (narrow: boolean, heading = <ChatTitle name="미라" description="여관" onClick={vi.fn()} expanded={false} onRename={vi.fn()} />) => renderToStaticMarkup(<ChatBar narrow={narrow} title={heading} actions={null} />);
  expect(draw(true).match(/<button/g)).toHaveLength(1);
  expect(draw(true)).toMatch(/aria-expanded="false".*미라.*여관.*<\/button>/);
  expect(draw(true, <ChatTitle name="캐릭터 없이" description="여관" onRename={vi.fn()} />)).not.toContain('<button');
  expect(draw(false).match(/<button/g)).toHaveLength(2);
});
