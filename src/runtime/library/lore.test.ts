import { describe, expect, it, vi } from 'vitest';
import { BATCH_LIMITS } from '../../contracts/objects';
import { whenPatch } from '../../model/lore';
import { DEFAULT_ORDER } from '../../engine/import/convert';
import { without } from '../../model/fields';
import type { Character } from '../../model/library';
import { addLore, addLoreFolder, blankLore, editLore, putLore, undoLorePut, loreFolderRemoval, removeLore, removeLoreFolder, renameLoreFolder, restoreLore, restoreLoreFolder, patchLore, undoLorePatch, removeLoreItems, restoreLoreItems, upsertChatLore } from './lore';
import type { PackOwner } from '../../model/library';
import type { ObjectStore } from '../store/store';
import { testServer } from '../testing';
import { blankCard } from '../../engine/import/card';

const server = testServer();

async function owned(store: ObjectStore): Promise<PackOwner> {
  const character: Character = { card: blankCard('루나'), folder: null, loreFolders: [{ id: 'sea', name: '바다' }] };
  const created = await store.create('character', character);
  if (!created.ok) throw new Error(created.error);
  return { kind: 'character', id: created.data.id };
}

async function added(store: ObjectStore, owner: string, folder: string | null) {
  const saved = await addLore(store, owner, folder, crypto.randomUUID());
  if (!saved.ok) throw new Error(saved.error);
  return saved.data;
}

describe('addLore', () => {
  it('adds an entry that is on, found by keys and in the lorebook slot, after the last one, in the folder it was added in', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    const first = await added(store, owner.id, null);
    expect(first.parent).toBe(owner.id);
    expect(first.value).toMatchObject({ enabled: true, constant: false, selective: false, position: null, priority: null, folder: null, insertionOrder: DEFAULT_ORDER });
    await editLore(store, first.id, { insertionOrder: 250 });
    expect((await added(store, owner.id, 'sea')).value).toMatchObject({ folder: 'sea', insertionOrder: 251 });
  });
});

describe('editLore', () => {
  it('changes only the fields given', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    const entry = await added(store, owner.id, null);
    await editLore(store, entry.id, { keys: ['등대'] });
    await editLore(store, entry.id, { content: '등대가 있다.' });
    expect(store.get('lore', entry.id)?.value).toMatchObject({ keys: ['등대'], content: '등대가 있다.', enabled: true });
  });
});

