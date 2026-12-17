import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(() => vi.unstubAllGlobals());

const done = (request: IDBRequest | IDBTransaction) => new Promise((resolve, reject) => {
  if (request instanceof IDBTransaction) request.oncomplete = resolve;
  else request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

it('keeps a version-2 cache’s rows when it adds the guest stores', async () => {
  const { database } = await import('./device-cache');
  const old = indexedDB.open('risu-alpha-objects', 2);
  old.onupgradeneeded = () => {
    old.result.createObjectStore('generations');
    old.result.createObjectStore('states');
    old.result.createObjectStore('objects').createIndex('scope', ['account', 'scope']);
  };
  const v2 = (await done(old)) as IDBDatabase;
  const tx = v2.transaction('objects', 'readwrite');
  tx.objectStore('objects').put({ id: 'kept', scope: '' }, ['account', 'kept']);
  await done(tx);
  v2.close();
  const db = await database();
  expect([...db.objectStoreNames].sort()).toEqual(['drafts', 'generations', 'guest-files', 'guest-heads', 'guest-objects', 'objects', 'request-logs', 'revisions', 'states', 'tool-files']);
  expect(await done(db.transaction('objects').objectStore('objects').get(['account', 'kept']))).toEqual({ id: 'kept', scope: '' });
});

it('retries a blocked cache upgrade without keeping its rejected promise or late connection', async () => {
  const old = indexedDB.open('risu-alpha-objects', 2);
  old.onupgradeneeded = () => {
    old.result.createObjectStore('generations');
    old.result.createObjectStore('states');
    old.result.createObjectStore('objects').createIndex('scope', ['account', 'scope']);
  };
  const v2 = (await done(old)) as IDBDatabase;
  const { database } = await import('./device-cache');
  const { DatabaseBlocked } = await import('../../vault/database');
  try {
    await expect(database()).rejects.toBeInstanceOf(DatabaseBlocked);
  } finally {
    v2.close();
  }
  const db = await database();
  expect(db.version).toBe(7);
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('risu-alpha-objects');
    req.onsuccess = () => resolve();
    req.onblocked = () => reject(new Error('A late or current connection stayed open'));
    req.onerror = () => reject(req.error);
  });
  expect((await database()).version).toBe(7);
});

it('adds drafts and request logs to a version-3 database, retaining account and guest data', async () => {
  const old = indexedDB.open('risu-alpha-objects', 3);
  old.onupgradeneeded = () => {
    const db = old.result;
    db.createObjectStore('generations');
    db.createObjectStore('states');
    db.createObjectStore('objects').createIndex('scope', ['account', 'scope']);
    db.createObjectStore('guest-heads');
    const objects = db.createObjectStore('guest-objects');
    objects.createIndex('rev', ['account', 'rev']);
    objects.createIndex('parent', ['account', 'parent', 'rev']);
    objects.createIndex('scope', ['account', 'scope', 'rev']);
    objects.createIndex('kind', ['account', 'kind', 'rev']);
    db.createObjectStore('guest-files');
  };
  const v3 = await done(old) as IDBDatabase;
  const stores = [...v3.objectStoreNames];
  const tx = v3.transaction(stores, 'readwrite');
  for (const store of stores) tx.objectStore(store).put({ kept: store }, ['account', 'kept']);
  await done(tx);
  v3.close();

  const { database } = await import('./device-cache');
  const db = await database();
  expect(db.version).toBe(7);
  expect([...db.objectStoreNames].sort()).toEqual(['drafts', 'request-logs', 'revisions', 'tool-files', ...stores].sort());
  for (const store of stores) {
    expect(await done(db.transaction(store).objectStore(store).get(['account', 'kept']))).toEqual({ kept: store });
  }
  expect([...db.transaction('guest-objects').objectStore('guest-objects').indexNames]).toEqual(['kind', 'parent', 'rev', 'scope']);
});

it('moves a version-5 feed state’s revisions to rows of their own, in the same generation', async () => {
  const old = indexedDB.open('risu-alpha-objects', 5);
  old.onupgradeneeded = () => {
    old.result.createObjectStore('generations');
    old.result.createObjectStore('states');
    old.result.createObjectStore('objects').createIndex('scope', ['account', 'scope']);
  };
  const v5 = await done(old) as IDBDatabase;
  const generation = { id: 'kept', timeline: 't' };
  const state = (cursor: number) => ({ cursor, complete: true, until: null, limits: null });
  const read = JSON.stringify({ kind: 'chat', list: true });
  const tx = v5.transaction(['generations', 'states'], 'readwrite');
  tx.objectStore('generations').put(generation, 'account');
  tx.objectStore('states').put({ ...state(4), heads: [['chat', 3]], revisions: [[read, 4]] }, ['account', '']);
  tx.objectStore('states').put({ ...state(3), heads: [], revisions: [] }, ['account', 'chat']);
  await done(tx);
  v5.close();

  const { deviceCache } = await import('./device-cache');
  const cache = deviceCache('account');
  expect(await cache.open()).toEqual({ generation, saved: { state: state(4), changes: [], revisions: { heads: [['chat', 3]], revisions: [[read, 4]] } } });
  expect(await cache.scopes(generation)).toEqual(new Map([['chat', state(3)]]));
});

