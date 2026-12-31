import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { Drafts } from '../../runtime/device/drafts';
import { probeRoot } from '../ui/probe';
import { ChatComposer, useComposerFocus } from './ChatComposer';
import { ChatModel } from './ChatModel';
import type { OpenChat } from './useChat';

const drafts = new Drafts();
const openDialog = vi.fn();
const send = vi.fn();
const chat = {
  draftKey: 'new', route: { kind: 'no-model' }, actions: { openDialog, send }, prompt: {}, place: { models: {} },
  persona: {}, translate: {}, features: {}, composerTools: [], attachments: { draft: [] }, takenUp: { threads: [] },
  toolInput: null, sendNotes: { unseen: 0 }, messages: [],
} as unknown as OpenChat;
let connected = false;
let key: (event: unknown) => void;
let click: () => void;
let callout: () => void;
let menu: () => void;
vi.mock('../session', () => ({
  useConnections: () => connected ? [{ value: { starred: [] } }] : [],
  useSession: () => ({ drafts }), useSettings: () => ({}), useTools: () => [], useSummaries: () => [], useRemembering: () => ({}),
}));
vi.mock('../common/importing', () => ({ useImport: () => ({}) }));
vi.mock('../display', () => ({ useDisplay: () => ({ display: { enterSends: true } }) }));
vi.mock('./useDraft', () => ({ useDraft: (id: string) => ({ text: drafts.text(id), set: (text: string) => drafts.set(id, text) }) }));
vi.mock('./ChatAsk', () => ({ ChatAsk: () => null }));
vi.mock('./ChatPresets', () => ({ useChatPresets: () => ({}), ChatPresetItems: () => null }));
vi.mock('../ui', async (original) => ({
  ...await original<typeof import('../ui')>(),
  useMenuOpener: () => ({ onClick: vi.fn() }),
  Composer: ({ onKeyDown, actions }: { onKeyDown: typeof key; actions: ReactNode }) => { key = onKeyDown; return actions; },
  SendButton: ({ onClick }: { onClick: typeof click }) => { click = onClick; return null; },
  Callout: ({ action, children }: { action: { onClick: typeof click }; children: ReactNode }) => { callout = action.onClick; return children; },
  Menu: ({ children }: { children: ReactNode }) => children,
  Divider: () => null,
  MenuItem: ({ label, onClick }: { label: string; onClick: typeof click }) => { if (label === '모델 선택') menu = onClick; return null; },
}));

const draw = () => renderToStaticMarkup(<ChatComposer chat={chat} fold={{ folded: false, open: vi.fn() }} />);

it('offers a free start and routes both sends to the key dialog without consuming the draft', () => {
  openDialog.mockClear();
  connected = false;
  drafts.set('new', 'hello');
  expect(draw()).toContain('OpenRouter에서 무료');
  click();
  key({ key: 'Enter', nativeEvent: {}, shiftKey: false, altKey: false, preventDefault: vi.fn() });
  expect(openDialog.mock.calls).toEqual([['first-key'], ['first-key']]);
  expect(send).not.toHaveBeenCalled();
  expect(drafts.text('new')).toBe('hello');
});

it('opens the same dialog from the callout and empty menu with a connection and no model', async () => {
  connected = true;
  openDialog.mockClear();
  draw();
  callout();
  click();
  const closed = { open: false, from: null };
  const root = probeRoot();
  await act(() => root.render(<ChatModel chat={{ ...chat, modelMenu: { read: () => closed, subscribe: () => () => {}, set: () => {} } }} />));
  menu();
  await act(() => root.unmount());
  expect(openDialog.mock.calls).toEqual([['first-key'], ['first-key'], ['first-key']]);
});

it('focuses on opening and deletion without scrolling, skipping touch, occupied chats and focus taken elsewhere', async () => {
  const root = probeRoot();
  const pointer = { matches: true };
  vi.stubGlobal('matchMedia', () => pointer);
  const focus = vi.fn();
  function Probe({ focusRequests, occupied }: { focusRequests: number; occupied: boolean }) {
    useComposerFocus(focusRequests, occupied).current = { focus } as unknown as HTMLTextAreaElement;
    return null;
  }
  const draw = (focusRequests: number, occupied = false) => act(() => root.render(<Probe focusRequests={focusRequests} occupied={occupied} />));
  try {
    Object.assign(document, { activeElement: { matches: () => true, closest: () => null } });
    await draw(0);
    Object.assign(document, { activeElement: null });
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    await draw(0);
    await draw(1);
    expect(focus).toHaveBeenCalledTimes(2);
    await draw(2, true);
    await draw(2);
    pointer.matches = false;
    await draw(3);
    pointer.matches = true;
    Object.assign(document, { activeElement: { matches: () => false } });
    await draw(4);
    expect(focus).toHaveBeenCalledTimes(2);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
