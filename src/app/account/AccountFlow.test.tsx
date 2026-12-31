import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, type ComponentProps, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SessionFacts } from '../../contracts/accounts';
import { randomBytes } from '../../vault/aead';
import { USERNAME_TAKEN } from '../common/failure';
import { probeRoot } from '../ui/probe';
import type { FirstDoors, Unlocked } from './AccountFlow';
import type { Stop } from './PasswordScreen';
import type { SignInScreen } from './SignInScreen';

const seen = vi.hoisted(() => ({
  failure: null as { message: string; onRetry: () => void } | null,
  choice: false,
  password: null as { mode: string; username: string; password?: string; onBack?: () => void; onSignIn?: () => void; onDone: (username: string, password: string) => Promise<Stop | null> } | null,
  recovery: null as { username: string } | null,
  signIn: null as ComponentProps<typeof SignInScreen> | null,
}));
vi.mock('./UnreachableScreen', () => ({ UnreachableScreen: (props: NonNullable<typeof seen.failure>) => { seen.failure = props; return null; } }));
vi.mock('./GuestDataScreen', () => ({ GuestDataScreen: () => { seen.choice = true; return null; } }));
vi.mock('./PasswordScreen', () => ({ PasswordScreen: (props: NonNullable<typeof seen.password>) => { seen.password = props; return null; } }));
vi.mock('./RecoveryKeyScreen', () => ({ RecoveryKeyScreen: (props: NonNullable<typeof seen.recovery>) => { seen.recovery = props; return null; } }));
vi.mock('./SignInScreen', () => ({ SignInScreen: (props: NonNullable<typeof seen.signIn>) => { seen.signIn = props; return null; } }));
vi.mock('../ui', () => ({
  Screen: ({ children }: { children: ReactNode }) => children,
  Brand: () => null,
  Progress: () => null,
}));
// The router's side of a step is router.test's; here, what the flow hands it.
const held = vi.hoisted(() => ({ steps: null as { count: () => number; closeAbove: (keep: number) => void } | null }));
vi.mock('../shell/router/history', () => ({
  holdBack: (steps: NonNullable<typeof held.steps>) => {
    held.steps = steps;
    return () => void (held.steps = null);
  },
}));
vi.mock('../common/download', () => ({ clearDownloads: vi.fn(async () => {}) }));
vi.mock('../../runtime/account/guest-transfer', () => ({
  guestWithContent: vi.fn(async () => ({ ok: true, data: null })),
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubGlobal('indexedDB', new IDBFactory());
  // The real signup functions in this partial mock must use this test's vault and database.
  vi.doMock('../../runtime/account/account', async (original) => ({
    ...await original<typeof import('../../runtime/account/account')>(),
    loadSession: vi.fn(),
    changePassword: vi.fn(),
    checkUsername: vi.fn(),
    uploadGuest: vi.fn(),
  }));
  vi.stubGlobal('localStorage', { getItem: () => '', setItem: vi.fn() });
  seen.failure = null;
  seen.choice = false;
  seen.password = null;
  seen.recovery = null;
  seen.signIn = null;
});
afterEach(() => {
  vi.doUnmock('../../runtime/account/account');
  vi.unstubAllGlobals();
});

// The flow's steps scroll the page to their top.
const scrolled = vi.fn();
function flowRoot() {
  const root = probeRoot();
  Object.assign(window, { scrollTo: scrolled });
  return root;
}

const waitFor = (check: () => void) => vi.waitFor(async () => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  check();
});

it('keeps a first visitor at the door they chose before a slow session check answered', async () => {
  vi.stubGlobal('location', { pathname: '/' });
  vi.stubGlobal('localStorage', { getItem: () => null });
  const { loadSession } = await import('../../runtime/account/account');
  let reply!: () => void;
  const open = { ok: true, data: { session: null, door: { kind: 'open' } } } as const;
  vi.mocked(loadSession).mockImplementationOnce(() => new Promise((resolve) => { reply = () => resolve(open); })).mockResolvedValue(open);
  const { AccountFlow } = await import('./AccountFlow');
  const first = vi.fn<(doors: FirstDoors) => null>(() => null);
  const returning = vi.fn();
  const root = flowRoot();
  try {
    await act(() => root.render(<AccountFlow first={first} onReturning={returning}>{() => null}</AccountFlow>));
    await waitFor(() => expect(first).toHaveBeenCalledOnce());
    await act(() => first.mock.lastCall![0].onSignIn());
    expect(seen.signIn).not.toBeNull();
    await act(async () => reply());
    expect(first).toHaveBeenCalledOnce();
    expect(held.steps?.count()).toBe(1);
    expect(returning).not.toHaveBeenCalled();
    const { guestWithContent } = await import('../../runtime/account/guest-transfer');
    seen.signIn!.onPrepare();
    expect(returning).toHaveBeenCalledExactlyOnceWith();
    expect(guestWithContent).not.toHaveBeenCalled();
  } finally {
    await act(() => root.unmount());
  }
});

