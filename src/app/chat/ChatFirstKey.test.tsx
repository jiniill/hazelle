import { act, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { KEY_PAGES } from '../../connectors/key-pages';
import { bareModel } from '../../connectors/chat-completions';
import { probeRoot } from '../ui/probe';
import { navigate } from '../shell/router';
import { ChatFirstKey } from './ChatFirstKey';

const model = bareModel('chat');
const chat = { title: null, character: null, models: {} };
const pickModel = vi.fn();
const ref = { connection: 'b', model: model.id };
const store = {
  get: (kind: string, id: string) => {
    if (kind === 'settings') return { value: { models: { main: ref } } };
    if (kind === 'connection' && id === ref.connection) return { id, value: { starred: [model] } };
    return null;
  },
};
const load = vi.fn(async () => ({ ok: true, models: [model] }));
const pick = vi.fn();
const flush = vi.fn();
const first = { id: 'a', value: { label: 'A', accounts: [] } };
const second = { id: 'b', value: { label: 'B', accounts: [] } };
let connections: typeof first[];
let choose: (id: string) => void;
let other: () => void;
let add: () => void;
let signIn: () => void;
let focused: boolean | undefined;
const pass = ({ children }: { children: ReactNode }) => children;
vi.mock('../session', () => ({ useConnections: () => connections, useSession: () => ({ store, catalogs: { load }, drafts: { flush } }) }));
vi.mock('../shell/router', () => ({ navigate: vi.fn() }));
vi.mock('../../runtime/account/grant', () => ({ grantReturn: () => null, grantPage: async () => 'https://openrouter.ai/auth' }));
vi.mock('../../runtime/account/trial', async (original) => ({
  ...await original<typeof import('../../runtime/account/trial')>(), pickTrialModel: (...args: unknown[]) => pick(...args),
}));
vi.mock('../ui', async (original) => ({
  ...await original<typeof import('../ui')>(),
  Dialog: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => <>{children}{footer}</>,
  Stack: (props: Parameters<typeof pass>[0]) => pass(props),
  List: (props: Parameters<typeof pass>[0]) => pass(props),
  Progress: () => null,
  ChoiceGroup: ({ onChange }: { onChange: typeof choose }) => { choose = onChange; return null; },
  Button: ({ place, onClick, children }: { place?: boolean; onClick: typeof other; children: string }) => {
    if (place) other = onClick;
    if (children === 'OpenRouter로 무료 시작') signIn = onClick;
    return null;
  },
  ListItem: ({ onClick }: { onClick: typeof add }) => { add = onClick; return null; },
  TextField: ({ focus }: { focus: boolean }) => { focused = focus; return null; },
}));

afterEach(() => {
  focused = undefined;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it.each([false, true])('focuses model search and adds to the existing connection (choice required %s)', async (multiple) => {
  pick.mockResolvedValue({ ok: true, data: model.id });
  connections = multiple ? [first, second] : [second];
  const close = vi.fn();
  const root = probeRoot();
  try {
    await act(async () => root.render(<ChatFirstKey chat={chat} pickModel={pickModel} onClose={close} />));
    if (multiple) {
      expect(load).not.toHaveBeenCalled();
      await act(async () => choose('b'));
    }
    expect(load).toHaveBeenCalledWith(second.value, expect.anything());
    expect(focused).toBe(true);
    expect(close).not.toHaveBeenCalled();
    await act(async () => add());
    expect(pick).toHaveBeenCalledWith(expect.anything(), 'b', model);
    expect(pickModel).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
  }
});

it('replaces a missing chat override and closes only after pickModel succeeds', async () => {
  pick.mockResolvedValue({ ok: true, data: model.id });
  connections = [second];
  const missing = { ...chat, models: { main: { connection: 'b', model: 'gone' } } };
  const close = vi.fn();
  const root = probeRoot();
  try {
    await act(async () => root.render(<ChatFirstKey chat={missing} pickModel={pickModel} onClose={close} />));
    await act(async () => add());
    expect(pickModel).toHaveBeenCalledExactlyOnceWith(ref, expect.any(Function));
    expect(close).not.toHaveBeenCalled();
    pickModel.mock.lastCall![1]();
    expect(close).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
  }
});

it('links to the key page and closes the dialog to open all providers and direct connections', () => {
  connections = [];
  const close = vi.fn();
  const html = renderToStaticMarkup(<ChatFirstKey chat={chat} pickModel={pickModel} onClose={close} />);
  expect(html).toContain(`href="${KEY_PAGES.openai}"`);
  other();
  expect(close).toHaveBeenCalledOnce();
  expect(navigate).toHaveBeenCalledWith({ kind: 'add-connection' });
});

it('waits for draft persistence before leaving for provider sign-in', async () => {
  connections = [];
  const assign = vi.fn();
  vi.stubGlobal('location', { origin: 'https://example.org', pathname: '/chats/new', assign });
  let saved!: () => void;
  flush.mockReturnValue(new Promise<void>((resolve) => { saved = resolve; }));
  renderToStaticMarkup(<ChatFirstKey chat={chat} pickModel={pickModel} onClose={vi.fn()} />);
  signIn();
  await Promise.resolve();
  expect(flush).toHaveBeenCalledOnce();
  expect(assign).not.toHaveBeenCalled();
  saved();
  await Promise.resolve();
  expect(assign).toHaveBeenCalledWith('https://openrouter.ai/auth');
});
