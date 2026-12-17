import { cachedDatabase } from '../../vault/database';
import type { SealedChange } from '../../contracts/objects';
import { lockVault } from '../../vault/device';
import { adoptable, cacheNewer, cacheRaises, cacheScope, GenerationChanged, REVISION_FIELDS, sameGeneration, type BinarySlot, type CachedFeed, type CachedScope, type CacheRevisions, type CacheState, type CacheWrite, type DeviceCache, type Generation } from '../store/object-cache';

const caches = new Map<string, BrowserCache>();
const draftCaches = new Map<string, BrowserDraftCache>();
const logCaches = new Map<string, BrowserLogCache>();
const STORES = ['generations', 'states', 'revisions', 'objects', 'tool-files'];

export function deviceCache(account: string): DeviceCache {
  let cache = caches.get(account);
  if (!cache) caches.set(account, (cache = new BrowserCache(account)));
  return cache;
}

export async function forgetVault(account: string, cache = deviceCache(account)): Promise<void> {
  if (cache instanceof BrowserCache) cache.forgotten = true;
  caches.delete(account);
  const drafts = draftCache(account);
  drafts.forgotten = true;
  draftCaches.delete(account);
  await Promise.all([lockVault(), cache.forget().catch(() => {}), drafts.forget().catch(() => {}), forgetLog(account)]);
}

// A guest that is discarded or becomes an account leaves no request text behind it.
export function forgetLog(account: string): Promise<void> {
  const log = logCache(account);
  log.forgotten = true;
  logCaches.delete(account);
  return log.forget().catch(() => {});
}

export function draftCache(account: string): BrowserDraftCache {
  let cache = draftCaches.get(account);
  if (!cache) draftCaches.set(account, (cache = new BrowserDraftCache(account)));
  return cache;
}

class BrowserDraftCache {
  forgotten = false;
  constructor(private readonly account: string) {}

  async read(): Promise<[string, string][]> {
    const tx = (await database()).transaction('drafts');
    const done = completed(tx);
    const store = tx.objectStore('drafts');
    const range = IDBKeyRange.bound([this.account], [this.account, []]);
    const keys = store.getAllKeys(range);
    const values = store.getAll(range);
    await done;
    return keys.result.map((key, index) => [(key as string[])[1]!, values.result[index] as string]);
  }

  async write(rows: readonly (readonly [string, string | null])[]): Promise<void> {
    const db = await database();
    // Encryption can finish after logout; never let that work recreate forgotten drafts.
    if (this.forgotten) throw new Error('This account was logged out');
    const tx = db.transaction('drafts', 'readwrite');
    const done = completed(tx);
    const store = tx.objectStore('drafts');
    for (const [key, body] of rows) {
      if (body === null) store.delete([this.account, key]);
      else store.put(body, [this.account, key]);
    }
    await done;
  }

  async forget(): Promise<void> {
    const tx = (await database()).transaction('drafts', 'readwrite');
    const done = completed(tx);
    tx.objectStore('drafts').delete(IDBKeyRange.bound([this.account], [this.account, []]));
    await done;
  }
}

export function logCache(account: string): BrowserLogCache {
  let cache = logCaches.get(account);
  if (!cache) logCaches.set(account, (cache = new BrowserLogCache(account)));
  return cache;
}

// One request-log entry of this device, sealed (runtime/device/device-log); build names the page build that wrote it.
export type LogRow = { account: string; at: number; build: string | null; body: string };
// A row to write under [account, chat, call], or null to delete it.
export type LogWrite = { chat: string; call: string; row: LogRow | null };

export class BrowserLogCache {
  forgotten = false;
  constructor(private readonly account: string) {}

  async read(chat: string): Promise<[string, LogRow][]> {
    const tx = (await database()).transaction('request-logs');
    const done = completed(tx);
    const store = tx.objectStore('request-logs');
    const range = IDBKeyRange.bound([this.account, chat], [this.account, chat, []]);
    const keys = store.getAllKeys(range);
    const values = store.getAll(range);
    await done;
    return keys.result.map((key, index) => [(key as string[])[2]!, values.result[index] as LogRow]);
  }

  // Past keep, the account's oldest rows go, whichever chat they are of.
  async write(rows: readonly LogWrite[], keep: number): Promise<void> {
    const db = await database();
    if (this.forgotten) throw new Error('This account was logged out');
    const tx = db.transaction('request-logs', 'readwrite');
    const done = completed(tx);
    const store = tx.objectStore('request-logs');
    for (const { chat, call, row } of rows) {
      if (row) store.put(row, [this.account, chat, call]);
      else store.delete([this.account, chat, call]);
    }
    // The log is bounded. Read its primary keys in time order in one request, without copying any sealed bodies.
    const oldest = store.index('recent').getAllKeys(IDBKeyRange.bound([this.account, -Infinity], [this.account, Infinity]));
    oldest.onsuccess = () => {
      const keys = oldest.result;
      for (let index = 0; index < keys.length - keep; index++) store.delete(keys[index]!);
    };
    await done;
  }