it.each([
  { name: 'risu-alpha', version: 1 },
  { name: 'risu-alpha-objects', version: 2 },
])('shows the close-other-tabs retry state for a blocked $name and opens normally after retry', async ({ name, version }) => {
  const old = await new Promise<IDBDatabase>((resolve) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = () => {
      if (name === 'risu-alpha') req.result.createObjectStore('device');
      else {
        req.result.createObjectStore('generations');
        req.result.createObjectStore('states');
        req.result.createObjectStore('objects').createIndex('scope', ['account', 'scope']);
      }
    };
    req.onsuccess = () => resolve(req.result);
  });
  const { loadSession } = await import('../../runtime/account/account');
  vi.mocked(loadSession).mockResolvedValue({ ok: true, data: { session: null, door: { kind: 'open' } } });
  const { AccountFlow } = await import('./AccountFlow');
  const children = vi.fn<(account: Unlocked) => ReactNode>(() => null);
  const root = flowRoot();
  try {
    await act(() => root.render(<AccountFlow>{children}</AccountFlow>));
    await waitFor(() => expect(seen.failure).not.toBeNull());
    expect(seen.failure!.message).toBe('다른 탭에서 열어 둔 헤이젤을 닫고 다시 시도해 주세요.');
    expect(children).not.toHaveBeenCalled();
    old.close();
    await act(() => seen.failure!.onRetry());
    await waitFor(() => expect(children).toHaveBeenCalled());
    expect(children.mock.lastCall![0].guest).not.toBeNull();
    expect(loadSession).toHaveBeenCalledTimes(2);
  } finally {
    old.close();
    await act(() => root.unmount());
  }
});

it('shows the existing storage failure wording instead of staying on loading when startup rejects', async () => {
  const { loadSession } = await import('../../runtime/account/account');
  vi.mocked(loadSession).mockRejectedValue(new Error('Storage refused'));
  const { describeFailure } = await import('../common/failure');
  const { AccountFlow } = await import('./AccountFlow');
  const root = flowRoot();
  try {
    await act(() => root.render(<AccountFlow>{() => null}</AccountFlow>));
    expect(seen.failure?.message).toBe(describeFailure({ ok: false, error: 'browser-storage' }));
  } finally {
    await act(() => root.unmount());
  }
});

it('stops before remembering a guest vault when its head write fails, shows the failure, and retries', async () => {
  const { loadSession } = await import('../../runtime/account/account');
  vi.mocked(loadSession).mockResolvedValue({ ok: true, data: { session: null, door: { kind: 'open' } } });
  const device = await import('../../vault/device');
  const remember = vi.spyOn(device, 'rememberVault');
  const put = IDBObjectStore.prototype.put;
  const write = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
    if (this.name === 'guest-heads') throw new DOMException('Browser full', 'QuotaExceededError');
    return put.call(this, value, key);
  });
  const { describeFailure } = await import('../common/failure');
  const { AccountFlow } = await import('./AccountFlow');
  const children = vi.fn<(account: Unlocked) => ReactNode>(() => null);
  const root = flowRoot();
  try {
    await act(() => root.render(<AccountFlow>{children}</AccountFlow>));
    await waitFor(() => expect(seen.failure).not.toBeNull());
    expect(seen.failure!.message).toBe(describeFailure({ ok: false, error: 'browser-storage' }));
    expect(children).not.toHaveBeenCalled();
    expect(remember).not.toHaveBeenCalled();
    expect(await device.recallGuest()).toBeNull();
    write.mockRestore();
    await act(() => seen.failure!.onRetry());
    await waitFor(() => expect(children).toHaveBeenCalled());
    const { accountId, vaultKey } = children.mock.lastCall![0];
    expect(await device.recallGuest()).toEqual({ accountId, vaultKey });
  } finally {
    write.mockRestore();
    remember.mockRestore();
    await act(() => root.unmount());
  }
});

const signedIn = (): SessionFacts => ({ accountId: crypto.randomUUID(), username: 'tester', admin: false, suspended: false, state: 'active', storage: { bytes: 0, bytesCap: null, fileBytes: 0, fileBytesCap: null }, unreadNotices: 0, unreadBoard: 0, localProviders: [], proxy: false });

