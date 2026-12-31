import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { useAside } from '../controls/Composer';
import { ThemeContext } from '../foundation/theme';
import { THEMES } from '../themes';
import { ChatBar, ChatTitle } from './ChatFrame';

const title = <ChatTitle name="미라" description="여관" onClick={vi.fn()} expanded={false} onRename={vi.fn()} />;

it('gives search the row including back and actions only on a narrow header', () => {
  const draw = (stacked: boolean, search?: string) => renderToStaticMarkup(<ChatBar stacked={stacked} back={{ label: '뒤로', onClick: vi.fn() }} title={title} actions="토글" search={search} />);
  expect(draw(true, '검색')).toMatch(/>검색</);
  expect(draw(true, '검색')).not.toMatch(/뒤로|미라|토글/);
  expect(draw(false, '검색')).toMatch(/뒤로.*검색.*토글/);
  expect(draw(true)).toMatch(/뒤로.*미라.*토글/);
});

it('keeps the model beside the prompt on the second line even for a tray composer', () => {
  function Choices() {
    return useAside() ? '프롬프트' : '프롬프트 모델';
  }
  const draw = (stacked: boolean) => renderToStaticMarkup(<ThemeContext value={THEMES.claude}><ChatBar stacked={stacked} title={title} choices={<Choices />} actions="토글" /></ThemeContext>);
  expect(draw(true)).toContain('프롬프트 모델');
  expect(draw(false)).not.toContain('모델');
});

it('combines the title into one character button, or plain text without a character, only when stacked', () => {
  const draw = (stacked: boolean, heading = title) => renderToStaticMarkup(<ChatBar stacked={stacked} title={heading} actions={null} />);
  expect(draw(true).match(/<button/g)).toHaveLength(1);
  expect(draw(true)).toMatch(/aria-expanded="false".*미라.*여관.*<\/button>/);
  expect(draw(true, <ChatTitle name="캐릭터 없이" description="여관" onRename={vi.fn()} />)).not.toContain('<button');
  expect(draw(false).match(/<button/g)).toHaveLength(2);
});
