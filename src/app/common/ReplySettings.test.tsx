import { act, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { Overview } from '../../runtime/tasks/overview';
import { probeRoot } from '../ui/probe';
import { ReplySettings, replyOverrides, type ChatTarget } from './ReplySettings';

const route = { connection: { id: 'c', value: { label: 'A' } }, model: { id: 'm', name: 'Model' } };
const overview = { roles: { main: { runs: route } }, talk: { prompt: { kind: 'missing' } } } as Overview;
const rows = new Map<string, { description?: string; action?: ReactElement; control: ReactElement<{ onClick: () => void }> }>();
let dialog: ReactNode;
vi.mock('../session', () => ({
  useStore: () => ({}), useConnections: () => [], useSettings: () => ({ models: {} }),
  useCaptured: () => ({ route, profile: { kind: 'profile', profile: { id: 'p' } }, length: 800 }),
}));
vi.mock('../toast', () => ({ useToast: () => ({}) }));
vi.mock('./RolePicker', () => ({ starredModels: () => [route], ROLE_ROWS: { main: {} }, RolePicker: () => null }));
vi.mock('./useProfileEditor', () => ({ useProfileEditor: () => ({ numberRow: () => null, name: 'Shared', users: [route] }) }));
vi.mock('../ui', async (original) => ({
  ...await original<typeof import('../ui')>(),
  SettingGroup: ({ children }: { children: ReactNode }) => children,
  SettingRow: (row: { label: string; control: ReactElement<{ onClick: () => void }> }) => { rows.set(row.label, row); return null; },
  Dialog: ({ children }: { children: ReactNode }) => { dialog = children; return null; },
}));

it('names the chat model and prompt only when they override shared picks', () => {
  expect(replyOverrides(overview)).toEqual({});
  const local = {
    roles: { main: { runs: route, from: { layer: 'chat' } } },
    talk: { prompt: { kind: 'prompt', own: true, prompt: { value: { name: 'Story' } } } },
  } as Overview;
  expect(replyOverrides(local)).toEqual({ model: '이 채팅 · Model', prompt: '이 채팅 · Story' });
  renderToStaticMarkup(<ReplySettings overview={overview} behind={local} current={null} />);
  expect(rows.get('대화 프롬프트')?.description).toBe('이 채팅 · Story');
});

it('marks the quick length picker shared and names the chats affected in its editor', () => {
  const root = probeRoot();
  try {
    act(() => root.render(<ReplySettings quick overview={overview} current={{ chat: { models: {} } } as ChatTarget} />));
    const row = rows.get('응답 최대 길이')!;
    expect(renderToStaticMarkup(row.action)).toContain('공용');
    act(() => row.control.props.onClick());
    expect(renderToStaticMarkup(dialog)).toContain('모델 1개를 쓰는 모든 채팅에 적용돼요.');
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
