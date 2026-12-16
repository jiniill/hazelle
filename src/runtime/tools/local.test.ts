import { expect, it, vi } from 'vitest';
import { sendBytes } from '../../tool-api/byte-stream';
import { LOCAL_WORKER } from '../../contracts/sandbox';
import { readToolFile } from '../../engine/import/risu-plugin';
import { toolId } from '../../model/tool';
import { setGrant } from '../library/pack';
import { testServer } from '../testing';
import { LocalServices } from './local';
import { serviceAddress, serviceOf, type LocalRequest } from './local-request';
import { importTool } from './store';

const server = testServer();
const origin = 'http://127.0.0.1:11434';
const request = { url: origin + '/v1/models', headers: {}, method: 'GET', body: null } as const;

it('registers only an explicit loopback host and port, excluding the open app and aliases for its own port', () => {
  vi.stubGlobal('location', new URL('http://localhost:4417/'));
  expect(serviceAddress(origin + '/')).toBe(origin);
  expect(serviceAddress('https://LOCALHOST:443')).toBe('https://localhost:443');
  expect(serviceOf(new URL('https://localhost/foo?q=1'))).toBe('https://localhost:443');
  for (const text of ['http://localhost', 'ftp://localhost:20', 'http://localhost:0', 'http://localhost:65536', 'http://localhost:*', 'http://127.0.0.1:4417', 'http://127.1:8000', 'http://192.168.0.1:3300', 'https://test.localhost:3300', 'http://localhost:1000@outside.org', 'http://user:pw@localhost:1000', origin + '/api', origin + '?q=foo', origin + '#abc', origin + '\\test']) {
    expect(serviceAddress(text), text).toBeNull();
  }
});

async function fixture() {
  const { accountId, store, files } = await server.account();
  const parse = (name: string) => {
    const read = readToolFile(new TextEncoder().encode('//@api 3.0\n//@name ' + name + '\nfetch(url)'));
    if (!read.ok) throw new Error('fixture');
    return read.tool;
  };
  const added = await importTool(store, files, parse('voice'));
  if (!added.ok) throw new Error(added.error);
  const module = added.data.id;
  const file = store.get('tool', toolId(module))!.value.file.id;
  const closing = new AbortController();
  const saved = new Map<string, string>();
  const calls: LocalRequest[] = [];
  const closed = vi.fn();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value), removeItem: (key: string) => saved.delete(key) });
  let worker!: Worker;
  vi.stubGlobal('Worker', class {
    constructor(url: string) { expect(url).toBe(LOCAL_WORKER); worker = this as unknown as Worker; }
    terminate() { closed(); }
    postMessage(call: LocalRequest) { calls.push(call); }
  });
  const services = new LocalServices(accountId, store, closing.signal, ['localhost:8080']);
  return { services, closing, store, files, module, file, accountId, saved, closed, calls, worker: () => worker };
}

it('scopes service grants to this browser, account, module, file and exact origin, keeping operator routes reserved', async () => {
  const { services, closing, store, module, file, accountId, saved, calls } = await fixture();
  try {
    expect(services.set(module, file, origin, true)).toBe('disabled');
    await setGrant(store, module, 'network', true);
    expect(services.set(module, file, 'http://localhost:8080', true)).toBe('provider');
    expect(services.set(module, file, origin, true)).toBeNull();
    expect(services.list(module, file)).toEqual([origin]);
    expect(services.list('other', file)).toEqual([]);
    expect(services.list(module, 'other')).toEqual([]);
    expect(new LocalServices(accountId, store, closing.signal).list(module, file)).toEqual([origin]);
    expect(new LocalServices('other', store, closing.signal).list(module, file)).toEqual([]);
    for (const url of ['https://127.0.0.1:11434', 'http://localhost:11434', 'http://127.0.0.1:11435', 'http://localhost:8080']) {
      expect(await services.fetch(module, file, { ...request, url }, closing.signal)).toEqual({ kind: 'app', code: 'local-not-allowed' });
    }
    expect(await services.fetch(module, file, { ...request, url: 'https://cdn.test' }, closing.signal)).toMatchObject({ code: 'not-public' });
    expect(await services.fetch(module, file, { ...request, publicOnly: true }, closing.signal)).toMatchObject({ code: 'not-public' });
    expect(calls).toEqual([]);
    expect(JSON.stringify([...saved])).not.toContain('/v1/models');
    expect(services.set(module, file, origin, false)).toBeNull();
    expect(saved.size).toBe(0);
  } finally { closing.abort(); }
});

