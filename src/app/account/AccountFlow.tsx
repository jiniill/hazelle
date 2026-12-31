import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChangeSignal } from '../../change-signal';
import { AccountFacts, changePassword, checkUsername, credentialFor, passwordCredentialFor, guestFacts, loadSession, logIn, logOut, prepareGuestSignup, signUpGuest, uploadGuest, type GuestSignup, type SignedIn } from '../../runtime/account/account';
import type { SessionFacts } from '../../contracts/accounts';
import { holdAccount, type ApiFailure } from '../../runtime/api';
import { cachedAccounts, forgetVault } from '../../runtime/device/device-cache';
import { guestAccount } from '../../runtime/account/guest-store';
import type { GuestTransferStep } from '../../runtime/account/guest-transfer';
import { selfHost } from '../../runtime/installation';
import { lockVault, recallGuest, recallVault, rememberVault } from '../../vault/device';
import { DatabaseBlocked } from '../../vault/database';
import { canonicalUsername, openVault, wrapWithPassword, type Credential, type VaultKey } from '../../vault/keys';
import { clearDownloads } from '../common/download';
import { describeFailure, USERNAME_TAKEN, wrongSecret } from '../common/failure';
import { enterAs, returning, storedEntry } from './entry';
import type { Account } from '../session';
import { holdBack } from '../shell/router/history';
import { Brand, Progress, Screen } from '../ui';
import { GuestDataScreen } from './GuestDataScreen';
import { MovingScreen, type Moved } from './MovingScreen';
import { PasswordScreen, type Stop } from './PasswordScreen';
import { RecoveryKeyScreen } from './RecoveryKeyScreen';
import { SignInScreen } from './SignInScreen';
import { UnreachableScreen } from './UnreachableScreen';
import { CHANGE_FAILED, LOADING_TITLE, OPEN_STEPS } from '../common/words';

type State =
  | { kind: 'loading' }
  | { kind: 'first' }
  | { kind: 'unreachable'; message: string }
  | { kind: 'guest'; accountId: string; vaultKey: VaultKey; signupOpen: boolean; facts: AccountFacts }
  // draft: kept until the upload lands, so going back, or a failed upload, keeps the same recovery key; password, the
  // one typed for it. setup: the one account of a one-person installation (Door), which takes no username and has no
  // guest to go back to.
  | { kind: 'signup'; step: 'password'; draft: GuestSignup | null; password: string; setup: boolean }
  | { kind: 'signup'; step: 'recovery'; draft: GuestSignup; failure: string | null; setup: boolean }
  | { kind: 'moving'; moved: Moved }
  | { kind: 'guest-data'; session: SessionFacts; vaultKey: VaultKey; failure: string | null }
  | { kind: 'login'; notice: string | null; username: string; solo: boolean }
  | { kind: 'locked'; session: SessionFacts; notice: string | null }
  | { kind: 'recovered'; session: SessionFacts; vaultKey: VaultKey; current: Credential }
  | { kind: 'unlocked'; session: SessionFacts; vaultKey: VaultKey; facts: AccountFacts };

// landing: a session and its key in hand, which still waits on what this browser holds of a guest (land).
type Loaded = State | { kind: 'landing'; session: SessionFacts; vaultKey: VaultKey };

export type Unlocked = Account & { accountId: string; username: string; vaultKey: VaultKey };

async function replacePassword({ session, vaultKey }: Extract<State, { kind: 'unlocked' | 'recovered' }>, current: Credential | string, password: string) {
  try {
    const proof = typeof current === 'string' ? await passwordCredentialFor(session.username, current) : current;
    const next = await wrapWithPassword(session.accountId, vaultKey, await passwordCredentialFor(session.username, password));
    const result = await changePassword(proof, next);
    if (result.ok) return null;
    return result.error === 'wrong-login' && proof.method === 'password' ? `현재 ${wrongSecret('password', false)}` : describeFailure(result);
  } catch {
    return CHANGE_FAILED;
  }
}

const ELSEWHERE = '다른 탭에서 다른 계정으로 로그인해서 로그아웃됐어요.';
const GUEST_NAME = '손님';
// Setup username becomes the first persona/{{user}} even though solo login hides it.
// Use a person-like name, never an ownership placeholder.
const OWNER = '사용자';

// 다음's check of the name: a name refused is said on its field, and a lost connection offers 다시 시도.
function refusedName(failure: ApiFailure): Stop {
  if (failure.error === 'username-taken' || failure.error === 'bad-username') return { username: describeFailure(failure, { 'username-taken': USERNAME_TAKEN }) };
  return failure.error === 'offline' ? { retry: describeFailure(failure) } : describeFailure(failure);
}

