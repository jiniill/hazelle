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

it('states device scope once and marks only a held character preset', () => {
  const read = (look?: string) => renderToStaticMarkup(<ReadingDialog character={{ id: 'a', look }} onClose={() => {}} />);
  const local = read();
  expect(local.match(/>이 기기</g)).toHaveLength(1);
  expect(local).toMatch(/>이 기기<.*>프리셋</);
  expect(local).not.toContain('>이 캐릭터<');
  expect(local).toContain('>글꼴<');
  const held = read('held');
  expect(held).toMatch(/>이 기기<.*>프리셋<.*>이 캐릭터</);
  expect(held).not.toContain('>글꼴<');
});
