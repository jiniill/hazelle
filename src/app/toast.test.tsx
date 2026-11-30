import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { ToastProvider, useNotices, useOwnUndo, useToast, type Notices, type Toasts } from './toast';
import { probeRoot } from './ui/probe';

let shown: unknown[] = [];
let waiting = 0;
const report = vi.fn();
// shortcuts.ts lists PictureView's keys as it loads.
vi.mock('./ui', async () => ({
  STEP_KEYS: (await import('./ui/overlays/pages')).STEP_KEYS,
  ZOOM_KEYS: (await import('./ui/overlays/PictureView')).ZOOM_KEYS,
  Toast: () => null,
  ToastStack: (props: { items: unknown[]; waiting: number }) => {
    shown = props.items;
    waiting = props.waiting;
    return null;
  },
}));

type Shown = { message: string; detail?: string; times?: number; must?: boolean; life?: number; action?: { onClick: () => void }; onClose?: () => void };
const props = () => (shown as { toast: { props: Shown } }[]).map(({ toast }) => toast.props);

function provider() {
  let toasts: Toasts;
  let notices: Notices;
  function Probe() {
    toasts = useToast();
    notices = useNotices();
    return null;
  }
  const root = probeRoot();
  return {
    toasts: () => toasts,
    notices: () => notices,
    start: () => act(() => root.render(<ToastProvider standing={null} onReport={report}><Probe /></ToastProvider>)),
    end: async () => {
      await act(() => root.unmount());
      vi.unstubAllGlobals();
    },
  };
}