// Remember last account to avoid presenting a lapsed session as an empty guest/lost data.
// Explicit guest choice stores empty; older browsers infer from device cache. Storage failure loses only the hint.
async function entry(): Promise<string | null> {
  const stored = storedEntry();
  if (stored !== null) return stored === '' ? null : stored;
  return (await cachedAccounts().catch(() => false)) ? '' : null;
}
// A browser that has held neither an account nor a guest, asking for the site's front door. A search engine is one.
// entry() reads a chosen guest ('') as no account, so the stored hint is asked apart: a person who picked 손님으로 쓰기 has been here.
const firstVisit = async () => location.pathname === '/' && !selfHost() && !returning() && (await entry()) === null && (await recallGuest()) === null;

export type FirstDoors = { onOpen: () => void; onSignIn: () => void };

// Imported when an account opens, not at the top: the transfer brings the store, which a first visit's page must not
// wait for.
const guestTransfer = () => import('../../runtime/account/guest-transfer');

// Signed out, the page opens as this browser's guest (design F1), unless it came from leaving an account or this
// browser has opened one before; guest: the person picked 손님으로 쓰기.
async function loadState(notice: string | null, prefer: 'auto' | 'guest' | 'login', greeting?: Promise<boolean>): Promise<Loaded> {
  void clearDownloads();
  const result = await loadSession();
  if (!result.ok) return { kind: 'unreachable', message: describeFailure(result) };
  const boot = result.data;
  if (boot.session === null) {
    const { door } = boot;
    if (door.kind === 'setup') {
      // The signup is a guest's (prepareGuestSignup), so this browser's guest must exist first.
      await guestAccount();
      return { kind: 'signup', step: 'password', draft: null, password: '', setup: true };
    }
    if (door.kind === 'solo') return { kind: 'login', notice, username: door.username, solo: true };
    if (await greeting) return { kind: 'first' };
    const known = prefer === 'auto' ? await entry() : null;
    if (prefer === 'login' || notice !== null || known !== null) return { kind: 'login', notice, username: known ?? '', solo: false };
    return { kind: 'guest', ...(await guestAccount()), signupOpen: door.kind === 'open', facts: guestFacts() };
  }
  const vaultKey = await recallVault(boot.session.accountId);
  if (vaultKey) return { kind: 'landing', session: boot.session, vaultKey };
  return { kind: 'locked', session: boot.session, notice };
}

