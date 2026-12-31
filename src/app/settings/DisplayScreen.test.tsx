import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { DISPLAY_DEFAULT } from '../common/reading';
import { DisplayScreen } from './DisplayScreen';

vi.mock('../toast', () => ({ useToast: () => ({}) }));
vi.mock('../session', () => ({ useStore: () => ({}), useSettings: () => ({}) }));
vi.mock('../display', () => ({ useDisplay: () => ({
  reading: { font: 'serif', size: 16, leading: 'normal', width: 'normal', reply: 'follow' },
  display: DISPLAY_DEFAULT, presets: [], unread: 0,
}) }));
vi.mock('../ui/overlays/Menu', async (original) => ({ ...await original<typeof import('../ui/overlays/Menu')>(), Menu: () => null }));
vi.mock('../ui/overlays/Hint', () => ({ Hint: () => null }));
vi.mock('../ui', async (original) => ({ ...await original<typeof import('../ui')>(), useWide: () => false, ReadingPreview: () => null }));

it('puts text settings first under the preview on phones', () => {
  const html = renderToStaticMarkup(<DisplayScreen back={null} />);
  expect(html).toMatch(/미리보기.*글꼴.*글자 크기.*줄 간격.*프리셋.*>색<.*>이미지</s);
});
