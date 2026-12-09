import { isRecord } from '../../record';
import { entryOrder } from '../../model/chat';
import type { Kind, Stored } from '../../model/kinds';
import { memoryId } from '../../model/memory';
import { fromBase64, toBase64 } from '../../base64';
import type { ApiResult } from '../api';
import { inOrder } from '../files/files';
import { storedMemory } from '../tasks/memory-read';
import type { Session } from '../session';
import { readRow } from '../store/upgrade';

// Accept this format version only; evolve stored bodies through runtime/store/upgrade, not an incompatible version bump.
// Keep v3 and later exports readable (user, 2026-10-10).
const FORMAT = { format: 'hazelle-chat', version: 3 };

// character: the one the chat was with where it was saved, by its id and name there. pictures: each illustration's and
// inlay's picture by its file id, so the chat's pictures go wherever the file goes.
export type ChatFile = {
  character: { id: string; name: string } | null;
  chat: Stored<'chat'>;
  entries: Stored<'entry'>[];
  memory: Stored<'memory'> | null;
  illustrations: Stored<'illustration'>[];
  remarks: Stored<'remark'>[];
  inlays: Stored<'inlay'>[];
  textfiles: Stored<'textfile'>[];
  lore: Stored<'lore'>[];
  pictures: Map<string, Uint8Array<ArrayBuffer>>;
};
type ChatFileError = 'not-chat-file' | 'other-version';

const decoded = (text: string) => {
  try {
    return fromBase64(text);
  } catch {
    return null;
  }
};

const row = <K extends Kind>({ id, kind, parent, rev, value }: Stored<K>): Stored<K> => ({ id, kind, parent, rev, value });

const PICTURED = ['illustration', 'inlay'] as const;

// The longest text every browser the app runs in holds as one string (V8's): the file is written and read as one.
const TEXT_MOST = 2 ** 29 - 24;

// Preserve fold order including pending writes; renumber revs from 1. Omit summary/streams and blocked-picture rows.
export async function chatFile({ store, files }: Pick<Session, 'store' | 'files'>, id: string): Promise<ApiResult<string>> {
  const chat = store.get('chat', id)!;
  const character = chat.value.character === null ? null : store.get('character', chat.value.character);
  const entries = [...store.children('entry', id)].sort(entryOrder).map((entry, index) => ({ ...row(entry), rev: index + 1 }));
  const memory = storedMemory(store, id);
  const lore = store.children('lore', id).map(row);
  const remarks = store.children('remark', id).map(row);
  const textfiles = store.children('textfile', id).map(row);
  const shown = PICTURED.flatMap((kind) => store.children(kind, id));
  const unique = new Map(shown.map(({ value }) => [value.file.id, value]));
  const written = (pictured: typeof shown, pictures: Record<string, string>) =>
    JSON.stringify({ ...FORMAT, character: character && { id: character.id, name: character.value.card.name }, rows: [row(chat), ...entries, ...(memory ? [row(memory)] : []), ...pictured.map(row), ...remarks, ...textfiles, ...lore], pictures });
  // Told before a picture is read: each adds its key, its base64 and the marks around them.
  const most = [...unique.values()].reduce((sum, { file, size }) => sum + file.id.length + 4 * Math.ceil(size / 3) + 6, written(shown, {}).length);
  if (most > TEXT_MOST) return { ok: false, error: 'too-large' };
  const pictures: Record<string, string> = {};
  for await (const [{ file }, read] of inOrder([...unique.values()], ({ file }) => files.read(file, { bulk: true }), { size: ({ size }) => size })) {
    if (!read.ok && read.error === 'file-blocked') continue;
    if (!read.ok) return read;
    pictures[file.id] = toBase64(read.data);
  }
  return { ok: true, data: written(shown.filter((each) => each.value.file.id in pictures), pictures) };
}

// Validate with backup checks: foreign-chat rows or missing referenced pictures reject the file.
// Older files legitimately omit newer chat-owned kinds.
export function readChatFile(json: unknown): { ok: true; file: ChatFile } | { ok: false; error: ChatFileError } {
  const refused = { ok: false, error: 'not-chat-file' } as const;
  if (!isRecord(json) || json.format !== FORMAT.format) return refused;
  if (json.version !== FORMAT.version) return { ok: false, error: 'other-version' };
  const { character, rows, pictures } = json;
  if (character !== null && !(isRecord(character) && typeof character.id === 'string' && typeof character.name === 'string')) return refused;
  if (!Array.isArray(rows) || !isRecord(pictures)) return refused;
  const read = rows.map(readRow);
  const chats = read.filter((each) => each?.kind === 'chat');
  if (chats.length !== 1) return refused;
  const chat = row(chats[0] as Stored<'chat'>);
  const entries: Stored<'entry'>[] = [];
  const illustrations: Stored<'illustration'>[] = [];
  const remarks: Stored<'remark'>[] = [];
  const inlays: Stored<'inlay'>[] = [];
  const textfiles: Stored<'textfile'>[] = [];
  const lore: Stored<'lore'>[] = [];
  const bytes = new Map<string, Uint8Array<ArrayBuffer>>();
  let memory: Stored<'memory'> | null = null;
  for (const each of read) {
    if (each === null) return refused;
    if (each.kind === 'chat') continue;
    if (each.parent !== chat.id) return refused;
    if (each.kind === 'entry') entries.push(row(each as Stored<'entry'>));
    else if (each.kind === 'lore') lore.push(row(each as Stored<'lore'>));
    else if (each.kind === 'remark') remarks.push(row(each as Stored<'remark'>));
    else if (each.kind === 'textfile') textfiles.push(row(each as Stored<'textfile'>));
    else if (each.kind === 'memory' && each.id === memoryId(chat.id) && !memory) memory = row(each as Stored<'memory'>);
    else if (each.kind === 'illustration' || each.kind === 'inlay') {
      const { file } = (each as Stored<(typeof PICTURED)[number]>).value;
      const picture = pictures[file.id];
      const opened = typeof picture === 'string' ? decoded(picture) : null;
      if (!opened) return refused;
      bytes.set(file.id, opened);
      if (each.kind === 'illustration') illustrations.push(row(each as Stored<'illustration'>));
      else inlays.push(row(each as Stored<'inlay'>));
    } else return refused;
  }
  return { ok: true, file: { character: character && { id: character.id as string, name: character.name as string }, chat, entries, memory, illustrations, remarks, inlays, textfiles, lore, pictures: bytes } };
}