it('unlocks only with the current password, and leaves an account another tab signed out of', async () => {
  const session = signedIn();
  const other = signedIn();
  const vaultKey = randomBytes(32);
  const { loadSession, passwordCredentialFor } = await import('../../runtime/account/account');
  const { wrapWithPassword } = await import('../../vault/keys');
  const boot = async (account: SessionFacts, password: string) => {
    const { passwordWrap } = await wrapWithPassword(account.accountId, vaultKey, await passwordCredentialFor(account.username, password));
    return { ok: true, data: { session: account, vault: { passwordWrap, recoveryWrap: '' } } } as const;
  };
  vi.mocked(loadSession).mockResolvedValueOnce(await boot(session, 'old'))
    .mockResolvedValueOnce(await boot(session, 'new')).mockResolvedValue(await boot(other, 'new'));
  const { AccountFlow } = await import('./AccountFlow');
  const children = vi.fn<(account: Unlocked) => null>(() => null);
  const root = flowRoot();
  try {
    await act(() => root.render(<AccountFlow>{children}</AccountFlow>));
    await waitFor(() => expect(seen.signIn?.account).toBe(session.username));
    const unlock = (password: string) => act(() => seen.signIn!.onSubmit(session.username, 'password', password));
    expect(await unlock('old')).toBe('비밀번호가 맞지 않아요.');
    expect(await unlock('new')).toBeNull();
    expect(children).not.toHaveBeenCalled();
    await waitFor(() => expect(seen.signIn?.notice).toContain('다른 계정'));
    expect(await unlock('new')).toBeNull();
    expect(children.mock.lastCall![0]).toMatchObject({ accountId: other.accountId, vaultKey });
  } finally {
    await act(() => root.unmount());
  }
});

it('checks the current password and wraps the same unlocked key with the new password', async () => {
  const session = signedIn();
  const vaultKey = randomBytes(32);
  const { rememberVault } = await import('../../vault/device');
  await rememberVault(session.accountId, vaultKey);
  const { loadSession, changePassword, passwordCredentialFor } = await import('../../runtime/account/account');
  vi.mocked(loadSession).mockResolvedValue({ ok: true, data: { session, vault: { passwordWrap: '', recoveryWrap: '' } } });
  const change = vi.mocked(changePassword).mockResolvedValueOnce({ ok: false, error: 'wrong-login' }).mockResolvedValue({ ok: true, data: undefined });
  const { AccountFlow } = await import('./AccountFlow');
  const { openVault } = await import('../../vault/keys');
  const children = vi.fn<(account: Unlocked) => null>(() => null);
  const root = flowRoot();
  try {
    await act(() => root.render(<AccountFlow>{children}</AccountFlow>));
    await waitFor(() => expect(children).toHaveBeenCalled());
    const account = children.mock.lastCall![0];
    if (account.guest) throw new Error('signed in as guest');
    expect(await account.onChangePassword('wrong', 'replacement')).toBe('현재 비밀번호가 맞지 않아요.');
    expect(await account.onChangePassword('original', 'replacement')).toBeNull();
    const [proof, next] = change.mock.lastCall!;
    expect(proof.proof).toBe((await passwordCredentialFor(session.username, 'original')).proof);
    const credential = await passwordCredentialFor(session.username, 'replacement');
    expect(next.passwordProof).toBe(credential.proof);
    expect(await openVault(session.accountId, { passwordWrap: next.passwordWrap, recoveryWrap: '' }, credential)).toEqual(vaultKey);
  } finally {
    await act(() => root.unmount());
  }
});

it('stops landing when guest content cannot be read and asks the guest-data question after a successful retry', async () => {
  const session = signedIn();
  const vaultKey = randomBytes(32);
  const device = await import('../../vault/device');
  await device.rememberVault(session.accountId, vaultKey);
  const remember = vi.spyOn(device, 'rememberVault');
  const { loadSession, uploadGuest } = await import('../../runtime/account/account');
  vi.mocked(loadSession).mockResolvedValue({ ok: true, data: { session, vault: { passwordWrap: '', recoveryWrap: '' } } });
  const { guestWithContent } = await import('../../runtime/account/guest-transfer');
  vi.mocked(guestWithContent).mockResolvedValueOnce({ ok: false, error: 'browser-storage' }).mockResolvedValueOnce({ ok: true, data: { accountId: crypto.randomUUID(), vaultKey } });
  const { describeFailure } = await import('../common/failure');
  const { AccountFlow } = await import('./AccountFlow');
  const children = vi.fn(() => null);
  const root = flowRoot();
  try {
    await act(() => root.render(<AccountFlow>{children}</AccountFlow>));
    await waitFor(() => expect(seen.failure).not.toBeNull());
    expect(seen.failure!.message).toBe(describeFailure({ ok: false, error: 'browser-storage' }));
    expect(children).not.toHaveBeenCalled();
    expect(remember).not.toHaveBeenCalled();
    expect(uploadGuest).not.toHaveBeenCalled();
    expect(seen.choice).toBe(false);
    await act(() => seen.failure!.onRetry());
    await waitFor(() => expect(seen.choice).toBe(true));
    expect(children).not.toHaveBeenCalled();
  } finally {
    await act(() => root.unmount());
    remember.mockRestore();
  }
});

