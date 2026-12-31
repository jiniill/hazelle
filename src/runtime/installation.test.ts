import { afterEach, expect, it, vi } from 'vitest';
import { reloadScreen, screenImport, watchScreenFiles } from './installation';

afterEach(() => vi.unstubAllGlobals());

it('retries every missed stylesheet and waits for all before importing, leaving only scripts to recheck on reload', async () => {
  const origin = 'https://example.test';
  const reload = vi.fn();
  const fetch = vi.fn().mockRejectedValue(new Error('offline'));
  const listen = vi.fn();
  const replacements = new Map<string, () => void>();
  class Link {
    cloneNode() { return new Link(this.rel, this.href); }
    replaceWith(next: { onload: () => void }) { replacements.set(this.href, next.onload); }
    constructor(readonly rel: string, readonly href: string) {}
  }
  vi.stubGlobal('location', { origin, reload });
  vi.stubGlobal('HTMLLinkElement', Link);
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('addEventListener', listen);
  watchScreenFiles();
  expect(listen).toHaveBeenCalledExactlyOnceWith('error', expect.any(Function), true);
  const fail = (target: Link) => listen.mock.calls[0]![1]({ target });
  const sheet = origin + '/assets/welcome-a.css';
  const second = origin + '/assets/shared-c.css';
  const script = origin + '/assets/chat-b.js';
  const error = new Error('Unable to preload CSS for ' + sheet);
  const request = vi.fn().mockImplementationOnce(async () => {
    fail(new Link('stylesheet', sheet));
    fail(new Link('stylesheet', second));
    fail(new Link('modulepreload', script));
    fail(new Link('modulepreload', script));
    fail(new Link('stylesheet', 'https://other.test/assets/other.css'));
    fail(new Link('modulepreload', origin + '/api/example.js'));
    fail(new Link('icon', origin + '/assets/icon.svg'));
    throw error;
  }).mockResolvedValue({});
  const open = screenImport(request);
  await expect(open()).rejects.toBe(error);
  const retry = open();
  expect(request).toHaveBeenCalledOnce();
  expect([...replacements.keys()]).toEqual([sheet, second]);
  replacements.get(sheet)!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(request).toHaveBeenCalledOnce();
  replacements.get(second)!();
  await expect(retry).resolves.toEqual({});
  expect(request).toHaveBeenCalledTimes(2);

  // Another screen that shares the sheet Vite took for loaded.
  fail(new Link('stylesheet', sheet));
  const sharing = vi.fn().mockResolvedValue({});
  const shared = screenImport(sharing)();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(sharing).not.toHaveBeenCalled();
  replacements.get(sheet)!();
  await expect(shared).resolves.toEqual({});
  expect(fetch).not.toHaveBeenCalled();
  await reloadScreen();
  const head = expect.objectContaining({ method: 'HEAD', cache: 'reload', redirect: 'error' });
  expect(fetch.mock.calls).toEqual([[script, head]]);
  expect(reload).toHaveBeenCalledOnce();
});