// children renders what is behind it, so account/ never imports the shell.
// first: what a first visit opens on; without it the flow goes straight on to the guest.
export function AccountFlow({ first, onReturning, children }: { first?: (doors: FirstDoors) => ReactNode; onReturning?: () => void; children: (unlocked: Unlocked) => ReactNode }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const checking = useRef(0);
  // The screens back returns to, newest last. While a step screen stands the router holds an entry for each, so the
  // browser's back walks them as the screens' own 이전 does; a reload starts the trail over.
  const trail = useRef<State[]>([]);
  const [trailed] = useState(() => new ChangeSignal());
  const stepping = state.kind === 'login' || state.kind === 'signup';
  // Each step opens at its top, not at the scroll of the page it came from (a guest's home).
  const screen = state.kind === 'signup' ? state.step : stepping && state.kind;
  useLayoutEffect(() => {
    if (screen) window.scrollTo(0, 0);
  }, [screen]);

  // Keep the page-held account through lock/loading/outages, rejecting cookie-account mismatches until rechecked.
  // A confirmed different cookie account closes old state. Unlocked responses update facts; guests hold no server account.
  function show(next: State) {
    const facts = next.kind === 'unlocked' ? next.facts : null;
    if (next.kind === 'locked' || next.kind === 'recovered' || next.kind === 'unlocked') {
      holdAccount(next.session.accountId, (heard) => (heard.kind === 'elsewhere' ? reload(ELSEWHERE) : facts?.heard(heard)));
    } else if (next.kind !== 'loading' && next.kind !== 'unreachable' && next.kind !== 'moving') holdAccount(null);
    setState(next);
  }

  function settle(next: Loaded) {
    if (next.kind === 'landing') return land(next.session, next.vaultKey);
    else show(next);
  }

  function failed(error: unknown) {
    show({ kind: 'unreachable', message: describeFailure({ ok: false, error: error instanceof DatabaseBlocked ? 'browser-storage-blocked' : 'browser-storage' }) });
  }

  function retrace(next: State[]) {
    trail.current = next;
    trailed.notify();
  }

  function step(next: State, back: State = state) {
    retrace([...trail.current, back]);
    show(next);
  }

  function stepBack(keep = trail.current.length - 1) {
    const to = trail.current[keep]!;
    retrace(trail.current.slice(0, keep));
    show(to);
  }

  // from: the screen this load is a step from.
  function reload(notice: string | null = null, prefer: 'auto' | 'guest' | 'login' = 'auto', from: State | null = null) {
    // The first visit can choose a door before the initial session check finishes. Only the latest check may open it.
    const attempt = ++checking.current;
    retrace(from ? [...trail.current, from] : []);
    show({ kind: 'loading' });
    const greeting = first && prefer === 'auto' && notice === null ? firstVisit() : undefined;
    // Queue the session before any chunk requests: on a phone they can occupy every connection.
    void loadState(notice, prefer, greeting).then((next) => {
      if (checking.current === attempt) return settle(next);
    }).catch((error: unknown) => {
      if (checking.current === attempt) failed(error);
    });
    if (prefer === 'guest' || (prefer === 'auto' && storedEntry() === '')) onReturning?.();
    // The page stands before the server answers; a session or a one-person door found then replaces it.
    void greeting?.then((yes) => {
      if (yes && checking.current === attempt) setState((now) => (now.kind === 'loading' ? { kind: 'first' } : now));
    }).catch(() => {});
  }

  useEffect(() => {
    reload();
    return () => { checking.current++; };
  }, []);

  useEffect(() => (stepping ? holdBack({ count: () => trail.current.length, closeAbove: stepBack, subscribe: trailed.subscribe }) : undefined), [stepping]);

  const moving = (title: string) => (step: GuestTransferStep) =>
    setState((now) => (now.kind === 'moving' ? { kind: 'moving', moved: { title, steps: { ...now.moved.steps, [step.kind]: step } } } : now));

  function prepareLogin() {
    onReturning?.();
    void guestTransfer().catch(() => {});
  }

  // Every account entry reconciles guest data: finish this account's interrupted upload,
  // otherwise await explicit upload/discard before opening it.
  async function land(session: SessionFacts, vaultKey: VaultKey) {
    try {
      onReturning?.();
      const held = await (await guestTransfer()).guestWithContent();
      if (!held.ok) return show({ kind: 'unreachable', message: describeFailure(held) });
      const guest = held.data;
      if (guest?.accountId === session.accountId) {
        const title = '계정에 올리는 중';
        show({ kind: 'moving', moved: { title, steps: {} } });
        const uploaded = await uploadGuest(session.accountId, vaultKey, { progress: moving(title) });
        if (!uploaded.ok) return show({ kind: 'unreachable', message: describeFailure(uploaded) });
      } else if (guest) return show({ kind: 'guest-data', session, vaultKey, failure: null });
      await rememberVault(session.accountId, vaultKey);
      enterAs(session.username);
      show({ kind: 'unlocked', session, vaultKey, facts: new AccountFacts(session) });
    } catch (error) {
      failed(error);
    }
  }

  // A recovery key opens the vault but then asks for a new password, since the old one is lost.
  async function open(signedIn: SignedIn, credential: Credential): Promise<string | null> {
    const vaultKey = await openVault(signedIn.session.accountId, signedIn.vault, credential);
    if (!vaultKey) return wrongSecret(credential.method, false);
    if (credential.method === 'recovery') show({ kind: 'recovered', session: signedIn.session, vaultKey, current: credential });
    else await land(signedIn.session, vaultKey);
    return null;
  }

  async function logout(accountId: string): Promise<string | null> {
    const result = await logOut();
    if (!result.ok) return describeFailure(result);
    await forgetVault(accountId);
    reload(null, 'login');
    return null;
  }

  switch (state.kind) {
    case 'loading':
      return (
        <Screen top={<Brand />} align="center">
          <Progress hero title={LOADING_TITLE} steps={[{ label: OPEN_STEPS.account }]} />
        </Screen>
      );
    case 'unreachable':
      return <UnreachableScreen message={state.message} onRetry={() => reload()} />;
    case 'moving':
      return <MovingScreen moved={state.moved} />;
    case 'first':
      return first!({
        onOpen: () => {
          enterAs('');
          reload(null, 'guest');
        },
        onSignIn: () => reload(null, 'login', state),
      });
    case 'guest':
      return children({
        accountId: state.accountId,
        username: GUEST_NAME,
        vaultKey: state.vaultKey,
        admin: false,
        localProviders: [],
        proxy: false,
        facts: state.facts,
        guest: {
          signupOpen: state.signupOpen,
          onSignup: () => step({ kind: 'signup', step: 'password', draft: null, password: '', setup: false }),
          onSignIn: () => step({ kind: 'login', notice: null, username: '', solo: false }),
        },
      });
    case 'signup': {
      const { setup } = state;
      if (state.step === 'recovery') {
        const { draft } = state;
        const title = '계정 만드는 중';
        return (
          <RecoveryKeyScreen
            username={draft.username}
            recoveryKey={draft.recoveryKey}
            saved={state.failure !== null}
            failure={state.failure}
            onBack={() => stepBack()}
            onStart={async () => {
              show({ kind: 'moving', moved: { title, steps: {} } });
              const result = await signUpGuest(draft, { progress: moving(title) });
              if (!result.ok) return show({ kind: 'signup', step: 'recovery', draft, failure: describeFailure(result), setup });
              await land(result.data, draft.vaultKey);
            }}
          />
        );
      }
      const { draft } = state;
      return (
        <PasswordScreen
          mode={setup ? 'setup' : 'signup'}
          username={draft?.username ?? ''}
          password={state.password}
          onBack={setup ? undefined : () => stepBack()}
          onSignIn={setup ? undefined : () => step({ kind: 'login', notice: null, username: '', solo: false })}
          onDone={async (typed, password) => {
            const username = setup ? OWNER : canonicalUsername(typed);
            if (!setup) {
              const free = await checkUsername(username);
              if (!free.ok) return refusedName(free);
            }
            const prepared = await prepareGuestSignup(username, await passwordCredentialFor(username, password));
            step({ kind: 'signup', step: 'recovery', draft: prepared, failure: null, setup }, { ...state, draft: prepared, password });
            return null;
          }}
        />
      );
    }
    case 'guest-data': {
      const { session, vaultKey } = state;
      const title = '계정에 올리는 중';
      return (
        <GuestDataScreen
          username={session.username}
          failure={state.failure}
          onUpload={async () => {
            show({ kind: 'moving', moved: { title, steps: {} } });
            const uploaded = await uploadGuest(session.accountId, vaultKey, { progress: moving(title) });
            if (!uploaded.ok) return show({ kind: 'guest-data', session, vaultKey, failure: describeFailure(uploaded) });
            await land(session, vaultKey);
          }}
          onDiscard={async () => {
            const discarded = await (await guestTransfer()).discardGuest();
            if (!discarded.ok) return describeFailure(discarded);
            await land(session, vaultKey);
            return null;
          }}
        />
      );
    }
    case 'login':
      return (
        <SignInScreen
          account={null}
          onPrepare={prepareLogin}
          username={state.username}
          solo={state.solo}
          notice={state.notice}
          onGuest={
            state.solo
              ? undefined
              : () => {
                  enterAs('');
                  reload(null, 'guest');
                }
          }
          onSubmit={async (typed, method, secret) => {
            const username = canonicalUsername(typed);
            const credential = await credentialFor(username, method, secret);
            if (!credential) return wrongSecret(method, true);
            const result = await logIn(username, credential);
            if (!result.ok) return result.error === 'wrong-login' ? wrongSecret(method, true) : describeFailure(result);
            return open(result.data, credential);
          }}
        />
      );
    case 'locked': {
      const { session } = state;
      return (
        <SignInScreen
          account={session.username}
          onPrepare={prepareLogin}
          notice={state.notice}
          onSubmit={async (username, method, secret) => {
            const credential = await credentialFor(username, method, secret);
            if (!credential) return wrongSecret(method, false);
            // Another tab can change the password without ending this session.
            const result = await loadSession();
            if (!result.ok) return describeFailure(result);
            if (!result.data.session) return describeFailure({ ok: false, error: 'no-session' });
            if (result.data.session.accountId !== session.accountId) {
              reload(ELSEWHERE);
              return null;
            }
            return open(result.data, credential);
          }}
          onLogout={() => void logout(session.accountId).then((failure) => failure && show({ kind: 'unreachable', message: failure }))}
        />
      );
    }
    case 'recovered': {
      const { session, vaultKey, current } = state;
      return (
        <PasswordScreen
          mode="reset"
          username={session.username}
          onDone={async (_, password) => {
            const failure = await replacePassword(state, current, password);
            if (failure) return failure;
            await land(session, vaultKey);
            return null;
          }}
        />
      );
    }
    case 'unlocked':
      return children({
        accountId: state.session.accountId,
        username: state.session.username,
        admin: state.session.admin,
        localProviders: state.session.localProviders,
        proxy: state.session.proxy,
        facts: state.facts,
        vaultKey: state.vaultKey,
        guest: null,
        onChangePassword: (current, password) => replacePassword(state, current, password),
        onLock: () => void lockVault().then(() => reload()),
        onLogout: () => logout(state.session.accountId),
      });
  }
}
