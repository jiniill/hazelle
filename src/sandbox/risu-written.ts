// What a Risu plugin wrote on an item Hazelle holds in a shape of its own (a message, a lorebook entry), kept by the
// plugin beside it. Risu stores the object it is handed, so a plugin reads back what it saved and finds its own by
// fields Hazelle has no place for (an entry's id, a message's isComment); here the writing is kept and laid over what
// Hazelle holds whenever the item is read.
export type Written = { [key: string]: Hazelle.Json };
// As stored: a message's by its id, with the print of the text it was written with, and a lorebook entry's by its name.
export type Kept = { message: { [id: string]: { of: number; as: Written } }; lore: { [name: string]: Written } };

// heavy: the one field Hazelle holds whole and as written (a message's text, an entry's content), not kept twice.
export const keep = (written: object, heavy: string) => JSON.parse(JSON.stringify({ ...written, ...(heavy in written && { [heavy]: '' }) })) as Written;

// The item as it reads to the plugin that wrote it. now: as Hazelle holds it. made: as Hazelle would hold that writing,
// of the fields it took, had nothing changed since. A field reads as written while the two agree (keys Hazelle split at
// other commas, a default it filled in, a time it stamped anew), as Hazelle holds it once they do not, and as written
// where Hazelle holds none: unchanged, the item reads as the very object written.
export function asWritten<T extends object>(kept: Written | undefined, now: T, made: (kept: Written) => Partial<T>): T {
  if (!kept) return now;
  const would = made(kept) as Record<string, unknown>;
  const read: Record<string, unknown> = { ...kept };
  for (const [key, value] of Object.entries(now)) if (JSON.stringify(value) !== JSON.stringify(would[key])) read[key] = value;
  return read as T;
}

// The writings stored for a chat or a character, to read and to change: save answers what to store when they changed.
export function keptOf(stored: Kept | undefined) {
  const message = new Map(Object.entries(stored?.message ?? {}));
  const lore = new Map(Object.entries(stored?.lore ?? {}));
  const json = () => JSON.stringify({ message: Object.fromEntries(message), lore: Object.fromEntries(lore) });
  const read = json();
  return { message, lore, save: (store: (kept: Kept) => unknown) => { if (json() !== read) return store(JSON.parse(json()) as Kept); } };
}
