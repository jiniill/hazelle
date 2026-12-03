import { describe, expect, it, vi } from 'vitest';
import type { ApiResult } from '../api';
import { assetDataUrls, AssetUrls } from './assets';
import { ScopeUnavailable } from '../store/chat-scope';
import type { Files } from './files';
import type { ObjectStore } from '../store/store';

const asset = { name: 'smile', type: 'image/png', size: 1, file: { id: 'a', key: 'k' } };
const store = { get: () => ({ value: asset }), subscribe: () => () => {} } as unknown as ObjectStore;

function urlsReading(answers: ApiResult<Uint8Array<ArrayBuffer>>[]) {
  let reads = 0;
  const files = { read: () => Promise.resolve(answers[reads++]!) } as unknown as Files;
  const urls = new AssetUrls(store, files);
  return { urls, url: urls.watch().view().url, reads: () => reads };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('AssetUrls', () => {
  it('reads a file again after it failed on the way, and never after it was not found', async () => {
    const failed = urlsReading([{ ok: false, error: 'offline' }, { ok: true, data: new Uint8Array([1]) }]);
    failed.url('asset', 'x');
    await settled();
    failed.url('asset', 'x');
    await settled();
    expect(failed.reads()).toBe(2);
    expect(failed.url('asset', 'x')).toMatch(/^blob:/);

    const gone = urlsReading([{ ok: false, error: 'not-found' }]);
    gone.url('asset', 'x');
    await settled();
    expect(gone.url('asset', 'x')).toBeUndefined();
    expect(gone.reads()).toBe(1);
  });
});

it('evicts only inactive bytes, shares active pins, and reloads an evicted picture', async () => {
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  const read = vi.fn(async () => ({ ok: true as const, data: new Uint8Array(2) }));
  const store = { get: (_kind: string, id: string) => ({ value: { ...asset, file: { id, key: 'k' } } }), subscribe: () => () => {} } as unknown as ObjectStore;
  const urls = new AssetUrls(store, { read }, 2);
  const first = urls.watch().view();
  const second = urls.watch().view();
  const releaseFirst = first.hold();
  const releaseSecond = second.hold();
  first.url('asset', 'a');
  second.url('asset', 'a');
  second.url('asset', 'b');
  await settled();
  const a = first.url('asset', 'a')!;
  const b = second.url('asset', 'b')!;
  expect(read).toHaveBeenCalledTimes(2);
  releaseFirst();
  await settled();
  expect(revoke).not.toHaveBeenCalled();
  releaseSecond();
  await settled();
  expect(revoke).toHaveBeenCalledExactlyOnceWith(a);
  const idle = urls.watch().view();
  expect(idle.url('asset', 'b')).toBe(b);
  expect(idle.url('asset', 'a')).toBeUndefined();
  await settled();
  expect(read).toHaveBeenCalledTimes(3);
  expect(revoke).toHaveBeenCalledWith(b);
  urls.close();
  revoke.mockRestore();
});

it('defers removal revocation while mounted and supports strict-effect reactivation', async () => {
  let current: typeof asset | undefined = asset;
  let change!: Parameters<ObjectStore['subscribe']>[0];
  const store = {
    get: () => current && { value: current },
    subscribe: (listener: typeof change) => { change = listener; return () => {}; },
  } as unknown as ObjectStore;
  const read = vi.fn(async () => ({ ok: true as const, data: new Uint8Array(2) }));
  const urls = new AssetUrls(store, { read }, 2);
  const view = urls.watch().view();
  view.url('asset', 'x');
  view.hold()();
  const release = view.hold();
  await settled();
  const url = view.url('asset', 'x')!;
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  current = undefined;
  change([{ kind: 'asset', id: 'x', parent: 'character' }]);
  expect(view.url('asset', 'x')).toBeUndefined();
  expect(revoke).not.toHaveBeenCalled();
  release();
  await settled();
  expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
  urls.close();
  revoke.mockRestore();
});

it('reads a picture by its kind, so a 삽화 id is never looked up as an asset', async () => {
  const store = { get: (kind: string) => (kind === 'illustration' ? { value: { type: 'image/png', file: { id: 'f', key: 'k' } } } : null), subscribe: () => () => {} } as unknown as ObjectStore;
  const read = vi.fn(async () => ({ ok: true as const, data: new Uint8Array(1) }));
  const view = new AssetUrls(store, { read }).watch().view();
  view.url('illustration', 'x');
  await settled();
  expect([view.url('illustration', 'x'), view.url('asset', 'x'), read.mock.calls.length]).toEqual([expect.stringMatching(/^blob:/), undefined, 1]);
});

it('lets a picture go when a change reports it in a chat no longer held', async () => {
  let loaded = true;
  let change!: Parameters<ObjectStore['subscribe']>[0];
  const store = {
    get: () => { if (!loaded) throw new ScopeUnavailable('chat'); return { value: asset }; },
    subscribe: (listener: typeof change) => { change = listener; return () => {}; },
  } as unknown as ObjectStore;
  const urls = new AssetUrls(store, { read: async () => ({ ok: true, data: new Uint8Array(1) }) });
  const view = urls.watch().view();
  view.url('inlay', 'x');
  view.hold()();
  await settled();
  const picture = view.url('inlay', 'x');
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  try {
    loaded = false;
    change([{ kind: 'inlay', id: 'x', parent: 'chat' }]);
    expect(revoke).toHaveBeenCalledExactlyOnceWith(picture);
  } finally {
    urls.close();
    revoke.mockRestore();
  }
});

it('shows nothing for a picture a text names in a chat not held', async () => {
  const store = { get: () => { throw new ScopeUnavailable(null); }, subscribe: () => () => {} } as unknown as ObjectStore;
  const files = { read: vi.fn() } as unknown as Files;
  expect(new AssetUrls(store, files).watch().view().url('inlay', 'x')).toBeUndefined();
  expect(await assetDataUrls(store, files, [{ kind: 'inlay', id: 'x' }])).toEqual({ urls: new Map(), missing: 1 });
});

it('keeps a loaded picture pinned through StrictMode hold-release-hold with no inactive budget', async () => {
  const urls = new AssetUrls(store, { read: async () => ({ ok: true, data: new Uint8Array(1) }) }, 0);
  const view = urls.watch().view();
  view.url('asset', 'x');
  const release = view.hold();
  await settled();
  const picture = view.url('asset', 'x');
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  try {
    release();
    const replayedRelease = view.hold();
    await settled();
    expect(revoke).not.toHaveBeenCalled();
    expect(view.url('asset', 'x')).toBe(picture);
    replayedRelease();
    await settled();
    expect(revoke).toHaveBeenCalledExactlyOnceWith(picture);
  } finally {
    urls.close();
    revoke.mockRestore();
  }
});

it('reads the pictures for data URLs together and keeps their order', async () => {
  let reading = 0;
  let most = 0;
  const read = async ({ id }: { id: string }) => {
    most = Math.max(most, ++reading);
    await settled();
    reading--;
    return { ok: true as const, data: new Uint8Array([id.charCodeAt(0)]) };
  };
  const held = new Map([['one', 'a'], ['two', 'b']]);
  const store = { get: (_kind: string, id: string) => (held.has(id) ? { value: { ...asset, file: { id: held.get(id)!, key: 'k' } } } : undefined) } as unknown as ObjectStore;
  const found = await assetDataUrls(store, { read } as unknown as Files, [{ kind: 'asset', id: 'one' }, { kind: 'asset', id: 'gone' }, { kind: 'asset', id: 'two' }]);
  expect([...found.urls.keys()]).toEqual(['asset:one', 'asset:two']);
  expect(found.urls.get('asset:two')).toBe('data:image/png;base64,Yg==');
  expect(found.missing).toBe(1);
  expect(most).toBe(2);
});

it('moves a watch only once a file its view looked up has changed', async () => {
  const loads = new Map<string, (read: ApiResult<Uint8Array<ArrayBuffer>>) => void>();
  const store = { get: (_kind: string, id: string) => ({ value: { ...asset, file: { id, key: 'k' } } }), subscribe: () => () => {} } as unknown as ObjectStore;
  const read = ({ id }: { id: string }) => new Promise<ApiResult<Uint8Array<ArrayBuffer>>>((resolve) => loads.set(id, resolve));
  const urls = new AssetUrls(store, { read });
  const shows = urls.watch();
  const other = urls.watch();
  shows.view().url('asset', 'a');
  other.view().url('asset', 'b');
  const before = [shows.snapshot(), other.snapshot()];
  loads.get('a')!({ ok: true, data: new Uint8Array(1) });
  await settled();
  expect([shows.snapshot(), shows.snapshot(), other.snapshot()]).toEqual([before[0]! + 1, before[0]! + 1, before[1]]);
  urls.close();
});

it('tells its watchers once for pictures that land in separate tasks of one burst', async () => {
  const store = { get: (_kind: string, id: string) => ({ value: { ...asset, file: { id, key: 'k' } } }), subscribe: () => () => {} } as unknown as ObjectStore;
  const read = () => new Promise<ApiResult<Uint8Array<ArrayBuffer>>>((resolve) => setTimeout(() => resolve({ ok: true, data: new Uint8Array(1) })));
  const urls = new AssetUrls(store, { read });
  const told = vi.fn();
  urls.subscribe(told);
  const watch = urls.watch();
  const view = watch.view();
  view.url('asset', 'a');
  view.url('asset', 'b');
  const before = watch.snapshot();
  await settled();
  await settled();
  expect(told).toHaveBeenCalledOnce();
  expect(watch.snapshot()).toBe(before + 1);
  const shown = watch.view();
  expect([shown.url('asset', 'a'), shown.url('asset', 'b')]).toEqual([expect.stringMatching(/^blob:/), expect.stringMatching(/^blob:/)]);
  urls.close();
});