  async forget(): Promise<void> {
    const tx = (await database()).transaction('request-logs', 'readwrite');
    const done = completed(tx);
    tx.objectStore('request-logs').delete(IDBKeyRange.bound([this.account], [this.account, []]));
    await done;
  }
}

// Whether any account was opened in this browser and not logged out of: its cache stays until 로그아웃 forgets it.
export async function cachedAccounts(): Promise<boolean> {
  const tx = (await database()).transaction('generations');
  const counted = tx.objectStore('generations').count();
  return new Promise((resolve, reject) => {
    counted.onsuccess = () => resolve(counted.result > 0);
    counted.onerror = () => reject(counted.error);
  });
}

class BrowserCache implements DeviceCache {
  forgotten = false;
  constructor(private readonly account: string) {}

  async open(): Promise<{ generation: Generation; saved: CachedFeed | null }> {
    const { tx, done } = await this.transaction();
    let generation!: Generation;
    let saved: CachedFeed | null = null;
    const get = tx.objectStore('generations').get(this.account);
    get.onsuccess = () => {
      const stored = get.result as Generation | undefined;
      if (!stored) {
        generation = { id: crypto.randomUUID(), timeline: null };
        this.wipe(tx);
        tx.objectStore('generations').put(generation, this.account);
        return;
      }
      generation = stored;
      if (stored.timeline === null) return;
      const revisions: CacheRevisions = { heads: [], revisions: [] };
      for (const field of REVISION_FIELDS) {
        const range = IDBKeyRange.bound([this.account, field], [this.account, field, []]);
        const keys = tx.objectStore('revisions').getAllKeys(range);
        const values = tx.objectStore('revisions').getAll(range);
        values.onsuccess = () => { revisions[field] = keys.result.map((key, index) => [(key as string[])[2]!, values.result[index] as number]); };
      }
      this.scope(tx, '', (scope) => { saved = { ...scope, revisions }; });
    };
    await done;
    return { generation, saved };
  }

  async read(generation: Generation, chat: string): Promise<CachedScope | null> {
    const { tx, done } = await this.transaction('readonly');
    let saved: CachedScope | null = null;
    this.compare(tx, (stored) => sameGeneration(stored, generation), () => this.scope(tx, chat, (scope) => { saved = scope; }));
    await done;
    return saved;
  }

  async scopes(generation: Generation): Promise<Map<string, CacheState>> {
    const { tx, done } = await this.transaction('readonly');
    const found = new Map<string, CacheState>();
    this.compare(tx, (stored) => sameGeneration(stored, generation), () => {
      // Exclude the feed ('') and read each chat's cursor in key order without a round trip per chat.
      const range = IDBKeyRange.bound([this.account, ''], [this.account, []], true);
      const store = tx.objectStore('states');
      const keys = store.getAllKeys(range);
      const values = store.getAll(range);
      values.onsuccess = () => {
        keys.result.forEach((key, index) => found.set((key as [string, string])[1], values.result[index] as CacheState));
      };
    });
    await done;
    return found;
  }

  async write(generation: Generation, { changes, feed, raised, scopes }: CacheWrite): Promise<void> {
    const { tx, done } = await this.transaction();
    this.compare(tx, (stored) => sameGeneration(stored, generation), () => {
      const objects = tx.objectStore('objects');
      for (const row of changes) {
        const key = [this.account, row.id];
        const get = objects.get(key);
        get.onsuccess = () => {
          if (!cacheNewer(get.result as SealedChange | undefined, row)) return;
          if (row.kind === 'toolfile') tx.objectStore('tool-files').delete(key);
          objects.put({ ...row, account: this.account, scope: cacheScope(row) }, key);
        };
      }
      if (feed) tx.objectStore('states').put(feed, [this.account, '']);
      const revisions = tx.objectStore('revisions');
      for (const field of REVISION_FIELDS) {
        for (const [name, rev] of raised[field]) {
          const key = [this.account, field, name];
          const get = revisions.get(key);
          get.onsuccess = () => { if (cacheRaises(get.result as number | undefined, rev)) revisions.put(rev, key); };
        }
      }
      for (const scope of scopes ?? []) tx.objectStore('states').put(scope.state, [this.account, scope.chat]);
    });
    await done;
  }

  // One encrypted file per row, evicted with any change to that row. A late save from another tab must never
  // bring a deleted file back or replace a newer one.
  async binary(generation: Generation, { id, rev }: BinarySlot, put?: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
    const { tx, done } = await this.transaction(put ? 'readwrite' : 'readonly');
    const key = [this.account, id];
    let body: Uint8Array<ArrayBuffer> | null = null;
    this.compare(tx, (stored) => sameGeneration(stored, generation), () => {
      const current = tx.objectStore('objects').get(key);
      current.onsuccess = () => {
        const row = current.result as SealedChange | undefined;
        if (row?.kind !== 'toolfile' || row.rev !== rev || !row.body) return;
        const files = tx.objectStore('tool-files');
        if (put) files.put(put, key);
        else {
          const file = files.get(key);
          file.onsuccess = () => {
            const value: unknown = file.result;
            if (value instanceof Uint8Array && value.buffer instanceof ArrayBuffer) body = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
          };
        }
      };
    });
    await done;
    return body;
  }

