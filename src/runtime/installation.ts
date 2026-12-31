import type { Release } from '../contracts/installation';
import { api, servedBuild } from './api';

// Written on <html> by the server (static.ts PageStamp), never compiled in: a tag in the chunks would rename most of them
// each release, and a tab left open would lose them with no change to the page. A server without a tag (dev, tests, a
// local docker build) writes neither, and then the page neither compares with the server nor says news.
const stamped = typeof document === 'undefined' ? {} : document.documentElement.dataset;
export const BUILT_VERSION: string | null = stamped['version'] ?? null;
export const PAGE_BUILD: string | null = stamped['build'] ?? null;

// Read the server's self-host marker before rendering, including signed-out pages. Dev defaults to hosted behavior.
let own = false;
export const selfHost = () => own;
export function markSelfHost(marked: boolean) {
  own = marked;
}

// What follows the app's own bundle in a script's address; null for an address anywhere else (an extension's, a
// plugin frame's, another site's), whose file names are not the app's to tell.
export function ownScript(url: string): string | null {
  const bundle = `${location.origin}/assets/`;
  return url.startsWith(bundle) ? url.slice(bundle.length) : null;
}

const missed = new Map<string, { link: HTMLLinkElement; retry?: Promise<void> }>();

export function watchScreenFiles() {
  addEventListener('error', ({ target }) => {
    if (!(target instanceof HTMLLinkElement) || (target.rel !== 'modulepreload' && target.rel !== 'stylesheet')) return;
    const file = ownScript(target.href);
    if (file && /^[\w.-]+\.(js|css)$/.test(file)) missed.set(target.href, { link: target });
  }, true);
}

// Vite remembers every failed stylesheet as preloaded but reports only the first. Concurrent retries share each link.
function retryStyles() {
  const loading: Promise<void>[] = [];
  for (const [url, file] of missed) {
    if (file.link.rel !== 'stylesheet') continue;
    file.retry ??= new Promise<void>((resolve, reject) => {
      const next = file.link.cloneNode() as HTMLLinkElement;
      next.onload = () => {
        missed.delete(url);
        resolve();
      };
      next.onerror = () => reject(new Error(`Unable to preload CSS for ${url}`));
      file.link.replaceWith(next);
    });
    loading.push(file.retry);
  }
  return Promise.all(loading);
}

export function screenImport<M>(load: () => Promise<M>) {
  let pending: Promise<M> | undefined;
  let retry = false;
  // A sheet still missing holds back only the retry: the fonts' would hold back every screen.
  return () => pending ??= (retry ? retryStyles() : retryStyles().catch(() => {})).then(load).catch((error: unknown) => {
    retry = true;
    pending = undefined;
    throw error;
  });
}

// WebKit can reuse a failed module request even across location.reload(). Revalidate only those files on a
// manual retry. A missing file or an offline server must not hold up the reload indefinitely.
export async function reloadScreen() {
  if (missed.size) {
    const signal = AbortSignal.timeout(2000);
    await Promise.allSettled([...missed.keys()].map((url) => fetch(url, { method: 'HEAD', cache: 'reload', redirect: 'error', signal })));
  }
  location.reload();
}

export const readRelease = () => api<Release>('GET', 'release');

// A deploy that changed the page: the server serves another build than this page's. A page with no build stamped
// compares with none.
export const movedOn = (served: string) => PAGE_BUILD !== null && served !== PAGE_BUILD;

// Asked of the server now: the build it serves when it moved on from this page's, null when it has not or the ask failed.
export async function releaseMoved(): Promise<string | null> {
  const asked = await readRelease();
  const served = servedBuild();
  return asked.ok && served !== null && movedOn(served) ? served : null;
}