it("asks a one-person installation's first visitor for a password alone, and names the account itself", async () => {
  const { loadSession } = await import('../../runtime/account/account');
  vi.mocked(loadSession).mockResolvedValue({ ok: true, data: { session: null, door: { kind: 'setup' } } });
  const { AccountFlow } = await import('./AccountFlow');
  const children = vi.fn(() => null);
  const root = flowRoot();
  try {
    await act(() => root.render(<AccountFlow>{children}</AccountFlow>));
    await waitFor(() => expect(seen.password).not.toBeNull());
    expect(seen.password).toMatchObject({ mode: 'setup', onBack: undefined, onSignIn: undefined });
    expect(children).not.toHaveBeenCalled();
    await act(async () => { await seen.password!.onDone('', 'correct horse battery'); });
    await waitFor(() => expect(seen.recovery).toMatchObject({ username: '사용자' }));
  } finally {
    await act(() => root.unmount());
  }
});

it("signs in to a one-person installation's account by its password alone, with no guest to fall back to", async () => {
  const { loadSession } = await import('../../runtime/account/account');
  vi.mocked(loadSession).mockResolvedValue({ ok: true, data: { session: null, door: { kind: 'solo', username: 'jin' } } });
  const { AccountFlow } = await import('./AccountFlow');
  const root = flowRoot();
  try {
    await act(() => root.render(<AccountFlow>{() => null}</AccountFlow>));
    await waitFor(() => expect(seen.signIn).toMatchObject({ username: 'jin', solo: true, onGuest: undefined }));
  } finally {
    await act(() => root.unmount());
  }
});

it("holds a step for each screen in from the guest, at its top, which back takes back, and asks for the username at 다음 (on its field, or again after a lost connection), keeping the password", async () => {
  const { loadSession, checkUsername } = await import('../../runtime/account/account');
  vi.mocked(loadSession).mockResolvedValue({ ok: true, data: { session: null, door: { kind: 'open' } } });
  vi.mocked(checkUsername).mockResolvedValueOnce({ ok: false, error: 'username-taken', status: 409 }).mockResolvedValueOnce({ ok: false, error: 'offline' }).mockResolvedValue({ ok: true, data: undefined });
  const { AccountFlow } = await import('./AccountFlow');
  const children = vi.fn<(account: Unlocked) => ReactNode>(() => null);
  const root = flowRoot();
  try {
    await act(() => root.render(<AccountFlow>{children}</AccountFlow>));
    await waitFor(() => expect(children).toHaveBeenCalled());
    expect(held.steps).toBeNull();
    scrolled.mockClear();
    await act(() => children.mock.lastCall![0].guest!.onSignup());
    expect(held.steps!.count()).toBe(1);
    expect(scrolled).toHaveBeenCalledWith(0, 0);
    const typed = 'correct horse battery';
    expect(await act(() => seen.password!.onDone('jin', typed))).toEqual({ username: USERNAME_TAKEN });
    expect(await act(() => seen.password!.onDone('jin', typed))).toEqual({ retry: expect.any(String) });
    expect(seen.recovery).toBeNull();
    await act(async () => { await seen.password!.onDone('jin', typed); });
    await waitFor(() => expect(seen.recovery).toMatchObject({ username: 'jin' }));
    expect(checkUsername).toHaveBeenCalledWith('jin');
    expect(held.steps!.count()).toBe(2);
    seen.password = null;
    await act(() => held.steps!.closeAbove(1));
    expect(seen.password).toMatchObject({ username: 'jin', password: typed });
    children.mockClear();
    await act(() => held.steps!.closeAbove(0));
    expect(children.mock.lastCall![0].guest).not.toBeNull();
    expect(held.steps).toBeNull();
  } finally {
    await act(() => root.unmount());
  }
});
