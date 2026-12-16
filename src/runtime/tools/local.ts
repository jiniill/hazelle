import { ChangeSignal } from '../../change-signal';
import { destination } from '../../contracts/target';
import type { ToolRequest } from '../../engine/script-api';
import { LIMITS } from '../../tool-api/limits';
import { readBytes } from '../../tool-api/byte-stream';
import { deviceMethod } from '../../tool-api/protocol';
import { LOCAL_WORKER } from '../../contracts/sandbox';
import { live } from '../../model/library';
import { toolId } from '../../model/tool';
import { isRecord } from '../../record';
import type { RelayFailure } from '../models/relay';
import type { ObjectStore } from '../store/store';
import { moduleWorker } from '../worker';
import { serviceAddress, serviceOf, type LocalReply, type LocalRequest } from './local-request';

function send(message: LocalRequest, signal: AbortSignal, end: () => void): Promise<Response | null> {
  return new Promise((resolve) => {
    if (signal.aborted) { end(); return resolve(null); }
    const worker = moduleWorker(LOCAL_WORKER);
    const finish = () => {
      signal.removeEventListener('abort', stop);
      worker.terminate();
      end();
    };
    const stop = () => { finish(); resolve(null); };
    signal.addEventListener('abort', stop, { once: true });
    worker.onerror = stop;
    worker.onmessageerror = stop;
    worker.onmessage = ({ data }: MessageEvent<LocalReply | null>) => {
      if (!data) return stop();
      signal.removeEventListener('abort', stop);
      // After headers the caller owns the response. A crashed worker must also settle a pending body read.
      const failed = new AbortController();
      worker.onerror = worker.onmessageerror = () => failed.abort(new TypeError('Device service worker failed'));
      const body = data.body ? readBytes(data.body, AbortSignal.any([signal, failed.signal]), finish) : null;
      if (!body) finish();
      resolve(new Response(body, { status: data.status, headers: data.headers }));
    };
    try { worker.postMessage(message); } catch { stop(); }
  });
}

// Grants are a device preference. Changes to the installed file, the account or the saved network consent
// invalidate them for calls. A service never receives a request to discover what is running on the device.
export class LocalServices {
  private readonly changes = new ChangeSignal();
  private revision = 0;
  readonly subscribe = this.changes.subscribe;
  readonly snapshot = () => this.revision;
  private readonly running = new Set<() => void>();

  constructor(
    private readonly account: string,
    private readonly store: ObjectStore,
    private readonly closing: AbortSignal,
    private readonly providers: readonly string[] = [],
  ) {
    const stop = store.subscribe((changes) => {
      if (this.running.size && changes.some(({ kind }) => kind === 'module' || kind === 'tool')) this.check();
    });
    if (typeof window !== 'undefined') window.addEventListener('storage', ({ key }) => {
      if (key === null || key.startsWith(this.key(''))) this.changed();
    }, { signal: closing });
    closing.addEventListener('abort', () => { stop(); this.changes.clear(); }, { once: true });
  }

  private check() { for (const recheck of this.running) recheck(); }

  private changed() {
    this.check();
    this.revision++;
    this.changes.notify();
  }

  private key(module: string) { return `hazelle:services:${this.account}:${module}`; }

  // A self-hosted installation's named providers already have a route and must never switch devices implicitly.
  onServer(url: URL) { return this.providers.includes(destination(url)); }

  // Addresses saved before device editing was offered keep only their original GET and POST access.
  private grants(module: string, file: string): Map<string, boolean> {
    const grants = new Map<string, boolean>();
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(this.key(module)) ?? 'null');
      if (!isRecord(saved) || saved.file !== file || !Array.isArray(saved.origins)) return grants;
      const edits = new Set(Array.isArray(saved.edits) ? saved.edits : []);
      for (const origin of saved.origins) {
        if (typeof origin === 'string' && serviceAddress(origin) === origin && !this.onServer(new URL(origin))) grants.set(origin, edits.has(origin));
      }
    } catch { grants.clear(); }
    return grants;
  }

  list(module: string, file: string) { return [...this.grants(module, file).keys()]; }
  edits(module: string, file: string, origin: string) { return this.grants(module, file).get(origin) === true; }

  private enabled(module: string, file: string) {
    const tool = this.store.get('tool', toolId(module))?.value;
    return !this.closing.aborted && tool?.file.id === file && tool.manifest.risu !== undefined && tool.manifest.uses.includes('network') && live(this.store.get('module', module))?.value.network === true;
  }

  set(module: string, file: string, text: string, allow: boolean): 'invalid' | 'provider' | 'disabled' | 'unavailable' | null {
    const origin = serviceAddress(text.trim());
    if (!origin) return 'invalid';
    if (this.onServer(new URL(origin))) return 'provider';
    if (allow && !this.enabled(module, file)) return 'disabled';
    const origins = this.grants(module, file);
    if (allow) origins.set(origin, true);
    else if (!origins.delete(origin)) return null;
    try {
      if (origins.size) localStorage.setItem(this.key(module), JSON.stringify({ file, origins: [...origins.keys()], edits: [...origins.keys()].filter((url) => origins.get(url)) }));
      else localStorage.removeItem(this.key(module));
    } catch { return 'unavailable'; }
    this.changed();
    return null;
  }

  async test(module: string, file: string, origin: string): Promise<number | null> {
    const reply = await this.fetch(module, file, { url: origin, method: 'GET', headers: {}, body: null }, AbortSignal.timeout(10_000), true);
    return reply instanceof Response ? reply.status : null;
  }

  async fetch(module: string, file: string, request: ToolRequest, signal: AbortSignal, test = false): Promise<Response | RelayFailure> {
    const service = serviceOf(new URL(request.url));
    if (!service || request.publicOnly || request.proxy) return { kind: 'app', code: 'not-public' };
    const refusal = () => {
      const edits = this.grants(module, file).get(service);
      if (edits === undefined || !this.enabled(module, file)) return 'local-not-allowed';
      return deviceMethod(request.method) && !edits ? 'local-upgrade' : null;
    };
    const code = refusal();
    if (code) return { kind: 'app', code };
    const stop = new AbortController();
    const check = () => { if (refusal()) stop.abort(); };
    this.running.add(check);
    const end = () => { this.running.delete(check); };
    const until = AbortSignal.any([this.closing, signal, stop.signal, AbortSignal.timeout(LIMITS.responseMs.value)]);
    const reply = await send({ service, request, test }, until, end).catch(() => { end(); return null; });
    check();
    if (until.aborted) return { kind: 'stopped' };
    return reply ?? { kind: 'app', code: 'local-failed' };
  }
}
