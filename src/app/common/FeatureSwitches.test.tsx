import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { appliesTo } from './TaskPrompt';
import { featureHolds, FeatureSwitches } from './FeatureSwitches';

const store = { get: () => ({ value: { features: { translate: true, memory: false } } }) };
vi.mock('../session', () => ({ useStore: () => store, useSettings: () => ({}), useLibrary: () => null, usePrompts: () => [] }));
vi.mock('../toast', () => ({ useToast: () => ({}) }));
vi.mock('../ui/overlays/Menu', async (original) => ({
  ...await original<typeof import('../ui/overlays/Menu')>(),
  Menu: ({ trigger }: { trigger: () => ReactNode }) => trigger(),
}));
vi.mock('../ui/overlays/Hint', () => ({ Hint: () => null }));

it('uses the same short scope names on feature sections and task menus', () => {
  const section = (owner: Parameters<typeof FeatureSwitches>[0]['owner']) =>
    renderToStaticMarkup(<FeatureSwitches owner={owner} own={{ translate: true }} onChange={async () => ({ ok: true })} />);
  expect(appliesTo(null)).toBe('공용');
  expect(appliesTo({ name: '미라' })).toBe('이 캐릭터');
  expect(section({ kind: 'character' })).toContain('>이 캐릭터<');
  expect(section({ kind: 'chat', chat: { character: null } })).toContain('>이 채팅<');
});

it('labels feature choices and inherited values as availability', () => {
  const owner = { kind: 'prompt' } as const;
  const render = (translate?: boolean) => renderToStaticMarkup(<FeatureSwitches owner={owner} own={{ translate }} onChange={async () => ({ ok: true })} />);
  expect(render()).toContain('공용 사용 (쓰기)');
  expect(render()).toContain('공용 사용 (숨기기)');
  expect(render(true)).toContain('>쓰기<');
  expect(render(false)).toContain('>숨기기<');
  expect(featureHolds(store as never, owner, { translate: true })).toBe('번역 쓰기');
});
