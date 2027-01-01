import { DEFAULT_ORDER } from '../../engine/import/convert';
import { noteStep } from '../diagnostics/auto-diagnosis';
import type { Card, LoreEntry } from '../../engine/import/types';
import { sameJson } from '../../model/fields';
import type { LoreIds } from '../../model/lore';
import type { Stored } from '../../model/kinds';
import type { Lore, LoreFolder, LoreOwner } from '../../model/library';
import { putBack } from '../../model/order';
import { allWritten, type ApiFailure, type ApiResult } from '../api';
import type { Outcome } from '../../engine/script-api';
import type { Write } from '../store/object-writes';
import type { ObjectStore } from '../store/store';

const newLore = (siblings: Lore[], folder: string | null): Lore => ({
  name: '',
  keys: [],
  secondaryKeys: [],
  content: '',
  enabled: true,
  constant: false,
  selective: false,
  useRegex: false,
  caseSensitive: false,
  insertionOrder: siblings.length ? Math.max(...siblings.map((entry) => entry.insertionOrder)) + 1 : DEFAULT_ORDER,
  priority: null,
  position: null,
  folder,
});

// id: the caller's, so the screen knows the entry before it is stored.
export const addLore = (store: ObjectStore, owner: string, folder: string | null, id: string): Promise<ApiResult<Stored<'lore'>>> =>
  store.create('lore', newLore(store.children('lore', owner).map(({ value }) => value), folder), { id, parent: owner });

// Only the fields given, so an edit to another field on another device survives.
export const editLore = (store: ObjectStore, id: string, patch: Partial<Lore>): Promise<ApiResult<Stored<'lore'>>> =>
  store.update('lore', id, (current) => ({ ...current, ...patch }));

type FormerLore = { id: string; patch: Partial<Lore> };

const holds = (value: Lore, patch: Partial<Lore>) => (Object.keys(patch) as (keyof Lore)[]).every((key) => sameJson(value[key], patch[key]));

// act: what the patch does, for the trail of 자동 진단.
type PatchAct = 'switch' | 'move';

export async function patchLore(store: ObjectStore, ids: readonly string[], patch: Partial<Lore>, act: PatchAct) {
  const fields = Object.keys(patch) as (keyof Lore)[];
  const before: FormerLore[] = [];
  for (const id of ids) {
    const entry = store.get('lore', id);
    if (!entry || holds(entry.value, patch)) continue;
    before.push({ id, patch: Object.fromEntries(fields.map((key) => [key, entry.value[key]])) });
  }
  const results = await Promise.all(before.map(({ id }) => editLore(store, id, patch)));
  const failure = results.find((result) => !result.ok);
  noteStep(`lore-${act}:${failure?.error ?? 'done'}`, results.length);
  return { changed: before.filter((_, index) => results[index]!.ok), failure };
}

// patch: what patchLore wrote. Only an entry that still holds it goes back.
export async function undoLorePatch(store: ObjectStore, before: readonly FormerLore[], patch: Partial<Lore>, act: PatchAct) {
  const written = await allWritten(before.map((former) => store.update('lore', former.id, (current) => (holds(current, patch) ? { ...current, ...former.patch } : current))));
  noteStep(`lore-${act}:${written.ok ? 'undo' : written.error}`, before.length);
  return written;
}

export const blankLore = (store: Pick<ObjectStore, 'children'>, owner: string): Lore => newLore(store.children('lore', owner).map(({ value }) => value), null);

// 로어북에 추가 (design §6.2): what a chat's memory holds goes into a lorebook, as an entry of its own, or its text
// added under that of the entry into. before: that entry as it was, for 되돌리기.
export type LorePut = { kind: 'made'; id: string } | { kind: 'added'; before: Stored<'lore'> };

