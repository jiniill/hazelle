import { CLAIM_SETTLE_MS } from '../../contracts/files';
import type { Chat } from '../../model/chat';
import type { ToolUnit } from '../../model/tool';
import { packsOf } from '../chat/chat-context';
import { assetType } from '../../engine/import/card';
import { readToolFile, TOOL_READER } from '../../engine/import/risu-plugin';
import { fieldValue, type ImportedTool } from '../../engine/import/tool';
import { sha256Hex, sha256Id } from '../../hex';
import { without } from '../../model/fields';
import type { Stored } from '../../model/kinds';
import { live, type Asset, type Module } from '../../model/library';
import { badgesOf, toolId, type Badges, type ToolFile, type Tool, type ToolSource } from '../../model/tool';
import { dataBytes, isBinary, type Json, type Settings, type ToolManifest } from '../../tool-api/manifest';
import { LIMITS } from '../../tool-api/limits';
import { answerGrants, grantFields, GRANTS, grantsOf, type Answers, type Grant } from '../library/pack';
import type { ApiResult } from '../api';
import { MinuteRate } from '../minute-rate';
import type { BackupOutput } from '../export/backup-zip';
import { writeWhole } from '../export/export-file';
import type { FileRef } from '../../vault/files';
import type { Files } from '../files/files';
import type { Session } from '../session';
import type { ObjectStore } from '../store/store';
import type { Write } from '../store/object-writes';

// answered: the grants its dialog answered, which undoing it asks again.
export type ToolImport = { id: string; previous: Tool | null; answered: Grant[] };
// Values past a row (LIMITS.rowBytes) use toolfile: lazy reads avoid loading them at every account open.
// Their bytes count toward the picture budget.
const WRITE_PAUSE_MS = 1000;
// Past an upload's claim, so the sweep may release the file a write replaced.
const SWEEP_AFTER_MS = CLAIM_SETTLE_MS + 60_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

// A Risu header declares editable fields. setArgument can also store private keys in the same per-plugin
// settings, so an update that exposes a key sees the previous value. Native settings always require a field.
export function settingValue(manifest: ToolManifest, key: string, value: unknown): Settings[string] | undefined {
  const field = manifest.settings.find((item) => item.key === key);
  if (manifest.risu) {
    if (!key || key.length > LIMITS.keyChars.value) return;
    if (!field) return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)) ? value : undefined;
    if (field.type === 'number') {
      const number = typeof value === 'string' && /^[-+]?\d+$/.test(value.trim()) ? Number(value) : value;
      return typeof number === 'number' && Number.isSafeInteger(number) ? number : undefined;
    }
  }
  return field && fieldValue(field, value) ? value : undefined;
}

export function toolSettings(manifest: ToolManifest, values: Settings): Settings {
  const defaults = Object.fromEntries(manifest.settings.flatMap((field) => field.default === undefined ? [] : [[field.key, field.default]]));
  // Values survive a version that removes or changes a field; reverting code must not discard the user's settings.
  const settings = { ...defaults, ...values };
  if (manifest.risu) for (const field of manifest.settings) {
    if (field.type !== 'number' || !Object.hasOwn(values, field.key)) continue;
    const number = settingValue(manifest, field.key, values[field.key]);
    if (number !== undefined) settings[field.key] = number;
  }
  return settings;
}

// The tool of the same identity, which an import of this manifest replaces.
export const sameTool = (store: Pick<ObjectStore, 'list'>, { name, author }: ToolManifest) =>
  store.list('tool').find(({ value }) => value.manifest.name === name && value.manifest.author === author);

// Carry manifest name and description onto the module only where the user has not edited them away.
const manifestCopy = (current: Pick<Module, 'name' | 'description'>, from: ToolManifest, to: ToolManifest): Partial<Pick<Module, 'name' | 'description'>> => ({
  ...(current.name === from.displayName && to.displayName !== from.displayName && { name: to.displayName }),
  ...(current.description === from.description && to.description !== from.description && { description: to.description }),
});

