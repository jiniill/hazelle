import { moduleSource, readModule } from '../../engine/import/hazelle';
import type { Json } from '../../engine/import/convert';
import { unfiled } from '../../engine/import/status';
import { sameJson, without } from '../../model/fields';
import type { Stored } from '../../model/kinds';
import type { Module } from '../../model/library';
import type { ApiResult } from '../api';
import { accountSettings } from '../account-settings';
import { moduleOf } from '../export/card-file';
import { filedLore, newFolders } from '../library/lore';
import { modulesOf, moduleWrites, setModuleAlways } from '../library/modules';
import type { Write } from '../store/object-writes';
import type { ObjectStore } from '../store/store';
import { savedAssets, toldAssets } from './store';

// A plugin's own modules in the user's library (design §6.10, Hazelle.Api modules). One it made holds its maker
// (Module.madeBy) and, as risu, the id its file gave it, by which a later write finds it again.
const madeBy = (store: Pick<ObjectStore, 'list'>, maker: string) => modulesOf(store).filter(({ value }) => value.madeBy === maker);

// A module as Hazelle.MadeModule tells it, its assets as maker saved them.
export const moduleTold = async (store: ObjectStore, maker: string, { id, value }: Stored<'module'>): Promise<Hazelle.MadeModule> =>
  ({ id, always: (accountSettings(store).modules ?? []).includes(id), file: moduleSource(moduleOf(store, id, value)) as Hazelle.MadeModule['file'], assets: await toldAssets(store, maker, store.children('asset', id)) });

export const madeModules = (store: ObjectStore, maker: string): Promise<Hazelle.MadeModule[]> => Promise.all(madeBy(store, maker).map((module) => moduleTold(store, maker, module)));

// What of olds no one of news is, and what of news no one of olds is, each paired once.
function apart<O, N>(olds: O[], news: N[], is: (old: O, next: N) => boolean): { gone: O[]; come: N[] } {
  const gone = [...olds];
  const come = news.filter((next) => {
    const at = gone.findIndex((old) => is(old, next));
    if (at >= 0) gone.splice(at, 1);
    return at < 0;
  });
  return { gone, come };
}
// Without what a file may leave out, so that a file's own takes its place whole.
const bare = (module: Module) => without(without(module, 'background'), 'status');
const said = ({ name, description, namespace, regex, triggers, toggles, background, status }: Pick<Module, 'name' | 'description' | 'namespace' | 'regex' | 'triggers' | 'toggles' | 'background' | 'status'>) =>
  JSON.stringify([name, description, namespace, regex, triggers, toggles, background, status]);

// Makes maker's module from a module file's JSON, or rewrites in place the one it made under the file's id, so the
// places it is on in stay. Only what the file says otherwise than the module holds is written: a plugin that hands the
// same file over again writes nothing. pictures: maker's own saved assets, each under the name the module knows it by;
// of the module's pictures only those maker saved are the file's to leave out.
export async function saveMadeModule(store: ObjectStore, maker: string, file: Json, pictures: Hazelle.SavedAsset[]): Promise<ApiResult<string>> {
  const read = readModule(file, new Map());
  const { risu } = read;
  if (risu === null) throw new Error('A module file names its module by id');
  const made = madeBy(store, maker).find(({ value }) => value.risu === risu);
  if (!made) {
    const id = crypto.randomUUID();
    const saved = await store.batch(moduleWrites(id, read, await savedAssets(store, maker, pictures), { madeBy: maker, risu }));
    return saved.ok ? { ok: true, data: id } : saved;
  }
  const { id, value } = made;
  const refolded = !sameJson(value.loreFolders.map(({ name }) => name), read.loreFolders);
  const loreFolders = refolded ? newFolders(read.loreFolders) : value.loreFolders;
  const lore = apart(store.children('lore', id), filedLore(read.lore, loreFolders), (old, entry) => sameJson(old.value, entry));
  const held = await toldAssets(store, maker, store.children('asset', id));
  const assets = apart(held.filter(({ saved }) => saved !== null), pictures, (old, picture) => old.name === picture.name && old.saved === picture.saved);
  const writes: Write[] = [
    ...[...lore.gone, ...assets.gone].map(({ id: gone }): Write => ({ type: 'remove', id: gone })),
    ...lore.come.map((entry): Write => ({ type: 'create', kind: 'lore', id: crypto.randomUUID(), parent: id, value: entry })),
    ...(await savedAssets(store, maker, assets.come)).map((asset): Write => ({ type: 'create', kind: 'asset', id: crypto.randomUUID(), parent: id, value: asset })),
  ];
  const children = writes.length ? await store.batch(writes) : null;
  if (children && !children.ok) return children;
  const next = { name: read.name, description: read.description, namespace: read.namespace, ...unfiled(read.pack, loreFolders.map((folder) => folder.id)) };
  const written = !refolded && said(value) === said(next) ? null
    : await store.update('module', id, (current) => (current.deleted === undefined ? { ...bare(current), ...next, loreFolders } : null));
  return written && !written.ok ? written : { ok: true, data: id };
}

// Turns a module of maker's on for every chat, or off.
export async function setMadeAlways(store: ObjectStore, maker: string, id: string, on: boolean): Promise<ApiResult<unknown>> {
  if (!madeBy(store, maker).some((module) => module.id === id)) return { ok: false, error: 'gone' };
  return setModuleAlways(store, id, on);
}
