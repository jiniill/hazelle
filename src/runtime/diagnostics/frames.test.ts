import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { frameFacts, slowness, stalls, watchFrames, type LongFrame } from './frames';

beforeEach(() => vi.stubGlobal('location', { origin: 'https://hazelle.app' }));
afterEach(() => vi.unstubAllGlobals());

const script = { duration: 100, forcedStyleAndLayoutDuration: 10, invokerType: 'event-listener', sourceURL: 'https://hazelle.app/assets/ChatScreen-AbC1.js', sourceCharPosition: 4821 };

it('names a frame\'s longest script by its place in the app\'s own bundle, and one from elsewhere by nothing', () => {
  const frame = { startTime: 1000, duration: 2400.4, blockingDuration: 2350, renderStart: 3000, scripts: [script, { ...script, duration: 1800, forcedStyleAndLayoutDuration: 900, invokerType: 'user-callback', sourceCharPosition: 77 }] };
  expect(frameFacts(frame, 2600)).toEqual({ ms: 2400, blocked: 2350, script: 1900, forced: 910, render: 400, scripts: 2, own: true, place: 'ChatScreen-AbC1.js:77', invoker: 'user-callback', recent: 2600 });
  const foreign = { ...frame, scripts: [{ ...script, sourceURL: 'chrome-extension://secret/translate.js', invokerType: 'SECRET#id.onclick' }] };
  expect(frameFacts(foreign, 0)).toMatchObject({ own: false, place: null, invoker: null });
  // Another site's file under the same path is not the app's either.
  expect(frameFacts({ ...frame, scripts: [{ ...script, sourceURL: 'https://plugin.example/assets/secret-name.js' }] }, 0)).toMatchObject({ own: false, place: null });
  expect(frameFacts({ ...frame, renderStart: 0, scripts: [] }, 0)).toMatchObject({ script: 0, render: 0, own: null, place: null, invoker: null });
});

it('calls a page frozen by one long frame and janky by the blocking of many short ones', () => {
  expect(slowness(2000, 0)).toBe('frozen');
  expect(slowness(300, 3000)).toBe('janky');
  expect(slowness(300, 2999)).toBeNull();
});

it('keeps a long gap on tab return apart from visible stalls, including a real freeze on return', () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', page);
  let deliver: (list: { getEntries: () => LongFrame[] }) => void;
  vi.stubGlobal('PerformanceObserver', class {
    static supportedEntryTypes = ['long-animation-frame'];
    constructor(read: typeof deliver) { deliver = read; }
    observe() {}
  });
  const slow = vi.fn();
  const long = vi.fn();
  watchFrames({ long, slow });
  const frame = (startTime: number, duration: number, blockingDuration: number, scripts: LongFrame['scripts'] = []) =>
    deliver({ getEntries: () => [{ startTime, duration, blockingDuration, renderStart: 0, scripts }] });
  const show = (visibilityState: DocumentVisibilityState) => {
    page.visibilityState = visibilityState;
    page.dispatchEvent(new Event('visibilitychange'));
    return performance.now();
  };
  frame(performance.now() - 1800, 1700, 1600);
  show('hidden');
  frame(performance.now(), 9000, 8900);
  const back = show('visible');
  frame(back - 5000, 2400, 2350);
  frame(back + 150, 604478, 140);
  expect(slow).toHaveBeenCalledExactlyOnceWith('resumed', expect.objectContaining({ ms: 604478, blocked: 140 }));
  expect(stalls()).toEqual({ count: 1, blocked: 1600, worst: 1700 });
  expect(long.mock.calls).toEqual([[1700]]);
  frame(back + 605000, 2200, 140);
  expect(slow).toHaveBeenLastCalledWith('frozen', expect.objectContaining({ recent: 140 }));
  show('hidden');
  const again = show('visible');
  frame(again, 3014, 2904);
  expect(slow).toHaveBeenLastCalledWith('frozen', expect.objectContaining({ recent: 2904 }));
  frame(again + 3100, 400, 300);
  expect(slow).toHaveBeenLastCalledWith('janky', expect.objectContaining({ recent: 3204 }));
  show('hidden');
  const layout = show('visible');
  frame(layout - 100, 80_000, 1300, [{ ...script, duration: 1250, forcedStyleAndLayoutDuration: 1100 }]);
  expect(slow).toHaveBeenLastCalledWith('frozen', expect.objectContaining({ forced: 1100, recent: 1300 }));
});