describe('patchLore', () => {
  it.each(['keys', 'always', 'off'] as const)('writes only entries changing to %s and restores the switches without rolling back later text edits', async (when) => {
    const { store } = await server.account();
    const owner = await owned(store);
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await added(store, owner.id, null)).id);
    await editLore(store, ids[1]!, { constant: true });
    await editLore(store, ids[2]!, { enabled: false });
    await editLore(store, ids[3]!, { enabled: false, constant: true });
    const read = (id: string) => store.get('lore', id)!;
    const switches = () => ids.map((id) => {
      const { enabled, constant } = read(id).value;
      return [enabled, constant];
    });
    const before = switches();
    const unchanged = { keys: [ids[0]!], always: [ids[1]!], off: ids.slice(2) }[when];
    const revisions = unchanged.map((id) => read(id).rev);
    const { changed, failure } = await patchLore(store, ids, whenPatch(when), 'switch');
    expect(failure).toBeUndefined();
    expect(changed.map(({ id }) => id)).toEqual(ids.filter((id) => !unchanged.includes(id)));
    expect(unchanged.map((id) => read(id).rev)).toEqual(revisions);
    expect(switches()).toEqual(before.map(([, constant]) => when === 'off' ? [false, constant] : [true, when === 'always']));
    await editLore(store, ids[1]!, { content: '등대' });
    expect((await undoLorePatch(store, changed, whenPatch(when), 'switch')).ok).toBe(true);
    expect(switches()).toEqual(before);
    expect(read(ids[1]!).value.content).toBe('등대');
  });

  it('moves only entries outside the destination and puts each back where it was', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    await addLoreFolder(store, owner, '산');
    const hill = store.get('character', owner.id)!.value.loreFolders[1]!.id;
    const entries = await Promise.all(['sea', null, hill].map((folder) => added(store, owner.id, folder)));
    const ids = entries.map(({ id }) => id);
    const folders = () => ids.map((id) => store.get('lore', id)!.value.folder);
    const { changed } = await patchLore(store, ids, { folder: 'sea' }, 'move');
    expect(changed.map(({ id }) => id)).toEqual(ids.slice(1));
    expect(folders()).toEqual(['sea', 'sea', 'sea']);
    await editLore(store, ids[1]!, { constant: true });
    await undoLorePatch(store, changed, { folder: 'sea' }, 'move');
    expect(folders()).toEqual(['sea', null, hill]);
    expect(store.get('lore', ids[1]!)!.value.constant).toBe(true);
  });

  it('leaves an entry moved again since where it stands when the first move is undone', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    const ids = [await added(store, owner.id, null), await added(store, owner.id, null)].map(({ id }) => id);
    const { changed } = await patchLore(store, ids, { folder: 'sea' }, 'move');
    await editLore(store, ids[0]!, { folder: 'hill' });
    await undoLorePatch(store, changed, { folder: 'sea' }, 'move');
    expect(ids.map((id) => store.get('lore', id)!.value.folder)).toEqual(['hill', null]);
  });

  it('keeps undo for the entries that landed when another write failed', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    const first = await added(store, owner.id, null);
    const second = await added(store, owner.id, null);
    vi.spyOn(store, 'update').mockResolvedValueOnce({ ok: false, error: 'gone' });
    const { changed, failure } = await patchLore(store, [first.id, second.id], whenPatch('off'), 'switch');
    expect(failure?.error).toBe('gone');
    expect(changed).toEqual([{ id: second.id, patch: { enabled: true } }]);
    expect(store.get('lore', second.id)?.value.enabled).toBe(false);
    await undoLorePatch(store, changed, whenPatch('off'), 'switch');
    expect(store.get('lore', second.id)?.value.enabled).toBe(true);
  });
});

