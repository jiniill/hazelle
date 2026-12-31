import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { probeRoot } from '../ui/probe';
import type { Route } from '../shell/routes';
import { SettingsScope, useSettingsScope, ScopePicker } from './SettingsScope';

const place = vi.hoisted(() => ({ route: { kind: 'features', here: true } as Route }));
vi.mock('../shell/router', () => ({ useAddress: () => place, navigate: (route: Route) => { place.route = route; } }));
vi.mock('../session', () => ({
  useStored: () => null, useSettings: () => ({}), useChatSummary: () => null,
  useCaptured: (read: () => unknown) => read(),
}));
vi.mock('../common/NewChat', () => ({ useFreshChat: () => ({ character: null }) }));
vi.mock('../common/useChatSettings', () => ({ useChatSettings: () => ({ chat: { title: 'A' } }) }));
vi.mock('../../runtime/tasks/overview', () => ({
  overviewOf: (_: unknown, chat: unknown) => ({
    allowed: { memory: true }, sources: { memory: 'settings' },
    tasks: [{ feature: 'memory', block: true, runs: {}, apart: chat && 'chat', on: !chat }],
  }),
}));
let pick: (value: string) => void;
vi.mock('../ui', () => ({ ChoiceGroup: ({ onChange }: { onChange: typeof pick }) => { pick = onChange; return null; } }));

it('holds the chosen scope through other pages, shows overrides on shared rows and resets on reopen', () => {
  const root = probeRoot();
  let shown!: ReturnType<typeof useSettingsScope>;
  function Read() {
    shown = useSettingsScope();
    return <ScopePicker route={{ kind: 'features' }} />;
  }
  const visit = (route: Route) => {
    place.route = route;
    act(() => root.render(<SettingsScope><Read /></SettingsScope>));
  };
  try {
    visit({ kind: 'features', here: true });
    expect(shown.current?.chat.title).toBe('A');
    visit({ kind: 'display' });
    visit({ kind: 'features', ...shown.scope });
    expect(shown.current?.chat.title).toBe('A');
    visit({ kind: 'feature', feature: 'memory' });
    expect(shown.current).toBeNull();
    visit({ kind: 'features', ...shown.scope });
    expect(shown.current).not.toBeNull();
    act(() => pick('shared'));
    expect(shown.current).toBeNull();
    expect(shown.override('memory')).toBe('이 채팅 · 기록 안 함');
    act(() => pick('chat'));
    visit({ kind: 'account', section: null });
    visit({ kind: 'setup', ...shown.scope });
    expect(shown.current).not.toBeNull();
    act(() => root.render(null));
    visit({ kind: 'features' });
    expect(shown.current).toBeNull();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
