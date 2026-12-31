import { act, useEffect } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { releaseMoved } from '../../runtime/installation';
import { recentProblems } from '../../runtime/diagnostics/diagnostics';
import { probeRoot } from '../ui/probe';
import { ScreenLoad, overlayChunk, screenChunk } from './ScreenLoad';

let failures = 0;
let waits = 0;
let retry: () => void;
let refresh: (() => void) | undefined;
let close: () => void;
vi.mock('../../runtime/installation', async (actual) => ({ ...(await actual<object>()), releaseMoved: vi.fn(async () => null) }));
vi.mock('../ui', () => ({
  Screen: ({ children }: { children: unknown }) => children,
  Intro: () => {
    failures++;
    return null;
  },
  Button: ({ children, onClick }: { children: string; onClick: () => void }) => {
    if (children === '다시 시도') retry = onClick;
    if (children === '새로고침') refresh = onClick;
    return null;
  },
  Dialog: ({ children, onClose }: { children: unknown; onClose: () => void }) => {
    close = onClose;
    return children;
  },
  Progress: () => {
    waits++;
    return null;
  },
}));

afterEach(() => vi.unstubAllGlobals());

it('keeps a screen that failed to its place, and draws the next place anew', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  let drawn = 0;
  const Broken = () => {
    throw new Error('broken');
  };
  const Fine = () => {
    drawn++;
    return null;
  };
  const root = probeRoot();
  await act(() => root.render(<ScreenLoad at="/a"><Broken /></ScreenLoad>));
  expect(failures).toBeGreaterThan(0);
  // The error that took the screen down reaches 문제 진단, which no window error event tells of.
  await vi.waitFor(() => expect(recentProblems().some(({ text }) => text.startsWith('화면 오류 · Error: broken'))).toBe(true));
  await act(() => root.render(<ScreenLoad at="/a"><Fine /></ScreenLoad>));
  expect(drawn).toBe(0);
  await act(() => root.render(<ScreenLoad at="/b"><Fine /></ScreenLoad>));
  expect(drawn).toBeGreaterThan(0);
  await act(() => root.unmount());
  quiet.mockRestore();
});

it('draws a started chunk that has arrived without suspending, and forgets a failed start so the next one loads again', async () => {
  const Done = vi.fn(() => null);
  const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ Done });
  const Screen = screenChunk(load, (module: { Done: typeof Done }) => module.Done);
  await Screen.start();
  await Screen.start();
  expect(load).toHaveBeenCalledTimes(2);
  const root = probeRoot();
  waits = 0;
  await act(() => root.render(<ScreenLoad><Screen /></ScreenLoad>));
  expect(waits).toBe(0);
  expect(Done).toHaveBeenCalledOnce();
  expect(load).toHaveBeenCalledTimes(2);
  await act(() => root.unmount());
});

it('shares an in-flight start and draws the latest props as soon as the chunk arrives', async () => {
  const Done = vi.fn<(props: { id: string }) => null>(() => null);
  let arrive!: () => void;
  const load = vi.fn(() => new Promise<{ Done: typeof Done }>((resolve) => { arrive = () => resolve({ Done }); }));
  const Screen = screenChunk(load, (module) => module.Done);
  const started = Screen.start();
  const root = probeRoot();
  waits = 0;
  await act(() => root.render(<Screen id="a" />));
  expect(waits).toBe(1);
  await act(() => root.render(<Screen id="b" />));
  expect(Done).not.toHaveBeenCalled();
  await act(async () => {
    arrive();
    await started;
  });
  expect(load).toHaveBeenCalledOnce();
  expect(Done.mock.calls.map(([props]) => props.id)).toEqual(['b']);
  await act(() => root.unmount());
});

it('offers reload on a failed panel and lets it close or retry without taking down its chat', async () => {
  const reload = vi.fn();
  vi.stubGlobal('location', { reload });
  refresh = undefined;
  const left = vi.fn();
  function Chat() {
    useEffect(() => left, []);
    return null;
  }
  const Done = vi.fn(() => null);
  const load = vi.fn().mockRejectedValueOnce(new Error('panel offline')).mockResolvedValue({ Done });
  const Panel = overlayChunk(load, (module: { Done: typeof Done }) => module.Done);
  const dismiss = vi.fn();
  const root = probeRoot();
  waits = failures = 0;
  await act(() => root.render(<ScreenLoad><Chat /><Panel onClose={dismiss} /></ScreenLoad>));
  expect(failures).toBe(0);
  expect(waits).toBe(0);
  expect(left).not.toHaveBeenCalled();
  expect(recentProblems().some(({ text }) => text.includes('panel offline'))).toBe(true);
  refresh!();
  expect(reload).toHaveBeenCalledOnce();
  close();
  expect(dismiss).toHaveBeenCalledOnce();
  await act(() => retry());
  expect(load).toHaveBeenCalledTimes(2);
  expect(Done).toHaveBeenCalledOnce();
  expect(left).not.toHaveBeenCalled();
  await act(() => root.unmount());
});

it('retries the whole page where it failed without navigating or reloading', async () => {
  const Done = vi.fn(() => null);
  const load = vi.fn().mockRejectedValueOnce(new Error('page offline')).mockResolvedValue({ Done });
  const Page = screenChunk(load, (module: { Done: typeof Done }) => module.Done);
  const root = probeRoot();
  failures = 0;
  await act(() => root.render(<ScreenLoad><Page /></ScreenLoad>));
  expect(failures).toBe(1);
  await act(() => retry());
  expect(Done).toHaveBeenCalledOnce();
  await act(() => root.unmount());
});

it('reloads a failed screen once for a release the server moved on to, and shows the failure otherwise', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  const held = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => held.set(key, value) });
  const reload = vi.fn();
  vi.stubGlobal('location', { reload });
  const Broken = () => {
    throw new Error('chunk gone');
  };
  const root = probeRoot();
  const fail = async (at: string) => {
    failures = 0;
    await act(() => root.render(<ScreenLoad at={at}><Broken /></ScreenLoad>));
    await act(async () => {});
    expect(failures).toBeGreaterThan(0);
  };
  await fail('/a');
  expect(reload).not.toHaveBeenCalled();
  vi.mocked(releaseMoved).mockResolvedValue('next');
  await fail('/b');
  expect(reload).toHaveBeenCalledOnce();
  // The reload landed on the same failure: it shows.
  await fail('/c');
  expect(reload).toHaveBeenCalledOnce();
  await act(() => root.unmount());
  quiet.mockRestore();
});