// The grants an install asks: every one the file uses where it is new, those of the uses it adds over the version here.
export const asksOf = (previous: ToolManifest | null, manifest: ToolManifest): Grant[] => grantsOf(previous ? manifest.uses.filter((use) => !previous.uses.includes(use)) : manifest.uses);

// from: the share version the file was taken from, which becomes the plugin's source; an import from anywhere else
// keeps the source the plugin already holds.
// answers: what the install's dialog answered for the grants it asked. They are saved once the code is, so an import
// that fails grants nothing; one that does not save is asked again by the plugin's card.
export async function importTool(store: ObjectStore, files: Files, { manifest, bytes }: ImportedTool, from?: Omit<ToolSource, 'file'>, answers: Answers = {}): Promise<ApiResult<ToolImport>> {
  const existing = sameTool(store, manifest);
  // Reimport never revives a binned identity or leaves a second live copy beside it.
  if (existing && !live(store.get('module', existing.parent!))) return { ok: false, error: 'gone' };
  const uploaded = await files.save([bytes]);
  if (!uploaded.ok) return uploaded;
  const file = uploaded.data[0];
  if (!file) return { ok: false, error: 'tool-file-refused' };
  const previous = existing?.value ?? null;
  const source = from ? { ...from, file: file.id } : previous?.source;
  const value: Tool = { manifest, file, size: bytes.byteLength, reader: TOOL_READER, settings: toolSettings(manifest, previous?.settings ?? {}), ...(source && { source }) };
  if (existing) return updateTool(store, existing, manifest, () => value, answers);
  const id = crypto.randomUUID();
  const saved = await store.batch([
    { type: 'create', kind: 'module', id, parent: null, value: { name: manifest.displayName, description: manifest.description, namespace: null, loreFolders: [], regex: [], triggers: [], toggles: [], ...grantFields(answers) } },
    { type: 'create', kind: 'tool', id: toolId(id), parent: id, value },
  ]);
  return saved.ok ? { ok: true, data: { id, previous: null, answered: Object.keys(answers) as Grant[] } } : saved;
}

// An update of existing to the reading manifest. next makes the new row of the row as it is then; null leaves it.
async function updateTool(store: ObjectStore, existing: Stored<'tool'>, manifest: ToolManifest, next: (current: Tool) => Tool | null, answers: Answers): Promise<ApiResult<ToolImport>> {
  const id = existing.parent!;
  // Reset new-use consent before exposing code; failed saves may re-ask but must never grant silently.
  // Re-ask only affected uses: adding memory must preserve model consent.
  const asks = asksOf(existing.value.manifest, manifest).map((grant) => GRANTS[grant]);
  // A pick for a model the new version no longer declares, or declares of another kind, goes with it.
  const held = store.get('module', id)!.value;
  const kindOf = ({ models }: ToolManifest, picked: string) => {
    const line = models?.find((each) => each.id === picked);
    return line && (line.kind ?? 'text');
  };
  const dropped = Object.keys(held.models ?? {}).filter((picked) => {
    const was = kindOf(existing.value.manifest, picked);
    const is = kindOf(manifest, picked);
    return is === undefined || (was !== undefined && was !== is);
  });
  const copy = manifestCopy(held, existing.value.manifest, manifest);
  if (asks.length || dropped.length || Object.keys(copy).length) {
    const reset = await store.update('module', id, (current) =>
      current.deleted === undefined ? {
        ...asks.reduce((module, asked) => without(module, asked), current),
        ...(current.models && { models: dropped.reduce((models, picked) => without(models, picked), current.models) }),
        ...copy,
      } : null);
    if (!reset.ok) return reset;
  }
  const saved = await store.update('tool', existing.id, (current) => {
    const value = live(store.get('module', id)) ? next(current) : null;
    return value && { ...value, settings: toolSettings(manifest, current.settings) };
  });
  if (!saved.ok) return saved;
  const answered = Object.keys(answers) as Grant[];
  if (answered.length) await answerGrants(store, id, answers);
  return { ok: true, data: { id, previous: existing.value, answered } };
}

