import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ApiFailure } from '../runtime/api';
import { noteProblem } from '../runtime/diagnostics/diagnostics';
import { describeFailure } from './common/failure';
import { REPORT_FAILURE, UNDO, UNDO_FAILED } from './common/words';
import { SHORTCUTS, typingForShortcut, useShortcut } from './shortcuts';
import { Toast, ToastStack, type ToastAction, type ToastWord } from './ui';

type Action = { label: string; onClick: () => void };
// How much a notice asks of the user (user, 2026-11-29). must: its time never takes it away, and 알림함 holds it as
// needing a look until it is closed. quiet: no toast, only a line in 알림함 counted on its button, for what may pile up.
// Unranked, it is said once and kept nowhere, but for a speaker's words, which 알림함 keeps as read.
type Rank = 'must' | 'quiet';
// report: offers 오류 제보, for a failure that is the app's rather than the user's input.
type Extra = { detail?: string; action?: Action; report?: true; rank?: Rank };
type From = { name: string; face: string | null };
// ends: null while it waits behind the notices shown, its time not yet running; Infinity once kept open. before: a
// speaker's earlier words in the notice its newest ones head, oldest first.
type Notice = { key: number; message: string; detail?: string; tone: 'plain' | 'warn'; action?: ToastAction; offer?: ToastAction; from?: From; before: ToastWord[]; keep: () => void; close: () => void; undo: boolean; must: boolean; times: number; life: number; ends: number | null };
// A line of 알림함, newest first. open: a must-see one not yet closed. seen: read there. Kept on this page only, so a
// speaker's words that quote a chat are stored nowhere.
export type Filed = { key: number; message: string; detail?: string; tone: Notice['tone']; from?: From; action?: Action; close: () => void; at: number; times: number; open: boolean; seen: boolean };
export type Notices = { filed: Filed[]; see: () => void; clear: () => void };

export type Toasts = {
  show: (message: string, extra?: Extra) => void;
  error: (message: string, extra?: Extra) => void;
  // Full-account/rewind notices are owned by Workspace, not repeated per write.
  // Prefixed task failures (e.g. backups) still need their own outcome.
  failed: (failure: ApiFailure, prefix?: string, words?: Parameters<typeof describeFailure>[1]) => void;
  // A write whose success shows itself on screen: only its failure is said.
  settled: (write: Promise<{ ok: true } | ApiFailure>, prefix?: string) => void;
  // Delete immediately with undo, never confirmation. Return undo failures to the toast instead of chaining them silently.
  undoable: (message: string, undo: () => void | Promise<{ ok: true } | ApiFailure>, detail?: string) => () => void;
  // Long ones are cut until pressed, and once opened stay until closed. undo: the speaker's own 되돌리기, shown as the
  // app's. Returns what withdraws the notice.
  said: (from: From, text: string, tone: Notice['tone'], rank?: Rank, undo?: () => void) => () => void;
};

// Those whose time runs at once, the newest drawn and the rest behind it. Past them a plain notice is let go, but a
// 되돌리기, a fix or someone's words waits its turn.
const KEPT = 3;
const waits = (notice: Notice) => notice.action !== undefined || notice.from !== undefined || notice.must;
// The lines 알림함 keeps past the ones still open, and the words a speaker's notice keeps behind its newest.
const FILED = 50;
function fileUp(all: Filed[]): Filed[] {
  let past = 0;
  return all.filter((line) => line.open || ++past <= FILED);
}

// A notice that comes up front starts its time, and one pushed back stops it, to start again when it comes up; one kept
// open stays kept.
function lineUp(all: Notice[], now: number): Notice[] {
  const placed = (notice: Notice, index: number) => {
    if (index < KEPT) return notice.ends === null ? { ...notice, ends: now + notice.life } : notice;
    return notice.ends === null || notice.ends === Infinity ? notice : { ...notice, ends: null };
  };
  return all.filter((notice, index) => index < KEPT || waits(notice)).map(placed);
}

function lifeOf(tone: Notice['tone'], text: string, action: boolean): number {
  const base = tone === 'warn' ? 7000 : action ? 6000 : 4000;
  return Math.min(base + text.length * 40, tone === 'warn' ? 14000 : 10000);
}

// The notices' own time, which stops while they are held or out of sight. An end is set in it, so nothing is moved when
// it starts again, and a notice that comes up while it is stopped has run none of its life.
function shownTime() {
  let lost = 0;
  let since: number | null = null;
  return {
    now: () => (since ?? Date.now()) - lost,
    stop: () => {
      since = Date.now();
      return () => {
        lost += Date.now() - since!;
        since = null;
      };
    },
  };
}