export async function putLore(store: ObjectStore, owner: string, entry: Lore, into: string | null): Promise<ApiResult<LorePut>> {
  if (into === null) {
    const made = await store.create('lore', entry, { parent: owner });
    noteStep(`lore-put:${made.ok ? 'made' : made.error}`);
    return made.ok ? { ok: true, data: { kind: 'made', id: made.data.id } } : made;
  }
  const before = store.get('lore', into);
  if (!before) return { ok: false, error: 'gone' };
  const added = await store.update('lore', into, (current) => ({ ...current, content: [current.content, entry.content].filter((text) => text.trim() !== '').join('\n\n') }));
  noteStep(`lore-put:${added.ok ? 'added' : added.error}`);
  return added.ok ? { ok: true, data: { kind: 'added', before } } : added;
}

export const undoLorePut = (store: ObjectStore, put: LorePut) =>
  put.kind === 'made' ? removeLore(store, put.id) : editLore(store, put.before.id, { content: put.before.value.content });

// Lore has no 휴지통: it goes at once, and the toast's 되돌리기 writes it back under its id.
export const removeLore = (store: ObjectStore, id: string) => store.take('lore', id);
export const restoreLore = (store: ObjectStore, removed: Stored<'lore'>) => store.restore(removed);

// The fields a tool's write names beyond the five it always does (Hazelle.LoreWrite).
const toolLoreGiven = ({ secondaryKeys, selective, regex, caseSensitive, order, priority, position }: Hazelle.LoreWrite): Partial<Lore> => ({
  ...(secondaryKeys && { secondaryKeys }), ...(selective !== undefined && { selective }), ...(regex !== undefined && { useRegex: regex }), ...(caseSensitive !== undefined && { caseSensitive }),
  ...(order !== undefined && { insertionOrder: order }), ...(priority !== undefined && { priority }), ...(position !== undefined && { position }),
});
// The fields a tool writes, over a new entry's defaults; folder by its name, as the write names it.
export const toolLore = (entry: Hazelle.LoreWrite): Omit<Lore, 'folder'> & Pick<Hazelle.LoreWrite, 'folder'> => ({
  name: entry.name, keys: entry.keys, secondaryKeys: [], content: entry.text, enabled: entry.on, constant: entry.always, selective: false, useRegex: false, caseSensitive: false,
  insertionOrder: DEFAULT_ORDER, priority: null, position: null, ...toolLoreGiven(entry), ...(entry.folder !== undefined && { folder: entry.folder }),
});

// The folders of a lorebook, by the id of whichever holds it.
export const loreFoldersOf = (store: Pick<ObjectStore, 'get'>, owner: string): LoreFolder[] => (store.get('character', owner) ?? store.get('module', owner) ?? store.get('chat', owner))?.value.loreFolders ?? [];

// The folder a script's write names by its name (Hazelle.LoreWrite folder): the lorebook's first by that name, or else a
// new one after its others. null: in none; undefined: the write names none.
async function filedIn(store: ObjectStore, owner: LoreOwner, name: string | null | undefined): Promise<ApiResult<string | null | undefined>> {
  if (name === null || name === undefined) return { ok: true, data: name };
  const held = loreFoldersOf(store, owner.id).find((folder) => folder.name === name);
  if (held) return { ok: true, data: held.id };
  const id = crypto.randomUUID();
  const added = await setFolders(store, owner, (folders) => [...folders, { id, name }]);
  return added.ok ? { ok: true, data: id } : added;
}

// A tool's entry in a character's lorebook (Hazelle.CardEdit): over the one of its name, whose fields the write leaves
// out (the user's secondary keys, order, place and folder) stay, or new when the lorebook has none. A name it holds more than once
// names no one entry, and nothing of the lorebook is ever taken out here: lore has no 휴지통.
export const cardLoreNamed = (store: ObjectStore, character: string, name: string) => store.children('lore', character).filter(({ value }) => value.name === name);
export async function writeCardLore(store: ObjectStore, character: string, entry: Hazelle.LoreWrite): Promise<ApiResult<unknown>> {
  const folder = await filedIn(store, { kind: 'character', id: character }, entry.folder);
  if (!folder.ok) return folder;
  const [held] = cardLoreNamed(store, character, entry.name);
  const { keys, content, constant, enabled } = toolLore(entry);
  const filed = folder.data === undefined ? {} : { folder: folder.data };
  return held ? store.update('lore', held.id, (current) => ({ ...current, keys, content, constant, enabled, ...toolLoreGiven(entry), ...filed })) : store.create('lore', { ...toolLore(entry), folder: folder.data ?? null }, { parent: character });
}