// A stored manifest is today's reading of the stored file (design §6.10). bytes, the file's, that read otherwise are
// saved as an update of the same file is, unless a later reader made the stored one, whose reading an earlier reader
// never takes back. A file today's reader refuses keeps the reading it was installed with.
export async function rereadTool(store: ObjectStore, module: string, file: FileRef, bytes: Uint8Array<ArrayBuffer>): Promise<ApiResult<unknown>> {
  const stored = store.get('tool', toolId(module));
  const read = readToolFile(bytes);
  if (!stored || stored.value.file.id !== file.id || (stored.value.reader ?? 0) > TOOL_READER || !read.ok || JSON.stringify(read.tool.manifest) === JSON.stringify(stored.value.manifest)) return { ok: true, data: null };
  const { manifest } = read.tool;
  // Over the file read only: an update that lands meanwhile is not taken back.
  return updateTool(store, stored, manifest, (current) => (current.file.id === file.id ? { ...current, manifest, reader: TOOL_READER } : null), {});
}

// The file as it was imported, which imports again as the same plugin; its settings and data stay in the account.
export async function exportTool(store: ObjectStore, files: Files, module: string, output: BackupOutput): Promise<ApiResult<null>> {
  const tool = live(store.get('module', module)) ? store.get('tool', toolId(module))?.value : undefined;
  const read: ApiResult<Uint8Array<ArrayBuffer>> = tool ? await files.read(tool.file) : { ok: false, error: 'gone' };
  if (read.ok) return writeWhole(output, read.data);
  await output.abort();
  return read;
}

// answered: the import's, whose answers were given to the code this takes away.
export async function undoToolImport(store: ObjectStore, module: string, previous: Tool, answered: Grant[]): Promise<ApiResult<Stored<'tool'>>> {
  // The toast outlives the plugin: by the time it is pressed the module may be binned or gone.
  const held = live(store.get('module', module));
  const from = store.get('tool', toolId(module))?.value.manifest;
  const copy = held && from ? manifestCopy(held.value, from, previous.manifest) : {};
  if (Object.keys(copy).length || answered.length) {
    const restored = await store.update('module', module, (current) => current.deleted === undefined ? { ...answered.reduce((module, grant) => without(module, GRANTS[grant]), current), ...copy } : null);
    if (!restored.ok) return restored;
  }
  return store.update('tool', toolId(module), (current) => live(store.get('module', module)) ? { ...previous, settings: toolSettings(previous.manifest, current.settings) } : null);
}

export async function setToolSettings({ store }: Pick<Session, 'store'>, module: string, change: Settings): Promise<ApiResult<unknown>> {
  let full = false;
  const result = await store.update('tool', toolId(module), (current) => {
    if (!live(store.get('module', module))) return null;
    const settings = { ...current.settings };
    for (const [key, value] of Object.entries(change)) {
      const next = settingValue(current.manifest, key, value);
      if (next === undefined) return null;
      Object.defineProperty(settings, key, { value: next, enumerable: true, writable: true, configurable: true });
    }
    if (current.manifest.risu && dataBytes('', settings) > LIMITS.rowBytes.value) { full = true; return null; }
    return { ...current, settings };
  });
  return full ? { ok: false, error: 'too-large' } : result;
}

// Every device addresses the same key. The module separates equal key names owned by different tools; a chat's badge
// record has one part fewer, so no key a tool names reaches its id.
export const toolDataId = (module: string, key: string) => sha256Id(`${module}\0${key}`);
export const toolChatId = (module: string, chat: string, key: string | null) => sha256Id(key === null ? `${module}\0${chat}` : `${module}\0${chat}\0${key}`);

// The first part keeps it apart from every toolDataId and toolAssetId.
export const toolFileId = (module: string, key: string) => sha256Id(`file\0${module}\0${key}`);

const rowOf = (store: ObjectStore, module: string, key: string) => store.children('tooldata', module).find(({ value }) => value.key === key);
const fileOf = (store: ObjectStore, module: string, key: string) => store.children('toolfile', module).find(({ value }) => value.key === key);

