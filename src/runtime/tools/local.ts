import { ChangeSignal } from '../../change-signal';
import { destination } from '../../contracts/target';
import type { HttpRequest } from '../../contracts/http';
import { LOCAL_WORKER } from '../../contracts/sandbox';
import { live } from '../../model/library';
import { toolId } from '../../model/tool';
import { isRecord } from '../../record';
import type { RelayFailure } from '../models/relay';
import type { ObjectStore } from '../store/store';
import { moduleWorker } from '../worker';
import { serviceAddress, serviceOf, type LocalReply, type LocalRequest } from './local-request';

function send(message: LocalRequest, signal: AbortSignal): Promise<LocalReply | null> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(null);
    const worker = moduleWorker(LOCAL_WORKER);
    const finish = (reply: LocalReply | null) => {
      signal.removeEventListener('abort', stop);
      worker.terminate();
      resolve(reply);
    };
    const stop = () => finish(null);
    signal.addEventListener('abort', stop, { once: true });
    worker.onerror = stop;
    worker.onmessageerror = stop;
    worker.onmessage = ({ data }: MessageEvent<LocalReply | null>) => finish(data);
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

  list(module: string, file: string): string[] {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(this.key(module)) ?? 'null');
      if (!isRecord(saved) || saved.file !== file || !Array.isArray(saved.origins)) return [];
      return saved.origins.filter((origin): origin is string => typeof origin === 'string' && serviceAddress(origin) === origin && !this.onServer(new URL(origin)));
    } catch { return []; }
  }

  private enabled(module: string, file: string) {
    const tool = this.store.get('tool', toolId(module))?.value;
    return !this.closing.aborted && tool?.file.id === file && tool.manifest.risu !== undefined && tool.manifest.uses.includes('network') && live(this.store.get('module', module))?.value.network === true;
  }

  set(module: string, file: string, text: string, allow: boolean): 'invalid' | 'provider' | 'disabled' | 'unavailable' | null {
    const origin = serviceAddress(text.trim());
    if (!origin) return 'invalid';
    if (this.onServer(new URL(origin))) return 'provider';
    if (allow && !this.enabled(module, file)) return 'disabled';
    const origins = new Set(this.list(module, file));
    if (allow) origins.add(origin);
    else if (!origins.delete(origin)) return null;
    try {
      if (origins.size) localStorage.setItem(this.key(module), JSON.stringify({ file, origins: [...origins] }));
      else localStorage.removeItem(this.key(module));
    } catch { return 'unavailable'; }
    this.changed();
    return null;
  }

  async test(module: string, file: string, origin: string): Promise<number | null> {
    const reply = await this.fetch(module, file, { url: origin, method: 'GET', headers: {}, body: null }, AbortSignal.timeout(10_000), true);
    return reply instanceof Response ? reply.status : null;
  }

  async fetch(module: string, file: string, request: HttpRequest, signal: AbortSignal, test = false): Promise<Response | RelayFailure> {
    const service = serviceOf(new URL(request.url));
    const allowed = () => service && this.enabled(module, file) && this.list(module, file).includes(service);
    if (!service || request.publicOnly || request.proxy) return { kind: 'app', code: 'not-public' };
    if (!allowed()) return { kind: 'app', code: 'local-not-allowed' };
    const stop = new AbortController();
    const check = () => { if (!allowed()) stop.abort(); };
    this.running.add(check);
    const until = AbortSignal.any([this.closing, signal, stop.signal, AbortSignal.timeout(300_000)]);
    try {
      const reply = await send({ service, request, test }, until).catch(() => null);
      if (until.aborted || !allowed()) return { kind: 'stopped' };
      if (!reply) return { kind: 'app', code: 'local-failed' };
      return new Response(reply.body, { status: reply.status, headers: reply.headers });
    } finally { this.running.delete(check); }
  }
}