it('fails closed if this browser cannot save grants or if their device record is malformed', async () => {
  const { services, closing, store, module, file, saved } = await fixture();
  try {
    await setGrant(store, module, 'network', true);
    expect(services.set(module, file, origin, true)).toBeNull();
    const key = [...saved.keys()][0]!;
    saved.set(key, JSON.stringify({ file, origins: ['*', 1, origin + '/path', 'http://other.test:1234'] }));
    expect(services.list(module, file)).toEqual([]);
    saved.set(key, 'bad data');
    expect(services.list(module, file)).toEqual([]);
    vi.stubGlobal('localStorage', undefined);
    expect(services.set(module, file, origin, true)).toBe('unavailable');
    expect(services.list(module, file)).toEqual([]);
  } finally { closing.abort(); }
});

it.each(['device', 'network', 'tab', 'file', 'close'])('ends an in-flight device call on a grant change or shutdown (%s)', async (why) => {
  const { services, closing, store, files, module, file, calls, closed, saved } = await fixture();
  try {
    await setGrant(store, module, 'network', true);
    expect(services.set(module, file, origin, true)).toBeNull();
    const pending = services.fetch(module, file, request, new AbortController().signal);
    expect(calls).toEqual([{ service: origin, request, test: false }]);
    if (why === 'device') services.set(module, file, origin, false);
    if (why === 'network') await setGrant(store, module, 'network', false);
    if (why === 'file') {
      const update = readToolFile(new TextEncoder().encode('//@api 3.0\n//@name voice\n//@version 2\nfetch(url)'));
      if (!update.ok) throw new Error('fixture');
      const savedTool = await importTool(store, files, update.tool);
      expect(savedTool).toMatchObject({ ok: true, data: { id: module } });
      expect(store.get('tool', toolId(module))!.value.file.id).not.toBe(file);
    }
    if (why === 'tab') {
      saved.clear();
      window.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
    }
    if (why === 'close') closing.abort();
    expect(await pending).toEqual({ kind: 'stopped' });
    expect(closed).toHaveBeenCalledOnce();
    expect(await services.fetch(module, file, request, closing.signal)).toMatchObject({ code: 'local-not-allowed' });
  } finally { closing.abort(); }
});

it('keeps old service grants limited to GET and POST until that address is explicitly extended', async () => {
  const { services, closing, store, module, file, calls, saved } = await fixture();
  try {
    await setGrant(store, module, 'network', true);
    services.set(module, file, origin, true);
    const other = 'http://localhost:8000';
    saved.set([...saved.keys()][0]!, JSON.stringify({ file, origins: [origin, other] }));
    expect(services.list(module, file)).toEqual([origin, other]);
    expect(services.edits(module, file, origin)).toBe(false);
    for (const method of ['PUT', 'PATCH', 'DELETE'] as const) {
      expect(await services.fetch(module, file, { ...request, method }, closing.signal)).toMatchObject({ code: 'local-upgrade' });
    }
    expect(calls).toHaveLength(0);
    const old = services.fetch(module, file, request, closing.signal);
    expect(calls).toHaveLength(1);
    services.set(module, file, origin, true);
    expect(services.edits(module, file, origin)).toBe(true);
    expect(services.edits(module, file, other)).toBe(false);
    const change = services.fetch(module, file, { ...request, method: 'PATCH' }, closing.signal);
    expect(calls[1]?.request.method).toBe('PATCH');
    services.set(module, file, origin, false);
    expect(await old).toEqual({ kind: 'stopped' });
    expect(await change).toEqual({ kind: 'stopped' });
  } finally { closing.abort(); }
});

it.each(['origin', 'network', 'worker', 'close'])('stops a pending read after the device service sent its headers on %s loss', async (why) => {
  const { services, closing, store, module, file, worker, closed } = await fixture();
  try {
    await setGrant(store, module, 'network', true);
    services.set(module, file, origin, true);
    const blocked = services.fetch(module, file, request, closing.signal);
    const { transfer, done } = sendBytes(new ReadableStream({ start(controller) { controller.enqueue(Uint8Array.of(1)); } }));
    const device = worker();
    device.onmessage!(new MessageEvent('message', { data: { status: 200, headers: [], body: transfer } }));
    const response = await blocked;
    if (!(response instanceof Response)) throw new Error('fixture');
    const reader = response.body!.getReader();
    expect((await reader.read()).value).toEqual(Uint8Array.of(1));
    const next = expect(reader.read()).rejects.toThrow(/abort|failed/i);
    if (why === 'origin') services.set(module, file, origin, false);
    if (why === 'network') await setGrant(store, module, 'network', false);
    if (why === 'worker') device.onerror!({} as ErrorEvent);
    if (why === 'close') closing.abort();
    await next;
    await done;
    expect(closed).toHaveBeenCalledOnce();
  } finally { closing.abort(); }
});