it('keeps the generation rules MemoryCache keeps', async () => {
  const { deviceCache } = await import('./device-cache');
  const { GENERATION_STEPS, generationSteps } = await import('../testing/cache');
  expect(await generationSteps(deviceCache('contract'))).toEqual(GENERATION_STEPS);
});

it('pairs bulk chat cursors with their keys, leaving out the feed, other accounts and stale generations', async () => {
  const { deviceCache } = await import('./device-cache');
  const state = (cursor: number) => ({ cursor, complete: true, until: null, limits: null });
  const seed = async (id: string, chats: string[]) => {
    const cache = deviceCache(id);
    const generation = await cache.adopt((await cache.open()).generation, 'timeline');
    const scopes = chats.map((chat, index) => ({ chat, state: state(index + 1) }));
    await cache.write(generation, { changes: [], feed: state(9), raised: { heads: [], revisions: [] }, scopes });
    return { cache, generation };
  };
  const { cache, generation } = await seed('a', ['z', 'a', '한글']);
  await seed('b', ['other']);
  expect(await cache.scopes(generation)).toEqual(new Map([['z', state(1)], ['a', state(2)], ['한글', state(3)]]));
  await cache.clear(generation);
  await expect(cache.scopes(generation)).rejects.toThrow();
  await expect(cache.read(generation, 'z')).rejects.toThrow();
});

it('forgets only the account’s drafts and rejects its late writes', async () => {
  const { draftCache, forgetVault } = await import('./device-cache');
  const account = draftCache('account');
  const other = draftCache('other');
  await account.write([['chat', 'sealed']]);
  await other.write([['chat', 'other sealed']]);
  await forgetVault('account');
  await expect(account.write([['chat', 'late sealed']])).rejects.toThrow('This account was logged out');
  expect(await draftCache('account').read()).toEqual([]);
  expect(await other.read()).toEqual([['chat', 'other sealed']]);
});

it('keeps the account’s newest log rows across its chats, and forgets them with the account', async () => {
  const { forgetVault, logCache } = await import('./device-cache');
  const row = (at: number) => ({ account: 'account', at, build: null, body: `sealed ${at}` });
  const account = logCache('account');
  await account.write([{ chat: 'a', call: '1', row: row(1) }, { chat: 'b', call: '2', row: row(2) }, { chat: 'a', call: '3', row: row(3) }], 2);
  await logCache('other').write([{ chat: 'a', call: '1', row: { ...row(0), account: 'other' } }], 2);
  expect(await account.read('a')).toEqual([['3', row(3)]]);
  expect(await account.read('b')).toEqual([['2', row(2)]]);
  await account.write([{ chat: 'b', call: '4', row: row(3) }], 2);
  expect(await account.read('a')).toEqual([['3', row(3)]]);
  expect(await account.read('b')).toEqual([['4', row(3)]]);
  await account.write([{ chat: 'b', call: '4', row: null }], 2);
  expect(await account.read('b')).toEqual([]);
  await forgetVault('account');
  await expect(account.write([{ chat: 'a', call: '4', row: row(4) }], 2)).rejects.toThrow('This account was logged out');
  expect(await logCache('account').read('a')).toEqual([]);
  expect(await logCache('other').read('a')).toHaveLength(1);
});

it('separates sealed tool files by account and drops them on a timeline reset or logout, including late writes', async () => {
  const { database, deviceCache, forgetVault } = await import('./device-cache');
  const db = await database();
  const slot = { id: 'slot', rev: 3 };
  const stored = (account: string) => done(db.transaction('tool-files').objectStore('tool-files').get([account, slot.id]));
  async function save(account: string, byte: number) {
    const cache = deviceCache(account);
    const generation = await cache.adopt((await cache.open()).generation, 'timeline');
    await cache.write(generation, { changes: [{ ...slot, parent: 'module', kind: 'toolfile', body: 'sealed' }], raised: { heads: [], revisions: [] } });
    const binary = new Uint8Array([byte]);
    await cache.binary!(generation, slot, binary);
    expect(await stored(account)).toEqual(binary);
    return { cache, generation, binary };
  }
  const a = await save('a', 42);
  const b = await save('b', 12);
  expect(await a.cache.binary!(a.generation, slot)).toEqual(a.binary);
  await a.cache.clear(a.generation);
  expect(await stored('a')).toBeUndefined();
  await expect(a.cache.binary!(a.generation, slot, a.binary)).rejects.toThrow();
  expect(await stored('b')).toEqual(b.binary);
  await forgetVault('b');
  expect(await stored('b')).toBeUndefined();
  await expect(b.cache.binary!(b.generation, slot, b.binary)).rejects.toThrow();
  expect(await stored('a')).toBeUndefined();
});