type ToolValue = Json | Hazelle.Binary;
const binarySize = (value: Hazelle.Binary) => value instanceof Blob ? value.size : value.byteLength;
const valueBytes = (key: string, value: ToolValue) => isBinary(value) ? binarySize(value) : dataBytes(key, value);
const tooLarge = (value: ToolValue, size: number) => isBinary(value)
  ? size > LIMITS.binaryValueBytes.value || (value instanceof Blob && value.type.length > LIMITS.keyChars.value)
  : size > LIMITS.storageValueBytes.value;
const fileSize = (key: string, size: number, type = '') => encoder.encode(key).byteLength + size + type.length;
export const fileBytes = ({ key, size, format }: ToolFile) => fileSize(key, size, typeof format === 'object' ? format.blob : '');

export async function toolData({ store, files }: Pick<Session, 'store' | 'files'>, module: string, key: string): Promise<ApiResult<ToolValue | undefined>> {
  const row = rowOf(store, module, key);
  if (row) return { ok: true, data: row.value.value };
  const held = fileOf(store, module, key);
  if (!held) return { ok: true, data: undefined };
  const { format } = held.value;
  const read = await files.read(held.value.file, format === 'json' ? {} : { slot: held });
  if (!read.ok) return read;
  if (format === 'buffer') return { ok: true, data: read.data.buffer };
  if (format === 'bytes') return read;
  if (typeof format === 'object') return { ok: true, data: new Blob([read.data], { type: format.blob }) };
  try {
    return { ok: true, data: JSON.parse(decoder.decode(read.data)) as Json };
  } catch {
    return { ok: false, error: 'unreadable' };
  }
}
export const toolKeys = (store: ObjectStore, module: string): string[] =>
  [...store.children('tooldata', module), ...store.children('toolfile', module)].map(({ value }) => value.key);

// The file holds just the bytes. Their kind is part of the encrypted row, so even identical bytes can be read
// as different types under different keys.
async function fileData(value: ToolValue): Promise<{ format: ToolFile['format']; bytes: Uint8Array<ArrayBuffer> }> {
  if (value instanceof Blob) return { format: { blob: value.type }, bytes: new Uint8Array(await value.arrayBuffer()) };
  if (value instanceof ArrayBuffer) return { format: 'buffer', bytes: new Uint8Array(value) };
  if (value instanceof Uint8Array) return { format: 'bytes', bytes: value };
  return { format: 'json', bytes: encoder.encode(JSON.stringify(value)) };
}

export async function setToolData({ store, files }: Pick<Session, 'store' | 'files'>, module: string, key: string, value: ToolValue): Promise<ApiResult<unknown>> {
  if (!live(store.get('module', module))) return { ok: false, error: 'gone' };
  if (key.length > LIMITS.keyChars.value) return { ok: false, error: 'key-too-long' };
  const bytes = valueBytes(key, value);
  if (tooLarge(value, bytes)) return { ok: false, error: 'too-large' };
  const binary = isBinary(value);
  let total = binary ? fileSize(key, bytes, value instanceof Blob ? value.type : '') : bytes;
  if (!binary) {
    for (const row of store.children('tooldata', module)) if (row.value.key !== key) total += dataBytes(row.value.key, row.value.value);
  }
  for (const row of store.children('toolfile', module)) {
    if (row.value.key !== key && (row.value.format !== 'json') === binary) total += fileBytes(row.value);
  }
  if (total > (binary ? LIMITS.binaryBytes : LIMITS.storageBytes).value) return { ok: false, error: 'too-large' };
  const writes: Write[] = [];
  let kept: { id: string; body: Uint8Array<ArrayBuffer> } | undefined;
  const inRow = !binary && bytes <= LIMITS.rowBytes.value;
  if (inRow) writes.push({ type: 'restore', kind: 'tooldata', id: await toolDataId(module, key), parent: module, value: { key, value } });
  else {
    const data = await fileData(value);
    const saved = await files.save([data.bytes], binary ? { keep: (id, body) => { kept = { id, body }; } } : {});
    if (!saved.ok) return saved;
    const [file] = saved.data;
    if (!file) return { ok: false, error: 'files-full' };
    writes.push({ type: 'restore', kind: 'toolfile', id: await toolFileId(module, key), parent: module, value: { key, size: data.bytes.byteLength, format: data.format, file } });
  }
  const other = inRow ? fileOf(store, module, key) : rowOf(store, module, key);
  if (other) writes.push({ type: 'remove', id: other.id });
  const result = await store.batch(writes);
  if (result.ok && kept) {
    const row = fileOf(store, module, key);
    if (row && row.value.file.id === kept.id && row.value.format !== 'json') await store.cachedBinary(row, kept.body);
  }
  return result;
}

