import { grouped } from './fields';
import { PATH_SEPARATOR } from './folders';
import type { Stored } from './kinds';
import type { Lore, LoreFolder } from './library';

export type LoreWhen = 'keys' | 'always' | 'off';

export const whenOf = ({ enabled, constant }: Pick<Lore, 'enabled' | 'constant'>): LoreWhen => !enabled ? 'off' : constant ? 'always' : 'keys';

export const whenPatch = (when: LoreWhen) => when === 'off' ? { enabled: false } : { enabled: true, constant: when === 'always' };

export type LoreBranch = {
  key: string;
  name: string;
  folder: LoreFolder | null;
  entries: Stored<'lore'>[];
  inside: LoreBranch[];
  count: number;
};

export type LoreIds = { folders: string[]; entries: string[] };

export function branchIds(branch: LoreBranch): LoreIds {
  const ids: LoreIds = { folders: [], entries: [] };
  function visit({ folder, entries, inside }: LoreBranch) {
    if (folder) ids.folders.push(folder.id);
    for (const entry of entries) ids.entries.push(entry.id);
    inside.forEach(visit);
  }
  visit(branch);
  return ids;
}

export function loreTree(entries: readonly Stored<'lore'>[], folders: readonly LoreFolder[]) {
  const known = new Set(folders.map(({ id }) => id));
  const sorted = entries.toSorted((a, b) => a.value.insertionOrder - b.value.insertionOrder || a.value.name.localeCompare(b.value.name, 'ko'));
  const filed = grouped(sorted, ({ value }) => value.folder !== null && known.has(value.folder) ? value.folder : null);
  const roots: LoreBranch[] = [];
  const first = new Map<string, LoreBranch>();
  for (const folder of folders) {
    const direct = filed.get(folder.id) ?? [];
    const parts = folder.name.split(PATH_SEPARATOR);
    let level = roots;
    let path = '';
    for (const name of parts.every((part) => part.trim()) ? parts : [folder.name]) {
      path = path ? path + PATH_SEPARATOR + name : name;
      const last = path === folder.name;
      let branch = first.get(path);
      // A later parent takes the missing level's place. A duplicate gets its own row, but never takes the children.
      if (!branch || (last && branch.folder)) {
        branch = { key: path, name, folder: null, entries: [], inside: [], count: 0 };
        level.push(branch);
        if (!first.has(path)) first.set(path, branch);
      }
      if (last) {
        branch.key = folder.id;
        branch.folder = folder;
        branch.entries = direct;
      }
      branch.count += direct.length;
      level = branch.inside;
    }
  }
  return { loose: filed.get(null) ?? [], folders: roots };
}