describe('removeLoreItems', () => {
  it('restores stored values and parents under the same ids and inserts folders at their old places', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    for (const name of ['마을', '바다 › 섬', '산']) await addLoreFolder(store, owner, name);
    const folders = () => store.get('character', owner.id)!.value.loreFolders;
    const before = folders();
    const island = before[2]!.id;
    const first = await added(store, owner.id, 'sea');
    const second = await added(store, owner.id, island);
    await editLore(store, first.id, { content: '등대', keys: ['바다'] });
    const entries = [first.id, second.id];
    const read = () => entries.map((id) => store.get('lore', id));
    const original = read();
    const { removed, failure } = await removeLoreItems(store, owner, { entries, folders: [island, 'sea'] }, 'branch');
    expect(failure).toBeUndefined();
    expect(removed.entries).toEqual(original);
    expect(read()).toEqual([null, null]);
    expect(folders()).toEqual([before[1], before[3]]);
    expect((await restoreLoreItems(store, owner, removed)).ok).toBe(true);
    expect(folders()).toEqual(before);
    expect(read()).toEqual(original.map((entry) => ({ ...entry, rev: expect.any(Number) })));
  });

  it('does not claim or reinsert the folder when only the entry deletion lands', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    const entry = await added(store, owner.id, 'sea');
    vi.spyOn(store, 'update').mockResolvedValueOnce({ ok: false, error: 'conflict' });
    const { removed, failure } = await removeLoreItems(store, owner, { entries: [entry.id], folders: ['sea'] }, 'branch');
    expect(failure?.error).toBe('conflict');
    expect(removed).toMatchObject({ entries: [entry], folders: [] });
    expect(store.get('lore', entry.id)).toBeNull();
    await restoreLoreItems(store, owner, removed);
    expect(store.get('lore', entry.id)?.value).toEqual(entry.value);
    expect(store.get('character', owner.id)!.value.loreFolders).toHaveLength(1);
  });

  it('puts folders back beside the ones they stood by, and run again adds no folder twice and keeps an entry edited since', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    for (const name of ['쌍둥이', '쌍둥이', '쌍둥이 › 항구']) await addLoreFolder(store, owner, name);
    const folders = () => store.get('character', owner.id)!.value.loreFolders;
    const [sea, first, second, port] = folders();
    const entry = await added(store, owner.id, first!.id);
    const { removed } = await removeLoreItems(store, owner, { entries: [entry.id], folders: [first!.id] }, 'branch');
    for (const gone of [sea!, second!]) await removeLoreFolder(store, owner, loreFolderRemoval(store, owner, gone.id)!);
    await restoreLoreItems(store, owner, removed);
    expect(folders()).toEqual([first, port]);
    await editLore(store, entry.id, { content: '그 뒤에 씀' });
    await restoreLoreItems(store, owner, removed);
    expect(folders()).toEqual([first, port]);
    expect(store.get('lore', entry.id)!.value.content).toBe('그 뒤에 씀');
  });

  it('clears and restores an empty folder without sending an entry batch', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    const batch = vi.spyOn(store, 'batch');
    const { removed } = await removeLoreItems(store, owner, { entries: [], folders: ['sea'] }, 'clear');
    expect(store.get('character', owner.id)!.value.loreFolders).toEqual([]);
    await restoreLoreItems(store, owner, removed);
    expect(store.get('character', owner.id)!.value.loreFolders).toEqual([{ id: 'sea', name: '바다' }]);
    expect(batch).not.toHaveBeenCalled();
  });

  it.each([false, true])('batches more than one request and undoes exactly the confirmed deletes (second request fails: %s)', async (fail) => {
    const { store } = await server.account();
    const owner = await owned(store);
    const entries = Array.from({ length: BATCH_LIMITS.items + 3 }, () => crypto.randomUUID());
    const value = { ...blankLore(store, owner.id), folder: 'sea' };
    expect((await store.batch(entries.map((id) => ({ type: 'create', kind: 'lore', id, parent: owner.id, value })))).ok).toBe(true);
    const send = fetch;
    const batches: string[][] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url === '/api/objects/batch') {
        const { writes } = JSON.parse(String(init.body)) as { writes: { id: string }[] };
        batches.push(writes.map(({ id }) => id));
        if (fail && batches.length === 2) return Response.json({ error: 'bad-input' }, { status: 400 });
      }
      return send(url, init);
    });
    const { removed, failure } = await removeLoreItems(store, owner, { entries, folders: ['sea'] }, 'clear');
    expect(failure?.error).toBe(fail ? 'bad-input' : undefined);
    expect(batches).toHaveLength(fail ? 2 : 3);
    const gone = fail ? batches[0]! : entries;
    expect(removed.entries.map(({ id }) => id)).toEqual(gone);
    expect(entries.filter((id) => !store.get('lore', id))).toEqual(gone);
    expect(removed.folders).toHaveLength(fail ? 0 : 1);
    expect(store.get('character', owner.id)!.value.loreFolders).toHaveLength(fail ? 1 : 0);
    expect((await restoreLoreItems(store, owner, removed)).ok).toBe(true);
    expect(store.children('lore', owner.id)).toHaveLength(entries.length);
    expect(store.get('character', owner.id)!.value.loreFolders).toEqual([{ id: 'sea', name: '바다' }]);
  });
});

describe('removeLore', () => {
  it('removes the entry at once, and restoreLore brings it back under its id', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    const entry = await added(store, owner.id, null);
    const removed = await removeLore(store, entry.id);
    if (!removed.ok) throw new Error(removed.error);
    expect(store.children('lore', owner.id)).toEqual([]);
    await restoreLore(store, removed.data);
    expect(store.children('lore', owner.id).map(({ id }) => id)).toEqual([entry.id]);
  });
});