// Only delete the version the user saw. A plugin can have replaced it or moved it back to JSON in the meantime.
export async function removeToolBinary({ store, files }: Pick<Session, 'store' | 'files'>, row: Stored<'toolfile'>): Promise<ApiResult<null>> {
  const held = store.get('toolfile', row.id);
  if (!held || held.rev !== row.rev || held.value.format === 'json') return { ok: false, error: 'gone' };
  const removed = await store.remove(row.id);
  if (removed.ok) void files.sweep();
  return removed;
}

export async function deleteToolData(store: ObjectStore, module: string, key: string): Promise<ApiResult<unknown>> {
  const held = [rowOf(store, module, key), fileOf(store, module, key)].flatMap((row) => row ? [{ type: 'remove' as const, id: row.id }] : []);
  return held.length ? store.batch(held) : { ok: true, data: null };
}

// Module-owned assets use module + content-hash ids, distinct from toolDataId.
// Repeated saves across devices reuse the same row/file without upload; removal follows the module.
export const toolAssetId = (module: string, name: string) => sha256Id(`asset\0${module}\0${name}`);

// Assets as a tool is told of them. saved: a file is one the tool saved only under the id a save gives that name;
// another is the user's.
export async function toldAssets(store: Pick<ObjectStore, 'children'>, module: string, assets: Stored<'asset'>[]): Promise<Hazelle.CardAsset[]> {
  const held = store.children('asset', module);
  return Promise.all(assets.map(async ({ id, value }) => {
    const same = held.find((asset) => asset.value.file.id === value.file.id);
    return { id, name: value.name, type: value.type, saved: same && same.id === await toolAssetId(module, same.value.name) ? same.value.name : null };
  }));
}

// The tool's own saved assets a write names, each under the name it joins what is written by.
export const savedAssets = (store: Pick<ObjectStore, 'get'>, module: string, assets: Hazelle.SavedAsset[]): Promise<Asset[]> =>
  Promise.all(assets.map(async ({ name, saved }) => {
    const asset = store.get('asset', await toolAssetId(module, saved));
    if (!asset) throw new Error(`This tool saved no asset named ${saved}`);
    return { ...asset.value, name };
  }));

export async function saveToolAsset(store: ObjectStore, files: Files, module: string, bytes: Uint8Array<ArrayBuffer>): Promise<ApiResult<string>> {
  if (!live(store.get('module', module))) return { ok: false, error: 'gone' };
  const type = assetType(bytes);
  if (!type) return { ok: false, error: 'unsupported-file' };
  const name = await sha256Hex(bytes);
  const id = await toolAssetId(module, name);
  if (store.get('asset', id)) return { ok: true, data: name };
  const saved = await files.save([bytes]);
  if (!saved.ok) return saved;
  const [file] = saved.data;
  if (!file) return { ok: false, error: 'picture-refused' };
  // restore, as for toolchat: over a row the user deleted on the module page as well as where none was written.
  const written = await store.batch([{ type: 'restore', kind: 'asset', id, parent: module, value: { name, type, size: bytes.byteLength, file } }]);
  return written.ok ? { ok: true, data: name } : written;
}

// null: the module holds no picture by that name, another module's included.
export async function readToolAsset(store: ObjectStore, files: Files, module: string, name: string): Promise<ApiResult<Uint8Array<ArrayBuffer> | null>> {
  const asset = store.get('asset', await toolAssetId(module, name));
  return asset ? files.read(asset.value.file) : { ok: true, data: null };
}