// Upsert chat lore by name, but keep the first match's id, and its folder where the write names none, so script writes
// do not undo user placement.
export async function upsertChatLore(store: ObjectStore, chat: string, { folder: named, ...entry }: Outcome['lore'][number]): Promise<ApiResult<null>> {
  const folder = await filedIn(store, { kind: 'chat', id: chat }, named);
  if (!folder.ok) return folder;
  const [first, ...rest] = store.children('lore', chat).filter(({ value }) => value.name === entry.name);
  return allWritten([
    first ? store.update('lore', first.id, (current) => ({ ...entry, folder: folder.data === undefined ? current.folder : folder.data })) : store.create('lore', { ...entry, folder: folder.data ?? null }, { parent: chat }),
    ...rest.map(({ id }) => store.take('lore', id)),
  ]);
}

// A file's folders, each under a new id, and its entries in them: a file names an entry's folder by its place.
export const newFolders = (names: string[]): LoreFolder[] => names.map((name) => ({ id: crypto.randomUUID(), name }));
export const filedLore = (lore: LoreEntry[], folders: LoreFolder[]) => lore.map((entry) => ({ ...entry, folder: entry.folder === null ? null : folders[entry.folder]!.id }));

export function importedLore(owner: string, lore: LoreEntry[], names: string[]): { folders: LoreFolder[]; writes: Write[] } {
  const folders = newFolders(names);
  const writes = filedLore(lore, folders).map((value): Write => ({ type: 'create', kind: 'lore', id: crypto.randomUUID(), parent: owner, value }));
  return { folders, writes };
}

// null follows the account's (chat-context loreScanOf).
export const setCharacterLoreScan = (store: ObjectStore, id: string, change: Partial<Card['loreSettings']>): Promise<ApiResult<Stored<'character'>>> =>
  store.update('character', id, (current) => ({ ...current, card: { ...current.card, loreSettings: { ...current.card.loreSettings, ...change } } }));

function setFolders(store: ObjectStore, { kind, id }: LoreOwner, change: (folders: LoreFolder[]) => LoreFolder[]): Promise<ApiResult<unknown>> {
  switch (kind) {
    case 'character':
      return store.update('character', id, (current) => ({ ...current, loreFolders: change(current.loreFolders) }));
    case 'module':
      return store.update('module', id, (current) => ({ ...current, loreFolders: change(current.loreFolders) }));
    case 'chat':
      return store.update('chat', id, (current) => ({ ...current, loreFolders: change(current.loreFolders ?? []) }));
  }
}

// A lorebook file's entries added after the owner's own, its folders after the owner's. The entries go first: one naming
// a folder not yet written sits in no folder until it is.
export async function importLore(store: ObjectStore, owner: LoreOwner, lore: LoreEntry[], names: string[]): Promise<ApiResult<LoreIds>> {
  const { folders, writes } = importedLore(owner.id, lore, names);
  const saved = await store.batch(writes);
  if (!saved.ok) return saved;
  const filed = folders.length > 0 ? await setFolders(store, owner, (current) => [...current, ...folders]) : saved;
  return filed.ok ? { ok: true, data: { entries: writes.map(({ id }) => id), folders: folders.map(({ id }) => id) } } : filed;
}

export const addLoreFolder = (store: ObjectStore, owner: LoreOwner, name: string) => setFolders(store, owner, (folders) => [...folders, { id: crypto.randomUUID(), name }]);

export const renameLoreFolder = (store: ObjectStore, owner: LoreOwner, folder: string, name: string) =>
  setFolders(store, owner, (folders) => folders.map((each) => (each.id === folder ? { ...each, name } : each)));

// order: the ids of every folder before the removal.
type RemovedFolders = { folders: LoreFolder[]; order: string[] };
type RemovedLore = RemovedFolders & { entries: Stored<'lore'>[] };