it('takes a screen\'s own 되돌리기 away when the screen is left', async () => {
  let undoable: Toasts['undoable'];
  function Editor() {
    undoable = useOwnUndo();
    return null;
  }
  const root = probeRoot();
  const render = (open: boolean) => root.render(<ToastProvider standing={null} onReport={report}>{open && <Editor />}</ToastProvider>);
  try {
    await act(() => render(true));
    await act(() => void undoable!('블록을 뺐어요.', () => {}));
    expect(shown).toHaveLength(1);
    await act(() => render(false));
    expect(shown).toHaveLength(0);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('offers 오류 제보 on a failure, still counting one said again as one notice', async () => {
  const { toasts, start, end } = provider();
  try {
    await start();
    const failure = { ok: false, error: 'network' } as const;
    await act(() => toasts().failed(failure));
    await act(() => toasts().failed(failure));
    expect(props()).toHaveLength(1);
    expect(props()[0]!.times).toBe(2);
    await act(() => props()[0]!.action!.onClick());
    expect(report).toHaveBeenCalledOnce();
    expect(props()).toHaveLength(0);
  } finally {
    await end();
  }
});

it('shows a speaker\'s own 되돌리기 as the app\'s, runs it once pressed, and takes the notice away when withdrawn', async () => {
  const { toasts, start, end } = provider();
  const undo = vi.fn();
  try {
    await start();
    const bot = { name: '잠깐 질문', face: null };
    let withdraw!: () => void;
    await act(() => { withdraw = toasts().said(bot, '삭제했어요.', 'plain', undefined, undo); toasts().said(bot, '삭제했어요.', 'plain', undefined, undo); });
    expect(props()).toEqual([expect.objectContaining({ message: '삭제했어요.', times: 1 }), expect.objectContaining({ message: '삭제했어요.', times: 1 })]);
    await act(() => (props()[0] as Shown & { action: { label: string; keys: unknown } }).action.onClick());
    expect(undo).toHaveBeenCalledTimes(1);
    expect((props()[0] as Shown & { action: { label: string; keys: unknown } }).action).toMatchObject({ label: '되돌리기', keys: expect.anything() });
    await act(() => withdraw());
    expect(props()).toEqual([]);
  } finally {
    await end();
  }
});

it('counts a notice said again while it is up, a speaker\'s words too, but shows every 되돌리기', async () => {
  const { toasts, start, end } = provider();
  try {
    await start();
    await act(() => { toasts().show('계정을 복원해서 다시 열었어요'); toasts().show('계정을 복원해서 다시 열었어요'); });
    expect(props()).toEqual([expect.objectContaining({ times: 2 })]);
    const bot = { name: '코요미', face: null };
    await act(() => { toasts().said(bot, '호감도가 올랐어요', 'plain'); toasts().said(bot, '호감도가 올랐어요', 'plain'); });
    expect(props()[0]).toEqual(expect.objectContaining({ message: '호감도가 올랐어요', times: 2 }));
    await act(() => { toasts().undoable('삭제했어요', () => {}); toasts().undoable('삭제했어요', () => {}); });
    expect(props().map(({ message }) => message)).toEqual(['삭제했어요', '삭제했어요', '호감도가 올랐어요']);
  } finally {
    await end();
  }
});

it('gathers a speaker\'s words said while its notice is up into that notice, in order behind the newest, and files each as read', async () => {
  const { toasts, notices, start, end } = provider();
  try {
    await start();
    const bot = { name: '미라', face: null };
    await act(() => { toasts().show('복사했어요'); for (const word of ['하나', '둘', '둘', '셋']) toasts().said(bot, word, 'plain'); });
    expect(props()).toEqual([expect.objectContaining({ message: '셋', times: 1, before: [{ message: '하나', times: 1 }, { message: '둘', times: 2 }] }), expect.objectContaining({ message: '복사했어요' })]);
    // Another tone, another speaker and a 되돌리기 each stand alone, and the gathered words wait their turn behind them.
    await act(() => { toasts().said(bot, '실패', 'warn'); toasts().said({ name: '주사위', face: null }, '6', 'plain'); toasts().said(bot, '삭제했어요', 'plain', undefined, () => {}); });
    expect(props().map(({ message }) => message)).toEqual(['삭제했어요', '6', '실패']);
    expect(waiting).toBe(1);
    expect(notices().filed.map(({ message, times, seen }) => ({ message, times, seen }))).toEqual([
      { message: '6', times: 1, seen: true },
      { message: '실패', times: 1, seen: true },
      { message: '셋', times: 1, seen: true },
      { message: '둘', times: 2, seen: true },
      { message: '하나', times: 1, seen: true },
    ]);
  } finally {
    await end();
  }
});

it('holds a must-see notice until it is closed, one notice however often it is said, and files it in 알림함 as open then past', async () => {
  vi.useFakeTimers();
  const { toasts, notices, start, end } = provider();
  try {
    await start();
    const say = () => toasts().show('새 버전이 나왔어요', { rank: 'must', action: { label: '새로고침', onClick: () => {} } });
    await act(() => void say());
    await act(() => void say());
    await act(() => vi.advanceTimersByTime(60_000));
    expect(props()).toEqual([expect.objectContaining({ message: '새 버전이 나왔어요', life: 0, must: true })]);
    expect(notices().filed).toMatchObject([{ message: '새 버전이 나왔어요', open: true, times: 1 }]);
    await act(() => props()[0]!.onClose!());
    expect(props()).toHaveLength(0);
    expect(notices().filed).toMatchObject([{ open: false, seen: true }]);
    await act(() => void say());
    expect(props()).toHaveLength(1);
  } finally {
    await end();
    vi.useRealTimers();
  }
});

it('files a quiet notice with no toast, the same words as one line counted, unread until 알림함 is seen and gone when cleared', async () => {
  const { toasts, notices, start, end } = provider();
  try {
    await start();
    const from = { name: '호감도 배지', face: null };
    await act(() => void toasts().said(from, '호감도가 올랐어요', 'plain', 'quiet'));
    await act(() => void toasts().said(from, '호감도가 올랐어요', 'plain', 'quiet'));
    await act(() => void toasts().show('플러그인 응답이 늦었어요', { rank: 'quiet' }));
    await act(() => void toasts().error('열린 채로 남는 알림', { rank: 'must' }));
    expect(props().map(({ message }) => message)).toEqual(['열린 채로 남는 알림']);
    expect(notices().filed).toMatchObject([{ open: true }, { message: '플러그인 응답이 늦었어요', seen: false }, { message: '호감도가 올랐어요', times: 2, from, seen: false }]);
    await act(() => notices().see());
    expect(notices().filed.map(({ seen }) => seen)).toEqual([false, true, true]);
    await act(() => notices().clear());
    expect(notices().filed).toMatchObject([{ message: '열린 채로 남는 알림', open: true }]);
  } finally {
    await end();
  }
});

it('keeps the account\'s standing notice behind what is said, since only the front one is drawn', async () => {
  let toasts: Toasts;
  function Probe() {
    toasts = useToast();
    return null;
  }
  const root = probeRoot();
  try {
    await act(() => root.render(<ToastProvider standing={{ message: '다시 연결하는 중이에요', detail: '' }} onReport={report}><Probe /></ToastProvider>));
    expect(props().map(({ message }) => message)).toEqual(['다시 연결하는 중이에요']);
    await act(() => void toasts!.show('복사했어요'));
    expect(props().map(({ message }) => message)).toEqual(['복사했어요', '다시 연결하는 중이에요']);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('lets a plain notice go past the three shown, but keeps a 되돌리기 waiting, its time stopped, until one ahead leaves', async () => {
  vi.useFakeTimers();
  const { toasts, start, end } = provider();
  try {
    await start();
    await act(() => { toasts().show('하나'); toasts().undoable('둘', () => {}); toasts().show('셋'); toasts().show('넷'); });
    expect(props().map(({ message }) => message)).toEqual(['넷', '셋', '둘']);
    await act(() => void toasts().show('다섯'));
    expect(props().map(({ message }) => message)).toEqual(['다섯', '넷', '셋']);
    expect(waiting).toBe(1);
    await act(() => { toasts().undoable('여섯', () => {}); toasts().undoable('일곱', () => {}); toasts().undoable('여덟', () => {}); });
    await act(() => vi.advanceTimersByTime(30_000));
    expect(props().map(({ message }) => message)).toEqual(['둘']);
    expect(waiting).toBe(0);
  } finally {
    await end();
    vi.useRealTimers();
  }
});

it('stops the notices\' time while the page is out of sight', async () => {
  vi.useFakeTimers();
  const { toasts, start, end } = provider();
  // probeRoot's stand-in document, given a visibility the test turns.
  let hidden = false;
  let seen = () => {};
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  Object.assign(document, { addEventListener: (type: string, listener: () => void) => type === 'visibilitychange' && (seen = listener) });
  const look = (away: boolean) => act(() => {
    hidden = away;
    seen();
  });
  try {
    await start();
    await act(() => void toasts().show('저장했어요'));
    await look(true);
    await act(() => vi.advanceTimersByTime(60_000));
    await look(false);
    expect(shown).toHaveLength(1);
    await act(() => vi.advanceTimersByTime(10_000));
    expect(shown).toHaveLength(0);
  } finally {
    await end();
    vi.useRealTimers();
  }
});

it('gives a notice that came up out of sight its own time, not the time the page was away', async () => {
  vi.useFakeTimers();
  const { toasts, start, end } = provider();
  let hidden = true;
  let seen = () => {};
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  Object.assign(document, { addEventListener: (type: string, listener: () => void) => type === 'visibilitychange' && (seen = listener) });
  try {
    await start();
    await act(() => vi.advanceTimersByTime(600_000));
    await act(() => void toasts().show('저장했어요'));
    await act(() => {
      hidden = false;
      seen();
    });
    expect(shown).toHaveLength(1);
    await act(() => vi.advanceTimersByTime(10_000));
    expect(shown).toHaveLength(0);
  } finally {
    await end();
    vi.useRealTimers();
  }
});

it('says a 되돌리기 whose restore failed, with the one prefix', async () => {
  const { toasts, start, end } = provider();
  try {
    await start();
    await act(() => void toasts().undoable('삭제했어요', async () => ({ ok: false, error: 'gone' })));
    await act(async () => props()[0]!.action!.onClick());
    expect(props()).toEqual([expect.objectContaining({ message: '되돌리지 못했어요.', detail: expect.any(String) })]);
  } finally {
    await end();
  }
});