const chatRows = (store: ObjectStore, module: string, chat: string) => store.children('toolchat', chat).filter(({ value }) => value.module === module);
export const toolChatData = (store: ObjectStore, module: string, chat: string, key: string): Json | undefined => chatRows(store, module, chat).find(({ value }) => value.key === key)?.value.value;
export const toolChatKeys = (store: ObjectStore, module: string, chat: string): string[] => chatRows(store, module, chat).flatMap(({ value }) => (value.key === null ? [] : [value.key]));
export const toolBadges = (store: ObjectStore, module: string, chat: string): Badges => chatRows(store, module, chat).map(({ value }) => badgesOf(value)).find(Boolean) ?? {};

// Save event chat data and badges in one batch/rate unit, not one write per key; null clears a badge.
export async function saveToolChat(store: ObjectStore, module: string, chat: string, data: [string, Json | undefined][], badges: { message: string; version: string; text: string | null }[]): Promise<ApiResult<null>> {
  if (!live(store.get('module', module))) return { ok: false, error: 'gone' };
  const existing = chatRows(store, module, chat);
  const stored = new Map(existing.map((row) => [row.value.key, row.id]));
  const rows = new Map(existing.map((row) => [row.value.key, row.value.value]));
  const changed = new Map<string | null, Json | undefined>(data);
  if (data.some(([key]) => key.length > LIMITS.keyChars.value)) return { ok: false, error: 'key-too-long' };
  if (data.some(([key, value]) => value !== undefined && dataBytes(key, value) > LIMITS.rowBytes.value)) return { ok: false, error: 'too-large' };
  if (badges.length) {
    const held = { ...toolBadges(store, module, chat) };
    for (const { message, version, text } of badges) {
      if (text === null) delete held[message];
      else held[message] = { version, text };
    }
    changed.set(null, Object.keys(held).length ? held : undefined);
  }
  for (const [key, value] of changed) {
    if (value === undefined) rows.delete(key);
    else rows.set(key, value);
  }
  if ([...rows].reduce((sum, [key, value]) => sum + dataBytes(key ?? '', value), 0) > LIMITS.chatDataBytes.value) return { ok: false, error: 'too-large' };
  const writes: Write[] = [];
  for (const [key, value] of changed) {
    const id = await toolChatId(module, chat, key);
    // restore writes over a held or deleted row alike, and creates one never written.
    if (value !== undefined) writes.push({ type: 'restore', kind: 'toolchat', id, parent: chat, value: { module, key, value } });
    else if (stored.has(key)) writes.push({ type: 'remove', id: stored.get(key)! });
  }
  return writes.length ? store.batch(writes) : { ok: true, data: null };
}

export const toolsOf = (store: ObjectStore, chat: Chat): ToolUnit[] => packsOf(store, chat).flatMap(({ id, module }) => {
  const tool = module && store.get('tool', toolId(id));
  return tool ? [{ module: id, tool: tool.value }] : [];
});

type PendingData = { value: ToolValue | undefined; waiting: { resolve(): void; reject(error: Error): void }[] };
type DataQueue = { pending: Map<string, PendingData>; timer: ReturnType<typeof setTimeout> | null; running: boolean };

export class ToolStorage {
  private readonly queues = new Map<string, DataQueue>();
  // A file's value by its key, read once: a file is named by its sealed bytes, so a value written again names another.
  private readonly files = new Map<string, { id: string; read: Promise<ApiResult<ToolValue | undefined>> }>();
  // Replaced files remain counted until a sweep after the claim window; rate-limit whole-account sweeps
  // and retry once for files too recent to release on the first pass.
  private sweep: { timer: ReturnType<typeof setTimeout>; again: boolean } | null = null;
  private closed = false;
  private readonly rate = new MinuteRate(LIMITS.writesAMinute.value);

  take(module: string) {
    if (this.closed) throw new Error('closed');
    if (!this.rate.take(module)) throw new Error('too-many-writes');
  }
  constructor(private readonly session: Pick<Session, 'store' | 'files'>) {}

