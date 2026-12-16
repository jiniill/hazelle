import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { readToolFile } from '../../engine/import/risu-plugin';
import { fileId } from '../../vault/files';
import { deviceCache } from '../device/device-cache';
import { Files } from '../files/files';
import { serverBackend } from '../store/backend';
import { testServer } from '../testing';
import { deleteToolData, importTool, setToolData, toolData } from './store';

const server = testServer();

it('seeds the browser with sealed plugin files, reuses them after reopen, repairs corrupt copies and evicts previous revisions', async () => {
  const { accountId, vaultKey, open } = await server.account();
  const cache = deviceCache(accountId);
  const store = await open(vaultKey, cache);
  expect(await store.pull()).toBeNull();
  const backend = serverBackend();
  const read = vi.spyOn(backend, 'readFile');
  const files = new Files(backend, store);
  const plugin = readToolFile(new TextEncoder().encode('//@api 3.0\n//@name local-model\n'));
  if (!plugin.ok) throw new Error('fixture');
  const installed = await importTool(store, files, plugin.tool);
  if (!installed.ok) throw new Error(installed.error);
  const module = installed.data.id;
  const value = new Uint8Array([20, 40, 60]);
  expect((await setToolData({ store, files }, module, 'local:model', value)).ok).toBe(true);
  const row = store.children('toolfile', module)[0]!;
  const sealed = await store.cachedBinary(row);
  expect(await fileId(sealed!)).toBe(row.value.file.id);
  expect(sealed).not.toEqual(value);

  const second = await open(vaultKey, cache);
  const next = { store: second, files: new Files(backend, second) };
  const load = () => toolData(next, module, 'local:model');
  expect(await load()).toEqual({ ok: true, data: value });
  expect(read).not.toHaveBeenCalled();
  await second.cachedBinary(row, new Uint8Array([1, 2, 3]));
  expect(await load()).toEqual({ ok: true, data: value });
  expect(await load()).toEqual({ ok: true, data: value });
  expect(read).toHaveBeenCalledOnce();

  const changed = new Uint8Array([70, 80, 90]);
  await setToolData(next, module, 'local:model', changed);
  await store.cachedBinary(row, sealed!);
  expect(await store.cachedBinary(row)).toBeNull();
  expect(await load()).toEqual({ ok: true, data: changed });
  expect(read).toHaveBeenCalledOnce();
  const latest = second.children('toolfile', module)[0]!;
  await deleteToolData(second, module, 'local:model');
  expect(await second.cachedBinary(latest)).toBeNull();
  expect(await load()).toEqual({ ok: true, data: undefined });
});

it('keeps the file and account usable when the browser refuses to cache it', async () => {
  const { accountId, vaultKey, open } = await server.account();
  const cache = deviceCache(accountId);
  const store = await open(vaultKey, cache);
  await store.pull();
  const files = new Files(serverBackend(), store);
  const plugin = readToolFile(new TextEncoder().encode('//@api 3.0\n//@name full\n'));
  if (!plugin.ok) throw new Error('fixture');
  const added = await importTool(store, files, plugin.tool);
  if (!added.ok) throw new Error(added.error);
  const module = added.data.id;
  const fail = vi.spyOn(cache, 'binary').mockRejectedValue(new Error('quota'));
  const value = new Uint8Array([10, 20]).buffer;
  expect((await setToolData({ store, files }, module, 'local:model', value)).ok).toBe(true);
  expect(await toolData({ store, files }, module, 'local:model')).toEqual({ ok: true, data: value });
  expect(fail).toHaveBeenCalled();
  fail.mockRestore();
  await setToolData({ store, files }, module, 'text', 'saved');
  await store.cachedBinary(store.children('toolfile', module)[0]!);
  const fresh = await open(vaultKey, cache);
  expect(await toolData({ store: fresh, files }, module, 'text')).toEqual({ ok: true, data: 'saved' });
});
