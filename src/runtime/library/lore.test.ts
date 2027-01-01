import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ORDER } from '../../engine/import/convert';
import { without } from '../../model/fields';
import type { Character } from '../../model/library';
import { addLore, addLoreFolder, blankLore, editLore, putLore, undoLorePut, loreFolderRemoval, removeLore, removeLoreFolder, renameLoreFolder, restoreLore, restoreLoreFolder, setLoreWhen, undoLoreWhen, upsertChatLore } from './lore';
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

describe('setLoreWhen', () => {
  it('writes only changed entries and restores both switches without rolling back later text edits', async () => {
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
    const unchanged = read(ids[0]!).rev;
    const { changed, failure } = await setLoreWhen(store, ids, 'keys');
    expect(failure).toBeUndefined();
    expect(changed.map(({ id }) => id)).toEqual(ids.slice(1));
    expect(read(ids[0]!).rev).toBe(unchanged);
    expect(switches()).toEqual(ids.map(() => [true, false]));
    await editLore(store, ids[1]!, { content: '등대' });
    expect((await undoLoreWhen(store, changed)).ok).toBe(true);
    expect(switches()).toEqual(before);
    expect(read(ids[1]!).value.content).toBe('등대');
  });

  it('keeps undo for the entries that landed when another write failed', async () => {
    const { store } = await server.account();
    const owner = await owned(store);
    const first = await added(store, owner.id, null);
    const second = await added(store, owner.id, null);
    vi.spyOn(store, 'update').mockResolvedValueOnce({ ok: false, error: 'gone' });
    const { changed, failure } = await setLoreWhen(store, [first.id, second.id], 'off');
    expect(failure?.error).toBe('gone');
    expect(changed).toEqual([{ id: second.id, enabled: true, constant: false }]);
    expect(store.get('lore', second.id)?.value.enabled).toBe(false);
    await undoLoreWhen(store, changed);
    expect(store.get('lore', second.id)?.value.enabled).toBe(true);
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
