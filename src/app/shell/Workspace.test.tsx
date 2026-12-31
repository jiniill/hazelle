import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ChangeSignal } from '../../change-signal';
import { AccountFacts } from '../../runtime/account/account';
import { randomBytes } from '../../vault/aead';
import { probeRoot } from '../ui/probe';
import { navigate } from './router';
import { Workspace } from './Workspace';

const { passing } = vi.hoisted(() => ({ passing: ({ children }: { children: unknown }) => children }));
let layouts = 0;
let standing: unknown[] = [];
let session: unknown;
vi.mock('../../runtime/session', () => ({ openSession: async () => ({ ok: true, data: session }) }));
vi.mock('../../runtime/device/drafts', () => ({ Drafts: class { persist = async () => {}; close = async () => {}; } }));
vi.mock('../../runtime/device/device-values', () => ({ carryDeviceValues: () => {} }));
vi.mock('../../runtime/diagnostics/auto-diagnosis', () => ({ notePlace: () => {}, noteStep: () => {} }));
const { readRelease } = vi.hoisted(() => ({ readRelease: vi.fn(async () => ({ ok: true, data: { newer: null } })) }));
vi.mock('../../runtime/installation', async (original) => ({ ...(await original<typeof import('../../runtime/installation')>()), PAGE_BUILD: 'page-build', readRelease }));
vi.mock('../session', () => ({ SessionProvider: passing, useSession: () => session, useSaves: () => ({}), useHeldLeave: () => null, useSettings: () => ({}), useStore: () => ({}) }));
vi.mock('../display', () => ({ DisplayProvider: passing, useDisplay: () => ({ display: { chimes: false, chimeSounds: {} } }) }));
vi.mock('../common/Tutorial', () => ({ TutorialProvider: passing, useTutorials: () => ({}) }));
vi.mock('../common/Offer', () => ({ Offers: () => null }));
vi.mock('../library/ImportFlow', () => ({ ImportProvider: passing }));
vi.mock('./router', () => ({ useRoute: () => ({ kind: 'home' }), navigate: vi.fn() }));
vi.mock('./PasteReader', () => ({ PasteReader: () => null }));
vi.mock('./Arrivals', () => ({ Arrivals: passing }));
vi.mock('./BotNotes', () => ({ BotNotes: () => null }));
vi.mock('./Layout', () => ({
  Layout: () => {
    layouts++;
    return null;
  },
}));
// The probe draws no elements, so the opening screen stands only in the server markup, where there is no window.
vi.mock('../ui', async (original) => {
  const ui = await original<typeof import('../ui')>();
  return {
    ...ui,
    Screen: (props: Parameters<typeof ui.Screen>[0]) => (typeof window === 'undefined' ? <ui.Screen {...props} /> : null),
    Toast: () => null,
    ToastStack: ({ items }: { items: { key: unknown; toast: { props: { message: string } } }[] }) => {
      standing = items.filter(({ key }) => key === 'standing').map(({ toast }) => toast.props.message);
      return null;
    },
  };
});

function idleSession() {
  const none = () => () => {};
  return { store: { subscribeWaiting: none, waiting: () => false, subscribeRewound: none }, startBackground: () => {}, close: () => {}, talk: { subscribe: none }, transport: {}, cues: { subscribe: none } };
}

const facts = () => new AccountFacts({ suspended: false, state: 'active', storage: { bytes: 0, bytesCap: null, fileBytes: 0, fileBytesCap: null }, unreadNotices: 0, unreadBoard: 0 });
const workspace = (held: AccountFacts) => <Workspace accountId="account" vaultKey={randomBytes(32)} username="jin" admin={false} localProviders={[]} proxy={false} guest={null} facts={held} onChangePassword={async () => null} onLock={() => {}} onLogout={async () => null} />;

it('shows the initial pull count before the session opens instead of a blank screen', () => {
  const html = renderToStaticMarkup(workspace(facts()));
  expect(html).toContain('불러오는 중');
});

it('puts up and takes down the standing notice without drawing the workspace again', async () => {
  const connection = new ChangeSignal();
  let waiting = false;
  const none = () => () => {};
  session = { store: { subscribeWaiting: connection.subscribe, waiting: () => waiting, subscribeRewound: none }, startBackground: () => {}, close: () => {}, talk: { subscribe: none }, transport: {}, cues: { subscribe: none } };
  layouts = 0;
  const held = facts();
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
  const root = probeRoot();
  try {
    await act(async () => root.render(workspace(held)));
    expect(layouts).toBe(1);
    await act(() => {
      waiting = true;
      connection.notify();
    });
    expect(standing).toEqual(['연결이 불안정해요']);
    await act(() => held.heard({ kind: 'suspended' }));
    expect(standing).toEqual(['연결이 불안정해요']);
    await act(() => {
      waiting = false;
      connection.notify();
    });
    expect(standing).toEqual(['운영자가 이 계정을 정지했어요']);
    expect(layouts).toBe(1);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('asks the server for its build when the browser brings the page back whole', async () => {
  session = idleSession();
  const page = new EventTarget();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
  const root = probeRoot();
  const shown = (persisted: boolean) => page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
  try {
    await act(async () => root.render(workspace(facts())));
    readRelease.mockClear();
    shown(false);
    expect(readRelease).not.toHaveBeenCalled();
    shown(true);
    expect(readRelease).toHaveBeenCalledTimes(1);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each([['/', 'arin', true], ['/', null, false], ['/chats/new', 'arin', false], ['/#/settings', 'arin', false]])('opens a starter chat only on a fresh home request (%s, %s)', async (path, addedStarter, redirects) => {
  session = { ...idleSession(), addedStarter };
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal('location', new URL(path, 'https://example.org'));
  vi.mocked(navigate).mockClear();
  const root = probeRoot();
  try {
    await act(async () => root.render(workspace(facts())));
    expect(vi.mocked(navigate).mock.calls).toEqual(redirects ? [[{ kind: 'new-chat', character: 'arin' }]] : []);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