describe('lore folders', () => {
  it('adds and renames a folder on the owner', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    await addLoreFolder(store, owner, '마을');
    const town = store.get('character', owner.id)!.value.loreFolders[1]!;
    await renameLoreFolder(store, owner, town.id, '항구 마을');
    expect(store.get('character', owner.id)?.value.loreFolders).toEqual([{ id: 'sea', name: '바다' }, { id: town.id, name: '항구 마을' }]);
  });

  it('moves a removed folder’s entries out of every folder, and 되돌리기 puts the folder and its entries back', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    const inside = await added(store, owner.id, 'sea');
    const removal = loreFolderRemoval(store, owner, 'sea')!;
    expect(await removeLoreFolder(store, owner, removal)).toEqual({ ok: true, data: null });
    expect(store.get('character', owner.id)?.value.loreFolders).toEqual([]);
    expect(store.get('lore', inside.id)?.value.folder).toBeNull();
    await restoreLoreFolder(store, owner, removal);
    expect(store.get('character', owner.id)?.value.loreFolders).toEqual([{ id: 'sea', name: '바다' }]);
    expect(store.get('lore', inside.id)?.value.folder).toBe('sea');
  });
});

describe('upsertChatLore', () => {
  it("adds an entry of a new name, and one of a known name takes the place of every chat entry of that name, keeping the first's id and folder", async () => {
    const { store } = await server.account();
    const chat = await store.create('chat', { title: null, character: null, models: {}, loreFolders: [{ id: 'sea', name: '바다' }] });
    if (!chat.ok) throw new Error(chat.error);
    const first = await added(store, chat.data.id, 'sea');
    await added(store, chat.data.id, null);
    const entry = { ...without(first.value, 'folder'), keys: ['등대'], content: '불이 켜졌다', constant: true };
    expect(await upsertChatLore(store, chat.data.id, entry)).toEqual({ ok: true, data: null });
    expect(await upsertChatLore(store, chat.data.id, { ...entry, name: '항구' })).toEqual({ ok: true, data: null });
    expect(store.children('lore', chat.data.id).map(({ id, value }) => [id, value])).toEqual([
      [first.id, { ...entry, folder: 'sea' }],
      [expect.any(String), { ...entry, name: '항구', folder: null }],
    ]);
  });
});

describe('putLore', () => {
  it('makes an entry of its own or adds its text under an entry already there, and 되돌리기 takes either back', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    const texts = () => store.children('lore', owner.id).map(({ value }) => [value.name, value.keys, value.content]);
    const made = await putLore(store, owner.id, { ...blankLore(store, owner.id), name: 'Luna', keys: ['Luna'], content: 'Luna\nplace: the pier' }, null);
    if (!made.ok || made.data.kind !== 'made') throw new Error('made');
    expect(texts()).toEqual([['Luna', ['Luna'], 'Luna\nplace: the pier']]);
    const added = await putLore(store, owner.id, { ...blankLore(store, owner.id), name: 'Luna', keys: ['moon'], content: 'vow: to wait' }, made.data.id);
    if (!added.ok) throw new Error(added.error);
    expect(texts()).toEqual([['Luna', ['Luna'], 'Luna\nplace: the pier\n\nvow: to wait']]);
    expect(await undoLorePut(store, added.data)).toMatchObject({ ok: true });
    expect(texts()).toEqual([['Luna', ['Luna'], 'Luna\nplace: the pier']]);
    expect(await undoLorePut(store, made.data)).toMatchObject({ ok: true });
    expect(texts()).toEqual([]);
    expect(await putLore(store, owner.id, blankLore(store, owner.id), made.data.id)).toEqual({ ok: false, error: 'gone' });
  });
});
