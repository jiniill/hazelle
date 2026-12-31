import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ReadingDialog } from './ChatReading';

vi.mock('../toast', () => ({ useToast: () => ({}) }));
vi.mock('../session', () => ({ useStore: () => ({}) }));
vi.mock('../display', () => ({ useDisplay: () => ({
  reading: { font: 'serif', size: 16, leading: 'normal', width: 'normal', reply: 'follow' },
  display: { glide: true, glidePace: 'normal' }, presets: [], find: (id: string) => id,
}) }));
vi.mock('../ui/overlays/Menu', async (original) => ({ ...await original<typeof import('../ui/overlays/Menu')>(), Menu: () => null }));
vi.mock('../ui/overlays/Hint', () => ({ Hint: () => null }));
vi.mock('../ui', async (original) => ({ ...await original<typeof import('../ui')>(), Dialog: ({ children }: { children: ReactNode }) => children }));

it('marks device choices and switches the preset tag when a character holds it', () => {
  const read = (look?: string) => renderToStaticMarkup(<ReadingDialog character={{ id: 'a', look }} onClose={() => {}} />).replace(/<[^>]*>/g, '');
  const text = read();
  for (const row of ['프리셋', '이미지 가리기', '글꼴', '글자 크기', '줄 간격', '읽기 폭', '응답 수신 시', '자동으로 천천히 내려가기', '내려가는 속도']) expect(text).toContain(row + '이 기기');
  expect(text).toContain('이 기기기본값으로 되돌리기');
  expect(read('held')).toContain('프리셋이 캐릭터');
  expect(read('held')).not.toContain('글꼴');
});
