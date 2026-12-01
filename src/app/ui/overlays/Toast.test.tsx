import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Tight, Toast } from './Toast';

const draw = (toast: ReactNode, tight = false) => renderToStaticMarkup(<Tight.Provider value={tight}>{toast}</Tight.Provider>);

it('draws a speaker\'s newest words with the count of them all, the two before them folded over the line and the rest counted', () => {
  const before = ['하나', '둘', '셋', '넷'].map((message) => ({ message, times: 1 }));
  const drawn = draw(<Toast from={{ name: '미라', face: null }} message="다섯" before={before} tone="plain" life={4000} paused={false} />);
  expect(drawn).toContain('이전 알림이 2개 더 있어요');
  expect(drawn).not.toContain('둘');
  expect(drawn.indexOf('셋')).toBeLessThan(drawn.indexOf('넷'));
  expect(drawn.indexOf('넷')).toBeLessThan(drawn.indexOf('다섯'));
  expect(drawn).toContain('>5<');
  expect(drawn).toContain('펼치기');
});

it('keeps a notice over the composer to its line, the detail behind 펼치기, and leaves one elsewhere whole', () => {
  const toast = <Toast message="저장하지 못했어요" detail="연결을 확인해 주세요" tone="warn" life={7000} paused={false} />;
  expect(draw(toast, true)).toContain('펼치기');
  expect(draw(toast)).not.toContain('펼치기');
  expect(draw(toast)).toContain('연결을 확인해 주세요');
});
