import { act, createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { probeRoot } from '../ui/probe';
import { pace, rested, revealCut, startPace, useReveal } from './useReveal';

it('shows new chunks and the saved reply even when the browser stops delivering animation frames', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const root = probeRoot();
  let shown: ReturnType<typeof useReveal>;
  function Reply({ text, live }: { text: string; live: boolean }) {
    shown = useReveal('reply', text, live);
    return null;
  }
  const render = (text: string, live = true) => act(() => root.render(createElement(Reply, { text, live })));
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  try {
    await render('');
    for (let i = 1; i <= 10; i++) {
      await render('가'.repeat(i));
      await wait(50);
    }
    expect(shown!.text.length).toBeGreaterThan(0);
    await render('가'.repeat(10) + ' 끝', false);
    await wait(500);
    expect(shown!).toEqual({ text: '가'.repeat(10) + ' 끝', revealing: false });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    await act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

describe('pace', () => {
  it('spreads each arrival over the measured wait for the next one, and ends one wait after the last', () => {
    let current = startPace(0, 0);
    let now = 0;
    const frames = (until: number) => {
      for (; now < until; now += 16) current = pace(current, current.total, now);
    };
    for (let arrival = 1; arrival <= 20; arrival++) {
      frames(arrival * 200);
      current = pace(current, arrival * 100, now);
    }
    expect(current.gap).toBeGreaterThan(190);
    expect(current.gap).toBeLessThan(201);
    frames(now + 100);
    expect(current.shown).toBeGreaterThan(1940);
    expect(current.shown).toBeLessThan(1960);
    frames(now + 120);
    expect(current.shown).toBe(2000);
    expect(pace(current, 1500, now).shown).toBe(1500);
  });

  it('moves on at a step that meets a new arrival too, as every step does when a draw takes longer than the gap', () => {
    let current = startPace(0, 0);
    for (let now = 60; now <= 3000; now += 60) current = pace(current, Math.floor(now / 50) * 100, now);
    expect(current.shown).toBeGreaterThan(current.total - 300);
  });
});

describe('rested', () => {
  it('lets the next frame follow a step drawn quickly, and holds the next step back after a slow one', () => {
    expect(rested({ at: 100, took: 6 }, 116)).toBe(true);
    expect(rested({ at: 100, took: 12 }, 116)).toBe(false);
    expect(rested({ at: 100, took: 12 }, 133)).toBe(true);
    expect(rested({ at: 100, took: 10_000 }, 400)).toBe(true);
  });
});

describe('revealCut', () => {
  it('never ends inside a tag, and leaves a < in prose alone', () => {
    const picture = '<div class="risu-inlay-image"><img src="blob:x"></div>\n';
    const img = picture.indexOf('<img');
    const close = picture.indexOf('</div>');
    expect(revealCut(picture, close + 1)).toBe(close);
    expect(revealCut(picture, close + 2)).toBe(close);
    expect(revealCut(picture, img + 8)).toBe(img);
    expect(revealCut(picture, close)).toBe(close);
    expect(revealCut(picture, picture.length)).toBe(picture.length);
    expect(revealCut('a < b and <3 more', 3)).toBe(3);
    expect(revealCut('a <3 more', 3)).toBe(3);
  });

  it('holds back a tag or a surrogate pair the reply has only half of yet', () => {
    const arrived = '가 <img src="blob:';
    expect(revealCut(arrived, arrived.length)).toBe(2);
    expect(revealCut('가\uD83D', 2)).toBe(1);
    expect(revealCut('a < b', 5)).toBe(5);
  });
});