  async read(module: string, key: string): Promise<ToolValue | undefined> {
    const slot = `${module}\0${key}`;
    // Do not keep decrypted model binaries alive for the lifetime of the session.
    const held = fileOf(this.session.store, module, key)?.value;
    const file = held?.format === 'json' ? held.file.id : undefined;
    if (file === undefined) this.files.delete(slot);
    else if (this.files.get(slot)?.id !== file) this.files.set(slot, { id: file, read: toolData(this.session, module, key) });
    const read = await (this.files.get(slot)?.read ?? toolData(this.session, module, key));
    if (read.ok) return read.data;
    if (this.files.get(slot)?.id === file) this.files.delete(slot);
    throw new Error(read.error);
  }

  async write(module: string, key: string, value: ToolValue | undefined): Promise<void> {
    // The merge pause is part of the write's original timeline, not a new write after an account restore.
    const result = await this.session.store.pinned(() => this.enqueue(module, key, value));
    if (result && !result.ok) throw new Error(result.error);
  }

  private enqueue(module: string, key: string, value: ToolValue | undefined): Promise<void> {
    if (this.closed) return Promise.reject(new Error('closed'));
    if (key.length > LIMITS.keyChars.value) return Promise.reject(new Error('key-too-long'));
    if (value !== undefined && tooLarge(value, valueBytes(key, value))) return Promise.reject(new Error('too-large'));
    const queue = this.queues.get(module) ?? { pending: new Map(), timer: null, running: false };
    if (isBinary(value)) {
      let bytes = binarySize(value);
      for (const [other, pending] of queue.pending) if (other !== key && isBinary(pending.value)) bytes += binarySize(pending.value);
      if (bytes > LIMITS.binaryBytes.value) return Promise.reject(new Error('too-large'));
    }
    this.queues.set(module, queue);
    const promise = new Promise<void>((resolve, reject) => {
      const pending = queue.pending.get(key);
      if (pending) { pending.value = value; pending.waiting.push({ resolve, reject }); }
      else queue.pending.set(key, { value, waiting: [{ resolve, reject }] });
    });
    this.schedule(module, queue);
    return promise;
  }

  cancel(module: string) {
    const queue = this.queues.get(module);
    if (!queue) return;
    if (queue.timer) clearTimeout(queue.timer);
    queue.timer = null;
    for (const pending of queue.pending.values()) for (const waiter of pending.waiting) waiter.reject(new Error('closed'));
    queue.pending.clear();
    // Rate history survives restarts and reimports of the same module.
  }

  close() {
    this.closed = true;
    if (this.sweep) clearTimeout(this.sweep.timer);
    this.sweep = null;
    for (const module of this.queues.keys()) this.cancel(module);
  }

  private sweepLater() {
    if (this.closed) return;
    if (this.sweep) { this.sweep.again = true; return; }
    const sweep = this.sweep = {
      again: false,
      timer: setTimeout(() => {
        this.sweep = null;
        void this.session.files.sweep();
        if (sweep.again) this.sweepLater();
      }, SWEEP_AFTER_MS),
    };
  }

  private schedule(module: string, queue: DataQueue) {
    if (this.closed || queue.timer || queue.running || !queue.pending.size) return;
    queue.timer = setTimeout(() => {
      queue.timer = null;
      void this.flush(module, queue);
    }, WRITE_PAUSE_MS);
  }

  private async flush(module: string, queue: DataQueue) {
    queue.running = true;
    const pending = [...queue.pending];
    queue.pending.clear();
    try {
      for (const [key, { value, waiting }] of pending) {
        try {
          if (this.closed) throw new Error('closed');
          this.take(module);
          const before = fileOf(this.session.store, module, key)?.value.file.id;
          const result = value === undefined ? await deleteToolData(this.session.store, module, key) : await setToolData(this.session, module, key, value);
          if (!result.ok) throw new Error(result.error);
          if (before !== undefined && fileOf(this.session.store, module, key)?.value.file.id !== before) this.sweepLater();
          for (const waiter of waiting) waiter.resolve();
        } catch (error) {
          for (const waiter of waiting) waiter.reject(error instanceof Error ? error : new Error(String(error)));
        }
      }
    } finally {
      queue.running = false;
      this.schedule(module, queue);
    }
  }
}
