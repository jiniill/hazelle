import { afterEach, expect, it, vi } from 'vitest';
import { reloadScreen, screenImport, watchScreenFiles } from './installation';

afterEach(() => vi.unstubAllGlobals());

it('waits for a replacement stylesheet before retrying and rechecks only remaining misses on reload', async () => {
  const origin = 'https://example.test';
  const reload = vi.fn();
  const fetch = vi.fn().mockRejectedValue(new Error('offline'));
  const listen = vi.fn();
  let loaded!: () => void;
  class Link {
    cloneNode() { return new Link(this.rel, this.href); }
    replaceWith(next: { onload: () => void }) { loaded = next.onload; }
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
  const script = origin + '/assets/chat-b.js';
  fail(new Link('stylesheet', sheet));
  fail(new Link('modulepreload', script));
  fail(new Link('modulepreload', script));
  fail(new Link('stylesheet', 'https://other.test/assets/other.css'));
  fail(new Link('modulepreload', origin + '/api/example.js'));
  fail(new Link('icon', origin + '/assets/icon.svg'));
  const error = new Error('Unable to preload CSS for ' + sheet);
  const request = vi.fn().mockRejectedValueOnce(error).mockResolvedValue({});
  const open = screenImport(request);
  await expect(open()).rejects.toBe(error);
  const retry = open();
  expect(request).toHaveBeenCalledOnce();
  loaded();
  await expect(retry).resolves.toEqual({});
  expect(request).toHaveBeenCalledTimes(2);
  expect(fetch).not.toHaveBeenCalled();
  await reloadScreen();
  const head = expect.objectContaining({ method: 'HEAD', cache: 'reload', redirect: 'error' });
  expect(fetch.mock.calls).toEqual([[script, head]]);
  expect(reload).toHaveBeenCalledOnce();
});