const idsOf = (folders: readonly LoreFolder[]) => folders.map(({ id }) => id);

function putFoldersBack(store: ObjectStore, owner: LoreOwner, { folders, order }: RemovedFolders) {
  return setFolders(store, owner, (current) => {
    const all = new Map([...folders, ...current].map((folder) => [folder.id, folder]));
    // A neighbour gone since gives its place to the next one still there.
    const standing = order.filter((id) => all.has(id));
    return putBack(idsOf(current), standing, idsOf(folders)).map((id) => all.get(id)!);
  });
}

export async function removeLoreItems(store: ObjectStore, owner: LoreOwner, ids: LoreIds, act: 'clear' | 'branch' | 'delete' | 'unimport') {
  const entries = ids.entries.flatMap((id) => {
    const entry = store.get('lore', id);
    return entry?.parent === owner.id ? [entry] : [];
  });
  const removed: RemovedLore = { entries, folders: [], order: idsOf(loreFoldersOf(store, owner.id)) };
  let failure: ApiFailure | undefined;
  if (entries.length) {
    // The store previews every delete together, but confirms only the requests that landed, in order.
    let confirmed = 0;
    const result = await store.batch(entries.map(({ id }) => ({ type: 'remove', id })), () => confirmed++);
    if (!result.ok) {
      removed.entries = entries.slice(0, confirmed);
      failure = result;
    }
  }
  if (!failure && ids.folders.length) {
    const deleting = new Set(ids.folders);
    const folders = loreFoldersOf(store, owner.id).filter(({ id }) => deleting.has(id));
    const saved = await setFolders(store, owner, (folders) => folders.filter(({ id }) => !deleting.has(id)));
    if (saved.ok) removed.folders = folders;
    else failure = saved;
  }
  noteStep(`lore-${act}:${failure?.error ?? 'done'}`, removed.entries.length + removed.folders.length);
  return { removed, failure };
}

// Run again after a part of it failed, it writes only what is still gone.
export async function restoreLoreItems(store: ObjectStore, owner: LoreOwner, { entries, ...folders }: RemovedLore) {
  const gone = entries.filter(({ id }) => !store.get('lore', id));
  let restored: ApiResult<unknown> = { ok: true, data: null };
  if (folders.folders.length) restored = await putFoldersBack(store, owner, folders);
  if (restored.ok && gone.length) restored = await store.batch(gone.map(({ id, kind, parent, value }) => ({ type: 'restore', id, kind, parent, value })));
  noteStep(`lore-delete:${restored.ok ? 'undo' : restored.error}`, gone.length + folders.folders.length);
  return restored;
}

type RemovedLoreFolder = { folder: LoreFolder; order: string[]; entries: string[] };

async function place(store: ObjectStore, entries: string[], folder: string | null): Promise<ApiResult<null>> {
  const { failure } = await patchLore(store, entries, { folder }, 'move');
  return failure ?? { ok: true, data: null };
}

// Its entries move out of every folder as it goes. Both go at once: an entry left naming a gone folder sits in no
// folder (model/lore loreTree). null: the folder is gone.
export function loreFolderRemoval(store: ObjectStore, owner: LoreOwner, id: string): RemovedLoreFolder | null {
  const folders = loreFoldersOf(store, owner.id);
  const folder = folders.find((each) => each.id === id);
  if (!folder) return null;
  const entries = store.children('lore', owner.id).filter(({ value }) => value.folder === folder.id).map(({ id }) => id);
  return { folder, order: idsOf(folders), entries };
}

export const removeLoreFolder = (store: ObjectStore, owner: LoreOwner, { folder, entries }: RemovedLoreFolder) =>
  allWritten([place(store, entries, null), setFolders(store, owner, (folders) => folders.filter((each) => each.id !== folder.id))]);

export const restoreLoreFolder = (store: ObjectStore, owner: LoreOwner, { folder, order, entries }: RemovedLoreFolder) =>
  allWritten([putFoldersBack(store, owner, { folders: [folder], order }), place(store, entries, folder.id)]);