const ToastContext = createContext<Toasts | null>(null);
const NoticesContext = createContext<Notices | null>(null);
const FloorContext = createContext<((floor: HTMLElement | null) => void) | null>(null);

export type Standing = { message: string; detail: string };

// Pause timers on hover/focus or hidden page; resume remaining time, never reset it.
// standing is caller-owned and never timed.
export function ToastProvider({ standing, onReport, children }: { standing: Standing | null; onReport: () => void; children: ReactNode }) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [filed, setFiled] = useState<Filed[]>([]);
  const [held, setHeld] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [floor, setFloor] = useState<HTMLElement | null>(null);
  const [time] = useState(shownTime);
  const toasts = useMemo<Toasts>(() => {
    let next = 0;
    // The must-see notices still open, by their words: one said again while it stands is the same notice.
    const standing = new Map<string, () => void>();
    const add = (message: string, tone: Notice['tone'], { detail, action, report, rank, from }: Extra & { from?: From } = {}, undo = false) => {
      const key = ++next;
      // Not a speaker's words: a plugin or bot may quote the chat in them.
      if (tone === 'warn' && !from) noteProblem(detail ? `${message} ${detail}` : message);
      const must = rank === 'must';
      const words = `${tone}\n${message}\n${detail}`;
      const stood = must ? standing.get(words) : undefined;
      if (stood) return stood;
      const life = must ? 0 : lifeOf(tone, `${message}${detail ?? ''}`, action !== undefined);
      const close = () => {
        setNotices((all) => lineUp(all.filter((notice) => notice.key !== key), time.now()));
        if (!must) return;
        standing.delete(words);
        setFiled((all) => all.map((line) => (line.key === key ? { ...line, open: false, seen: true } : line)));
      };
      if (must) standing.set(words, close);
      // A speaker's words are filed as read even where a toast says them: of several said at once, some stand folded
      // behind the newest. Not a 되돌리기, which goes with its time.
      if (rank || (from && !action)) {
        // The same words from the same speaker, filed again, stay one line that counts them and comes to the front.
        const same = (line: Filed) => !line.open && !must && line.message === message && line.detail === detail && line.tone === tone && line.from?.name === from?.name;
        const line = (times: number): Filed => ({ key, message, detail, tone, from, action: action && { ...action, onClick: () => (close(), action.onClick()) }, close, at: Date.now(), times, open: must, seen: !rank });
        setFiled((all) => fileUp([line((all.find(same)?.times ?? 0) + 1), ...all.filter((each) => !same(each))]));
      }
      if (rank === 'quiet') return close;
      const keep = () => setNotices((all) => all.map((notice) => (notice.key === key ? { ...notice, ends: Infinity } : notice)));
      const pressed = action && { ...action, onClick: () => (close(), action.onClick()), ...(undo && { keys: SHORTCUTS.undoToast.keys }) };
      // Apart from action, since one of those waits its turn and is never merged, and a repeating failure must still merge.
      const offer = report && { label: REPORT_FAILURE, onClick: () => (close(), onReport()) };
      // The same words from the same speaker, said again while up, stay one notice that counts them and runs its time
      // again. One with an action is never merged: each carries its own 되돌리기.
      const repeats = (notice: Notice) => !action && !notice.action && notice.message === message && notice.detail === detail && notice.tone === tone && notice.from?.name === from?.name;
      // A speaker's other words in the same tone, said while its notice is up, become that notice's newest and bring it
      // to the front: a bot answers one press with several, and each as a notice of its own went behind the last and
      // was let go there, never drawn.
      const joins = (notice: Notice) => from !== undefined && !action && !notice.action && !must && !notice.must && notice.tone === tone && notice.from?.name === from.name;
      setNotices((all) => {
        const same = all.find(repeats);
        const run = same ? undefined : all.find(joins);
        const renewed = (notice: Notice) => (notice.ends === null ? null : Math.max(notice.ends, time.now() + life));
        const fresh: Notice = { key, message, detail, tone, action: pressed, offer, from, before: [], keep, close, undo, must, times: 1, life, ends: must ? Infinity : null };
        const joined = (notice: Notice): Notice => ({ ...notice, message, times: 1, life, before: [...notice.before, { message: notice.message, times: notice.times }].slice(-FILED), ends: renewed(notice) });
        const next = same ? all.map((notice) => (notice === same ? { ...notice, times: notice.times + 1, ends: renewed(notice) } : notice)) : run ? [joined(run), ...all.filter((notice) => notice !== run)] : [fresh, ...all];
        return lineUp(next, time.now());
      });
      return close;
    };
    const failed: Toasts['failed'] = (failure, prefix, words) => {
      if (failure.error !== 'storage-full' && (failure.error !== 'timeline-changed' || prefix)) add(prefix ?? describeFailure(failure, words), 'warn', { report: true, ...(prefix && { detail: describeFailure(failure, words) }) });
    };
    const settled: Toasts['settled'] = (write, prefix) => void write.then((result) => result.ok || failed(result, prefix));
    return {
      show: (message, extra) => void add(message, 'plain', extra),
      error: (message, extra) => void add(message, 'warn', extra),
      failed,
      settled,
      undoable: (message, undo, detail) => add(message, 'plain', { detail, action: { label: UNDO, onClick: () => { const undone = undo(); if (undone) settled(undone, UNDO_FAILED); } } }, true),
      said: (from, text, tone, rank, undo) => add(text, tone, { from, rank, ...(undo && { action: { label: UNDO, onClick: undo } }) }, undo !== undefined),
    };
  }, []);

  useEffect(() => {
    const seen = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);

  const stopped = held || hidden;
  useEffect(() => (stopped ? time.stop() : undefined), [stopped, time]);

  useEffect(() => {
    if (stopped) return;
    const soonest = Math.min(...notices.map(({ ends }) => ends ?? Infinity));
    // Only notices kept open or waiting are left, and those have no end yet.
    if (soonest === Infinity) return;
    const timer = setTimeout(() => setNotices((all) => lineUp(all.filter(({ ends }) => ends === null || ends > time.now()), time.now())), Math.max(0, soonest - time.now()));
    return () => clearTimeout(timer);
  }, [stopped, notices, time]);

  const shown = notices.slice(0, KEPT);
  // The newest 되돌리기 on screen; typing keeps the field's own undo.
  useShortcut('undoToast', (event) => {
    const newest = shown.find(({ undo }) => undo);
    if (typingForShortcut(event) || !newest) return false;
    newest.action!.onClick();
  });

  const box = useMemo<Notices>(() => ({
    filed,
    see: () => setFiled((all) => (all.some((line) => !line.seen && !line.open) ? all.map((line) => (line.open ? line : { ...line, seen: true })) : all)),
    clear: () => setFiled((all) => all.filter((line) => line.open)),
  }), [filed]);

  return (
    <ToastContext.Provider value={toasts}>
      <NoticesContext.Provider value={box}>
        <FloorContext.Provider value={setFloor}>{children}</FloorContext.Provider>
      </NoticesContext.Provider>
      <ToastStack
        items={[
          ...shown.map(({ key, message, detail, tone, action, offer, from, before, keep, close, must, times, life }) => ({
            key,
            toast: <Toast message={message} detail={detail} tone={tone} must={must} action={action ?? offer} times={times} from={from} before={before} onKeep={keep} onClose={close} life={life} paused={stopped} />,
            onClose: close,
          })),
          // Last: only the front one is drawn, and this one has no way to be put away.
          ...(standing ? [{ key: 'standing', toast: <Toast message={standing.message} detail={standing.detail} tone="plain" life={0} paused={stopped} /> }] : []),
        ]}
        waiting={notices.length - shown.length}
        held={held}
        onHold={setHeld}
        floor={floor}
      />
    </ToastContext.Provider>
  );
}

// The ref for what the toasts stand above while it is on screen: the chat's composer.
export function useToastFloor(): (floor: HTMLElement | null) => void {
  const setFloor = useContext(FloorContext);
  if (!setFloor) throw new Error('useToastFloor outside ToastProvider');
  return setFloor;
}

// 알림함's lines: the must-see ones still open, and what was filed past them.
export function useNotices(): Notices {
  const notices = useContext(NoticesContext);
  if (!notices) throw new Error('useNotices outside ToastProvider');
  return notices;
}

export function useToast(): Toasts {
  const toasts = useContext(ToastContext);
  if (!toasts) throw new Error('useToast outside ToastProvider');
  return toasts;
}

// Editor-history undo dies with its screen so it cannot mutate hidden drafts.
// Store-level undo (e.g. restore deleted items) may outlive screens through useToast.
export function useOwnUndo(): Toasts['undoable'] {
  const toasts = useToast();
  const [offered] = useState(() => new Set<() => void>());
  useEffect(
    () => () => {
      for (const withdraw of offered) withdraw();
      offered.clear();
    },
    [offered],
  );
  return (message, undo, detail) => {
    const withdraw = toasts.undoable(message, undo, detail);
    offered.add(withdraw);
    return withdraw;
  };
}
