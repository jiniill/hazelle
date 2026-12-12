import { vaultSubkey } from '../../vault/aead';
import type { VaultKey } from '../../vault/keys';
import { ObjectCodec } from '../store/object-codec';
import { codecValue } from '../store/object-codec-core';
import type { BrowserLogCache, LogWrite } from './device-cache';
import { PAGE_BUILD } from '../installation';
import type { LogEntry } from '../models/request-log';

// Across the account's chats; each chat's own bound is RequestLog's.
const DEVICE_LOG_ENTRIES = 200;

const address = (chat: string, call: string) => ({ id: call, kind: 'request-log', parent: chat });

// This device's copy of the request log, sealed under a key of its own and never sent anywhere. A build reads only the
// rows its own build wrote: an entry's shape follows the code, so a row of another build is gone, never upgraded. Writes
// wait out a burst (a reply's record, then its attachments); a page that closes within it loses that call.
export class DeviceLog {
  private readonly codec: Promise<ObjectCodec>;
  private readonly lifetime = new AbortController();
  private readonly dirty = new Map<string, { chat: string; call: string; entry: LogEntry | null }>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private writing = Promise.resolve();

  constructor(private readonly account: string, vaultKey: VaultKey, private readonly cache: BrowserLogCache) {
    // A request can contain the whole conversation. Keep compression off the input thread.
    this.codec = vaultSubkey(vaultKey, 'risu-alpha request log v1').then((key) => new ObjectCodec(account, key, 1));
  }

  // Oldest first; a row that cannot be read is left out.
  async read(chat: string): Promise<LogEntry[]> {
    const [codec, rows] = await Promise.all([this.codec, this.cache.read(chat)]);
    const opened = await Promise.all(rows.filter(([, row]) => row.build === PAGE_BUILD).map(async ([call, row]) => {
      const [entry] = await codec.open([{ ...address(chat, call), body: row.body }], this.lifetime.signal);
      return entry?.ok ? entry.value as LogEntry | undefined : undefined;
    }));
    return opened.filter((entry) => entry !== undefined).sort((a, b) => a.at - b.at);
  }

  put(chat: string, entry: LogEntry) {
    this.mark(chat, entry.receipt.id, entry);
  }

  drop(chat: string, call: string) {
    this.mark(chat, call, null);
  }

  private mark(chat: string, call: string, entry: LogEntry | null) {
    this.dirty.set(JSON.stringify([chat, call]), { chat, call, entry });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 500);
  }

  flush(): Promise<void> {
    clearTimeout(this.timer);
    const rows = [...this.dirty.values()];
    this.dirty.clear();
    if (!rows.length) return this.writing;
    this.writing = this.writing.then(async () => {
      const codec = await this.codec;
      const writes = await Promise.all(rows.map(async ({ chat, call, entry }): Promise<LogWrite> => {
        if (!entry) return { chat, call, row: null };
        const [sealed] = await codec.seal([{ ...address(chat, call), value: entry }], Infinity, this.lifetime.signal);
        return { chat, call, row: { account: this.account, at: entry.at, build: PAGE_BUILD, body: codecValue(sealed!)! } };
      }));
      await this.cache.write(writes, DEVICE_LOG_ENTRIES);
    }).catch(() => {});
    return this.writing;
  }

  async close(): Promise<void> {
    await this.flush();
    this.lifetime.abort();
    (await this.codec).close();
  }
}
