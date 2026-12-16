import { describe, expect, it, vi } from 'vitest';
import { readToolFile, TOOL_READER } from '../../engine/import/risu-plugin';
import { readTool } from '../../engine/import/tool';
import { without } from '../../model/fields';
import { toolId } from '../../model/tool';
import { setModuleDeleted } from '../library/modules';
import { purgeNow } from '../library/removal';
import { exportBackup, readBackup, restoreBackup } from '../testing/backup';
import { testServer } from '../testing';
import { LIMITS } from '../../tool-api/limits';
import { deleteToolData, exportTool, importTool, readToolAsset, removeToolBinary, rereadTool, saveToolAsset, saveToolChat, setToolData, setToolSettings, toolBadges, toolChatData, toolChatKeys, toolData, toolDataId, toolKeys, ToolStorage, undoToolImport } from './store';
import { CLAIM_SETTLE_MS } from '../../contracts/files';
import type { Files } from '../files/files';

const server = testServer();
// The sweep a removal for good starts is runtime/files/files' to test.
const unswept = { sweep: async () => {} } as unknown as Files;
const source = (version = '1.0', uses = '') => {
  const result = readTool(new TextEncoder().encode(`//@api 1\n//@name notes\n//@author jin\n//@version ${version}\n${uses}//@setting {"key":"title","type":"text","label":"제목","default":"메모"}\nhazelle.on('message', () => {});`));
  if (!result.ok) throw new Error('fixture');
  return result.tool;
};