  async clear(generation: Generation): Promise<Generation> {
    const { tx, done } = await this.transaction();
    const next = { id: crypto.randomUUID(), timeline: null };
    this.compare(tx, (stored) => stored?.id === generation.id, () => {
      this.wipe(tx);
      tx.objectStore('generations').put(next, this.account);
    });
    await done;
    return next;
  }

  async adopt(generation: Generation, timeline: string): Promise<Generation> {
    const { tx, done } = await this.transaction();
    const next = { id: generation.id, timeline };
    this.compare(tx, (stored) => adoptable(stored, generation, timeline), () => tx.objectStore('generations').put(next, this.account));
    await done;
    return next;
  }

  async forget(): Promise<void> {
    const db = await database();
    const tx = db.transaction(STORES, 'readwrite');
    const done = completed(tx);
    this.wipe(tx);
    tx.objectStore('generations').delete(this.account);
    await done;
  }

  // A logged-out tab's late cache work fails, as a broken cache does, and the tab stops caching.
  private async transaction(mode: IDBTransactionMode = 'readwrite') {
    const db = await database();
    if (this.forgotten) throw new Error('This account was logged out');
    const tx = db.transaction(STORES, mode);
    return { tx, done: completed(tx) };
  }

  // The generation is read and compared inside the transaction that acts on it; a mismatch aborts it whole.
  private compare(tx: IDBTransaction, matches: (stored: Generation | undefined) => boolean, act: () => void) {
    const get = tx.objectStore('generations').get(this.account);
    get.onsuccess = () => {
      if (matches(get.result as Generation | undefined)) return act();
      changed.add(tx);
      tx.abort();
    };
  }

  private scope(tx: IDBTransaction, chat: string, found: (scope: CachedScope) => void) {
    const state = tx.objectStore('states').get([this.account, chat]);
    const rows = tx.objectStore('objects').index('scope').getAll([this.account, chat]);
    rows.onsuccess = () => {
      if (state.result) found({ state: state.result as CachedScope['state'], changes: rows.result as SealedChange[] });
    };
  }

  private wipe(tx: IDBTransaction) {
    const range = IDBKeyRange.bound([this.account], [this.account, []]);
    tx.objectStore('states').delete(range);
    tx.objectStore('revisions').delete(range);
    tx.objectStore('objects').delete(range);
    tx.objectStore('tool-files').delete(range);
  }
}

// Transactions aborted because the stated generation was not the stored one.
const changed = new WeakSet<IDBTransaction>();

// Also a guest's own store (runtime/account/guest-store), the account's master rather than a copy of the server's.
// An account's page goes on without a blocked cache; the guest store cannot, so it surfaces the block.
export const database = cachedDatabase('risu-alpha-objects', 7, (req, event) => {
  const db = req.result;
  if (event.oldVersion === 0) {
    db.createObjectStore('generations');
    db.createObjectStore('states');
    db.createObjectStore('objects').createIndex('scope', ['account', 'scope']);
  }
  if (event.oldVersion < 3) {
    db.createObjectStore('guest-heads');
    const objects = db.createObjectStore('guest-objects');
    objects.createIndex('rev', ['account', 'rev']);
    objects.createIndex('parent', ['account', 'parent', 'rev']);
    objects.createIndex('scope', ['account', 'scope', 'rev']);
    objects.createIndex('kind', ['account', 'kind', 'rev']);
    db.createObjectStore('guest-files');
  }
  if (event.oldVersion < 4) db.createObjectStore('drafts');
  if (event.oldVersion < 5) db.createObjectStore('request-logs').createIndex('recent', ['account', 'at']);
  if (event.oldVersion < 6) splitRevisions(req.transaction!, db.createObjectStore('revisions'));
  if (event.oldVersion < 7) db.createObjectStore('tool-files');
});

// Every state held its revisions until version 6, the feed's alone filled; they move to rows of their own.
function splitRevisions(tx: IDBTransaction, revisions: IDBObjectStore) {
  const walk = tx.objectStore('states').openCursor();
  walk.onsuccess = () => {
    const at = walk.result;
    if (!at) return;
    const [account, chat] = at.key as [string, string];
    const { heads = [], revisions: reads = [], ...state } = at.value as CacheState & Partial<CacheRevisions>;
    if (chat === '') {
      for (const [name, rev] of heads) revisions.put(rev, [account, 'heads', name]);
      for (const [name, rev] of reads) revisions.put(rev, [account, 'revisions', name]);
    }
    at.update(state);
    at.continue();
  };
}

function completed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(changed.has(tx) ? new GenerationChanged() : tx.error);
  });
}