describe('tool storage', () => {
  it('updates the identity in place, retaining data and settings, resetting only expanded consent and dropping a pick for a model no longer declared', async () => {
    const { store, files } = await server.account();
    const added = await importTool(store, files, source());
    if (!added.ok) throw new Error(added.error);
    const module = added.data.id;
    expect((await setToolSettings({ store }, module, { title: 'mine' })).ok).toBe(true);
    await setToolData({ store, files }, module, 'note', { text: 'hello' });
    await store.update('module', module, (current) => ({ ...current, botModels: true }));
    const updated = await importTool(store, files, source('1.1', '//@uses model\n'));
    if (!updated.ok) throw new Error(updated.error);
    expect(updated.data.id).toBe(module);
    expect(store.list('module')).toHaveLength(1);
    expect(store.get('module', module)!.value.botModels).toBeUndefined();
    expect(store.get('tool', toolId(module))!.value.settings).toEqual({ title: 'mine' });
    expect(await toolData({ store, files }, module, 'note')).toEqual({ ok: true, data: { text: 'hello' } });
    const picked = { connection: 'c', model: 'm' };
    await store.update('module', module, (current) => ({ ...current, botModels: false, models: { sorter: picked, writer: picked } }));
    await importTool(store, files, source('1.2', '//@model sorter 선별\n'));
    expect(store.get('module', module)!.value).toMatchObject({ botModels: false, models: { sorter: picked } });
    expect(store.get('module', module)!.value.models).not.toHaveProperty('writer');
    await store.update('module', module, (current) => ({ ...current, botModels: true, takesMemory: false }));
    await importTool(store, files, source('1.3', '//@uses model\n//@uses memory\n'));
    expect(store.get('module', module)!.value).toMatchObject({ botModels: true });
    expect(store.get('module', module)!.value.takesMemory).toBeUndefined();
    await store.update('module', module, (current) => ({ ...current, takesMemory: true }));
    await importTool(store, files, source('1.4', '//@uses model\n//@uses memory\n//@uses embed\n'));
    expect(store.get('module', module)!.value.botModels).toBeUndefined();
    expect(store.get('module', module)!.value.takesMemory).toBe(true);
    await store.update('module', module, (current) => ({ ...current, botModels: true, network: false }));
    await importTool(store, files, source('1.5', '//@uses model\n//@uses memory\n//@uses embed\n//@uses network\n'));
    expect(store.get('module', module)!.value).toMatchObject({ botModels: true, takesMemory: true });
    expect(store.get('module', module)!.value.network).toBeUndefined();
    await undoToolImport(store, module, updated.data.previous!, updated.data.answered);
    expect(store.get('tool', toolId(module))!.value.manifest.version).toBe('1.0');
    expect(await files.read(store.get('tool', toolId(module))!.value.file)).toEqual({ ok: true, data: source().bytes });
    expect(store.get('tool', toolId(module))!.value.settings.title).toBe('mine');
    const next = source('3');
    next.manifest.settings = [{ key: 'new', type: 'switch', label: 'New', default: true }];
    const replaced = await importTool(store, files, next);
    if (!replaced.ok) throw new Error(replaced.error);
    expect(store.get('tool', toolId(module))!.value.settings).toEqual({ title: 'mine', new: true });
    await undoToolImport(store, module, replaced.data.previous!, replaced.data.answered);
    expect(store.get('tool', toolId(module))!.value.settings.title).toBe('mine');
  });

  it('saves what an install answered with its code, on a new plugin and for the grants a version adds, and asks those again once undone', async () => {
    const { store, files } = await server.account();
    const added = await importTool(store, files, source('1.0', '//@uses model\n//@uses network\n'), undefined, { model: true, network: false });
    if (!added.ok) throw new Error(added.error);
    const module = added.data.id;
    const answers = () => store.get('module', module)!.value;
    expect(answers()).toMatchObject({ botModels: true, network: false });
    expect(answers().takesMemory).toBeUndefined();
    const updated = await importTool(store, files, source('1.1', '//@uses model\n//@uses network\n//@uses memory\n'), undefined, { memory: true });
    if (!updated.ok) throw new Error(updated.error);
    expect(answers()).toMatchObject({ botModels: true, network: false, takesMemory: true });
    await undoToolImport(store, module, updated.data.previous!, updated.data.answered);
    expect(answers()).toMatchObject({ botModels: true, network: false });
    expect(answers().takesMemory).toBeUndefined();
  });

  it('carries manifest displayName and description on update and undo only where the user has not edited them away', async () => {
    const { store, files } = await server.account();
    const added = await importTool(store, files, source('1.0', '//@display-name 첫 이름\n//@description 첫 설명\n'));
    if (!added.ok) throw new Error(added.error);
    const module = added.data.id;
    expect(store.get('module', module)!.value).toMatchObject({ name: '첫 이름', description: '첫 설명' });

    const updated = await importTool(store, files, source('1.1', '//@display-name 새 이름\n//@description 새 설명\n'));
    if (!updated.ok) throw new Error(updated.error);
    expect(store.get('module', module)!.value).toMatchObject({ name: '새 이름', description: '새 설명' });

    await undoToolImport(store, module, updated.data.previous!, updated.data.answered);
    expect(store.get('module', module)!.value).toMatchObject({ name: '첫 이름', description: '첫 설명' });

    // A user-edited name stays untouched while an unedited description still follows the manifest and its undo.
    await store.update('module', module, (current) => ({ ...current, name: '내 이름' }));
    const keptName = await importTool(store, files, source('1.2', '//@display-name 또 새 이름\n//@description 두 번째 설명\n'));
    if (!keptName.ok) throw new Error(keptName.error);
    expect(store.get('module', module)!.value).toMatchObject({ name: '내 이름', description: '두 번째 설명' });

    await undoToolImport(store, module, keptName.data.previous!, keptName.data.answered);
    expect(store.get('module', module)!.value).toMatchObject({ name: '내 이름', description: '첫 설명' });

    // An edit made after the update also survives undoing that update.
    const third = await importTool(store, files, source('1.3', '//@display-name 셋째 이름\n//@description 셋째 설명\n'));
    if (!third.ok) throw new Error(third.error);
    await store.update('module', module, (current) => ({ ...current, description: '내 메모' }));
    await undoToolImport(store, module, third.data.previous!, third.data.answered);
    expect(store.get('module', module)!.value).toMatchObject({ name: '내 이름', description: '내 메모' });
  });

  it('saves a reading of the stored file that differs as an update of that file, asking the grants it adds, and writes nothing for the same reading or over a later reader\'s', async () => {
    const { store, files } = await server.account();
    const bytes = new TextEncoder().encode('//@api 3.0\n//@name logs\n//@arg note string 메모\nconst logs = await Risuai.getFetchLogs();');
    const read = readToolFile(bytes);
    if (!read.ok) throw new Error('fixture');
    expect(read.tool.manifest.uses).toEqual(['requests']);
    const added = await importTool(store, files, read.tool);
    if (!added.ok) throw new Error(added.error);
    const module = added.data.id;
    const row = () => store.get('tool', toolId(module))!;
    const { file } = row().value;
    // As a release before the reader knew getFetchLogs left it, its settings and a stale answer since.
    const earlier = (reader?: number) => store.update('tool', toolId(module), (current) => ({ ...without(current, 'reader'), manifest: { ...current.manifest, uses: [] }, settings: { note: 'mine' }, ...(reader !== undefined && { reader }) }));
    await earlier();
    await store.update('module', module, (current) => ({ ...current, readsRequests: true }));
    expect((await rereadTool(store, module, file, bytes)).ok).toBe(true);
    expect(row().value).toMatchObject({ manifest: read.tool.manifest, file, reader: TOOL_READER, settings: { note: 'mine' } });
    expect(store.get('module', module)!.value.readsRequests).toBeUndefined();
    const { rev } = row();
    await rereadTool(store, module, file, bytes);
    expect(row().rev).toBe(rev);
    await earlier(TOOL_READER + 1);
    const later = row().rev;
    await rereadTool(store, module, file, bytes);
    expect(row().rev).toBe(later);
    expect(row().value.manifest.uses).toEqual([]);
  });

  it('exports the file as imported, without its settings, and reads back as the same plugin', async () => {
    const { store, files } = await server.account();
    const tool = source();
    const added = await importTool(store, files, tool);
    if (!added.ok) throw new Error(added.error);
    await setToolSettings({ store }, added.data.id, { title: 'mine' });
    const chunks: Uint8Array[] = [];
    const output = { write: async (chunk: Uint8Array<ArrayBuffer>) => void chunks.push(chunk), close: async () => {}, abort: async () => {} };
    expect((await exportTool(store, files, added.data.id, output)).ok).toBe(true);
    expect(Buffer.concat(chunks)).toEqual(Buffer.from(tool.bytes));
    expect(readTool(Buffer.concat(chunks) as Uint8Array<ArrayBuffer>)).toMatchObject({ ok: true, tool: { manifest: tool.manifest } });
  });

  it('does not revive a binned identity and purges both child kinds', async () => {
    const { store, files } = await server.account();
    const added = await importTool(store, files, source());
    if (!added.ok) throw new Error(added.error);
    const module = added.data.id;
    await setToolData({ store, files }, module, 'note', 'kept');
    await setToolData({ store, files }, module, 'big', 'x'.repeat(LIMITS.rowBytes.value));
    await setModuleDeleted(store, module, Date.now());
    expect(await importTool(store, files, source('2'))).toEqual({ ok: false, error: 'gone' });
    expect(store.list('module')).toHaveLength(1);
    expect((await purgeNow(store, unswept, 'module', module, () => {})).ok).toBe(true);
    expect(store.list('tool')).toEqual([]);
    expect(store.list('tooldata')).toEqual([]);
    expect(store.list('toolfile')).toEqual([]);
  });

  it('addresses keys deterministically, updates and deletes, and enforces value and total limits', async () => {
    const { store, files } = await server.account();
    const added = await importTool(store, files, source());
    if (!added.ok) throw new Error(added.error);
    const module = added.data.id;
    expect(toolId('01234567-89ab-4def-8123-456789abcdef')).toBe('fedcba98-89ab-4def-8123-456789abcdef');
    expect(await toolDataId(module, 'a')).toBe(await toolDataId(module, 'a'));
    expect(await toolDataId(module, 'a')).not.toBe(await toolDataId(module, 'b'));
    const session = { store, files };
    expect((await setToolData(session, module, 'a', 1)).ok).toBe(true);
    expect((await setToolData(session, module, 'a', 2)).ok).toBe(true);
    expect(await toolData(session, module, 'a')).toEqual({ ok: true, data: 2 });
    expect(toolKeys(store, module)).toEqual(['a']);
    await deleteToolData(store, module, 'a');
    expect(await toolData(session, module, 'a')).toEqual({ ok: true, data: undefined });
    expect((await setToolData(session, module, 'a', '가'.repeat(LIMITS.storageValueBytes.value / 3))).ok).toBe(false);
    expect(await setToolData(session, module, 'k'.repeat(LIMITS.keyChars.value + 1), 1)).toEqual({ ok: false, error: 'key-too-long' });
    expect(await setToolData(session, module, '가'.repeat(LIMITS.keyChars.value), 'x'.repeat(LIMITS.storageValueBytes.value - 2))).toEqual({ ok: false, error: 'too-large' });
    // Past one row's bytes a value moves to a file, and back into its row once it fits again.
    const big = 'x'.repeat(LIMITS.rowBytes.value);
    expect((await setToolData(session, module, 'big', big)).ok).toBe(true);
    expect(store.list('tooldata')).toEqual([]);
    expect(await toolData(session, module, 'big')).toEqual({ ok: true, data: big });
    expect(toolKeys(store, module)).toEqual(['big']);
    expect((await setToolData(session, module, 'big', 'small')).ok).toBe(true);
    expect(store.list('toolfile')).toEqual([]);
    expect(await toolData(session, module, 'big')).toEqual({ ok: true, data: 'small' });
    await deleteToolData(store, module, 'big');
    const value = 'x'.repeat(LIMITS.storageValueBytes.value - 3);
    for (let i = 0; i < LIMITS.storageBytes.value / LIMITS.storageValueBytes.value; i++) expect((await setToolData(session, module, String(i), value)).ok).toBe(true);
    expect(await setToolData(session, module, 'extra', 1)).toEqual({ ok: false, error: 'too-large' });
    expect((await setToolData(session, module, '0', 1)).ok).toBe(true);
    expect((await setToolData(session, module, 'extra', 1)).ok).toBe(true);
  });

  it('reopens binary values under their own plugin and type, replacing either JSON representation and deleting only the confirmed version', async () => {
    const session = await server.account();
    const { store, files, open } = session;
    const added = await importTool(store, files, source());
    if (!added.ok) throw new Error(added.error);
    const module = added.data.id;
    const data = new Uint8Array([1, 2, 3]);
    await setToolData(session, module, 'a', 'small');
    await setToolData(session, module, 'a', data.buffer);
    await setToolData(session, module, 'b', data.subarray(1));
    await setToolData(session, module, 'c', new Blob([data], { type: 'audio/ogg' }));
    await setToolData(session, module, 'd', new ArrayBuffer(0));
    expect(store.list('tooldata')).toHaveLength(0);
    expect(toolKeys(store, module).sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(await toolData(session, crypto.randomUUID(), 'a')).toEqual({ ok: true, data: undefined });
    const synced = await open();
    expect(await synced.pull()).toBeNull();
    const fresh = new ToolStorage({ store: synced, files });
    try {
      expect(await fresh.read(module, 'a')).toStrictEqual(data.buffer);
      expect(await fresh.read(module, 'b')).toStrictEqual(data.slice(1));
      const blob = await fresh.read(module, 'c') as Blob;
      expect(blob.type).toBe('audio/ogg');
      expect(await blob.bytes()).toEqual(data);
      expect(await fresh.read(module, 'd')).toStrictEqual(new ArrayBuffer(0));
    } finally { fresh.close(); }
    const binary = store.list('toolfile').find(({ value }) => value.key === 'a')!;
    await setToolData(session, module, 'a', 'x'.repeat(LIMITS.rowBytes.value));
    expect((await removeToolBinary(session, binary)).ok).toBe(false);
    expect((await removeToolBinary(session, store.get('toolfile', binary.id)!)).ok).toBe(false);
    await setToolData(session, module, 'a', data);
    expect((await removeToolBinary(session, store.get('toolfile', binary.id)!)).ok).toBe(true);
    await setToolData(session, module, 'b', 3);
    expect(store.list('tooldata')).toHaveLength(1);
    expect(store.list('toolfile')).toHaveLength(2);
    expect(await toolData(session, module, 'b')).toEqual({ ok: true, data: 3 });
  });

  it('bounds binary files before upload and apart from stored JSON, preserving a previous value on failure', async () => {
    const session = await server.account();
    const { store, files } = session;
    const added = await importTool(store, files, source());
    if (!added.ok) throw new Error(added.error);
    const module = added.data.id;
    const save = vi.spyOn(files, 'save');
    const limit = LIMITS.binaryValueBytes.value;
    expect(await setToolData(session, module, 'model', new ArrayBuffer(limit + 1))).toEqual({ ok: false, error: 'too-large' });
    expect(save).not.toHaveBeenCalled();
    expect((await setToolData(session, module, 'a', new ArrayBuffer(limit))).ok).toBe(true);
    expect((await setToolData(session, module, 'b', new Uint8Array(LIMITS.binaryBytes.value - limit - 2))).ok).toBe(true);
    expect(await setToolData(session, module, 'c', new Uint8Array([1]))).toEqual({ ok: false, error: 'too-large' });
    expect((await setToolData(session, module, 'text', 'hello')).ok).toBe(true);
    save.mockResolvedValueOnce({ ok: true, data: [null] });
    expect(await setToolData(session, module, 'a', new ArrayBuffer(2))).toEqual({ ok: false, error: 'files-full' });
    expect(store.children('toolfile', module).find(({ value }) => value.key === 'a')?.value.size).toBe(limit);
  });

  it('keeps a picture as one asset of its module by its hash, again after the user deletes it, and reads it for that module only', async () => {
    const { store, files } = await server.account();
    const added = await importTool(store, files, source());
    if (!added.ok) throw new Error(added.error);
    const module = added.data.id;
    const picture = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (char) => char.charCodeAt(0));
    const save = vi.spyOn(files, 'save');
    const saved = await saveToolAsset(store, files, module, picture);
    if (!saved.ok) throw new Error(saved.error);
    expect(await saveToolAsset(store, files, module, picture.slice())).toEqual(saved);
    expect(save).toHaveBeenCalledOnce();
    const [asset] = store.children('asset', module);
    expect(asset!.value).toMatchObject({ name: saved.data, type: 'image/png', size: picture.length });
    expect(await readToolAsset(store, files, module, saved.data)).toEqual({ ok: true, data: picture });
    expect(await readToolAsset(store, files, crypto.randomUUID(), saved.data)).toEqual({ ok: true, data: null });
    expect(await saveToolAsset(store, files, module, new TextEncoder().encode('not a picture'))).toEqual({ ok: false, error: 'unsupported-file' });
    await store.remove(asset!.id);
    expect(await readToolAsset(store, files, module, saved.data)).toEqual({ ok: true, data: null });
    expect(await saveToolAsset(store, files, module, picture)).toEqual(saved);
    expect(store.children('asset', module).map(({ id }) => id)).toEqual([asset!.id]);
    await setModuleDeleted(store, module, Date.now());
    expect((await purgeNow(store, unswept, 'module', module, () => {})).ok).toBe(true);
    expect(store.list('asset')).toEqual([]);
  });

  it('keeps per-chat data and badges in one batch per event, within the per-chat limit, and purges them in a chat never opened', async () => {
    const { store, files, open } = await server.account();
    const added = await importTool(store, files, source());
    if (!added.ok) throw new Error(added.error);
    const module = added.data.id;
    const chat = crypto.randomUUID();
    await store.create('chat', { title: null, character: null, models: {} }, { id: chat });
    const lease = store.retainChat(chat, { created: true });
    await lease.ready;
    const batch = vi.spyOn(store, 'batch');
    expect((await saveToolChat(store, module, chat, [['a', 1], ['b', [2]]], [{ message: 'm1', version: 'v1', text: '요약됨' }])).ok).toBe(true);
    expect(batch).toHaveBeenCalledOnce();
    expect(toolChatData(store, module, chat, 'b')).toEqual([2]);
    expect(toolChatKeys(store, module, chat).sort()).toEqual(['a', 'b']);
    expect(toolBadges(store, module, chat)).toEqual({ m1: { version: 'v1', text: '요약됨' } });
    expect((await saveToolChat(store, module, chat, [['a', undefined]], [{ message: 'm1', version: 'v1', text: null }])).ok).toBe(true);
    expect(toolChatKeys(store, module, chat)).toEqual(['b']);
    expect(toolBadges(store, module, chat)).toEqual({});
    const value = 'x'.repeat(LIMITS.rowBytes.value - 3);
    const full = Array.from({ length: LIMITS.chatDataBytes.value / LIMITS.rowBytes.value }, (_, i): [string, string] => [String(i), value]);
    expect(await saveToolChat(store, module, chat, [['one', 'x'.repeat(LIMITS.rowBytes.value)]], [])).toEqual({ ok: false, error: 'too-large' });
    expect(await saveToolChat(store, module, chat, full, [])).toEqual({ ok: false, error: 'too-large' });
    expect(await saveToolChat(store, module, chat, [['k'.repeat(LIMITS.keyChars.value + 1), 1]], [])).toEqual({ ok: false, error: 'key-too-long' });
    lease.release();

    const fresh = await open();
    expect(fresh.scopeState(chat)).toBe('unloaded');
    await setModuleDeleted(fresh, module, Date.now());
    expect((await purgeNow(fresh, unswept, 'module', module, () => {})).ok).toBe(true);
    const reopened = fresh.retainChat(chat);
    await reopened.ready;
    expect(fresh.children('toolchat', chat)).toEqual([]);
    reopened.release();
  });

  it('sweeps once a claim has passed after a write replaces a value kept as a file, and the sweep releases the old file', async () => {
    const { store, files } = await server.account();
    const added = await importTool(store, files, source());
    if (!added.ok) throw new Error(added.error);
    const module = added.data.id;
    const storage = new ToolStorage({ store, files });
    const sweep = vi.spyOn(files, 'sweep').mockResolvedValue();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const big = storage.write(module, 'big', 'x'.repeat(LIMITS.rowBytes.value));
      await vi.advanceTimersByTimeAsync(1001);
      await big;
      const old = store.list('toolfile')[0]!.value.file;
      const small = storage.write(module, 'big', 'small');
      await vi.advanceTimersByTimeAsync(1001);
      await small;
      await vi.advanceTimersByTimeAsync(CLAIM_SETTLE_MS);
      expect(sweep).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(sweep).toHaveBeenCalledOnce();
      sweep.mockRestore();
      vi.useRealTimers();
      const later = Date.now() + 2 * CLAIM_SETTLE_MS;
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => later);
      try {
        expect(await files.release()).toEqual({ ok: true, data: { released: 1, taken: 0 } });
        expect(await files.read(old)).toEqual({ ok: false, error: 'not-found' });
      } finally { clock.mockRestore(); }
    } finally { vi.useRealTimers(); storage.close(); }
  });

  it('round trips tool code, settings, data and per-chat data through an account backup', async () => {
    const old = await server.account();
    const imported = source();
    const added = await importTool(old.store, old.files, imported);
    if (!added.ok) throw new Error(added.error);
    await setToolData(old, added.data.id, 'note', 'backup note');
    await setToolData(old, added.data.id, 'model', new Uint8Array([7, 3, 8]).buffer);
    await setToolData(old, added.data.id, 'big', 'b'.repeat(LIMITS.rowBytes.value));
    const chat = crypto.randomUUID();
    await old.store.create('chat', { title: null, character: null, models: {} }, { id: chat });
    const lease = old.store.retainChat(chat, { created: true });
    await lease.ready;
    await saveToolChat(old.store, added.data.id, chat, [['index', 'chat note']], []);
    lease.release();
    const parts: BlobPart[] = [];
    expect((await exportBackup(old.store, old.files, { write: async (bytes) => { parts.push(bytes); }, close: async () => {}, abort: async () => {} })).ok).toBe(true);
    const read = await readBackup(new Blob(parts));
    if (!read.ok) throw new Error(read.error);
    await server.wipe();
    const restored = await server.account();
    expect(await restoreBackup(restored.store, restored.files, read.backup)).toEqual({ ok: true, data: { skipped: 0 } });
    const tool = restored.store.get('tool', toolId(added.data.id))!.value;
    expect(tool.manifest).toEqual(imported.manifest);
    expect(tool.settings).toEqual({ title: '메모' });
    expect(await restored.files.read(tool.file)).toEqual({ ok: true, data: imported.bytes });
    expect(await toolData(restored, added.data.id, 'model')).toEqual({ ok: true, data: new Uint8Array([7, 3, 8]).buffer });
    expect(await toolData(restored, added.data.id, 'note')).toEqual({ ok: true, data: 'backup note' });
    expect(await toolData(restored, added.data.id, 'big')).toEqual({ ok: true, data: 'b'.repeat(LIMITS.rowBytes.value) });
    const reopened = restored.store.retainChat(chat);
    await reopened.ready;
    expect(toolChatData(restored.store, added.data.id, chat, 'index')).toBe('chat note');
    reopened.release();
  });
});
