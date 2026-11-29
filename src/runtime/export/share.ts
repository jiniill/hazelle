import { FILE_ID } from '../../contracts/files';
import { LISTING_LENGTH, LISTING_PICTURES, PLUGIN_PLACES, type Listing, type PluginPlace } from '../../contracts/plugins';
import { COVER_LENGTH, type ShareCover } from '../../contracts/shares';
import { isRecord } from '../../record';
import { imageType } from '../../engine/import/card';
import type { Card } from '../../engine/import/types';
import { readTool, type ImportedTool } from '../../engine/import/tool';
import { toolId } from '../../model/tool';
import type { Stored } from '../../model/kinds';
import { live } from '../../model/library';
import { fromBase64, toBase64 } from '../../base64';
import { openFile, type FileRef } from '../../vault/files';
import { newShareKey, openShare, sealShare } from '../../vault/shares';
import { api, type ApiResult } from '../api';
import { charxContent, writeCharxFile, type CharxContent, type ExportStep } from './card-file';
import type { BackupOutput } from './backup-zip';
import { transfers, type Files } from '../files/files';
import { readShareState, shareOf } from './share-link';
import type { ObjectStore } from '../store/store';
import { noteStep, shareFailed } from '../diagnostics/auto-diagnosis';

// Version manifests are sealed with a key kept only in link fragments/vaults.
// Only a report sends the full keyed link to the server (server/shares).

// A character's manifest is the charx's content with each picture by its stored file, never its bytes. A plugin's is
// its installed file by its stored reference and the line its author wrote for this version.
const MANIFEST = 1;
const utf8 = new TextEncoder();
export const CHANGE_LENGTH = 120;
// The versions before this one a plugin's page folds away, newest first.
const HISTORY = 20;
// What a listed plugin's page reads beside its file: where it shows, its line and body, and its screenshots by their
// stored files. The author's next 게시 is filled from it.
export type Shelved = { place: PluginPlace; line: string; intro: string; pictures: FileRef[] };
// label: the version as the header wrote it. at: when it was published, by its author's clock; 0 for a version
// published before manifests kept it.
// What 게시 hands over: a screenshot kept from the last version as its ref, one picked now as its bytes.
export type ShelvedDraft = Omit<Shelved, 'pictures'> & { pictures: (FileRef | Uint8Array<ArrayBuffer>)[] };
export type Past = { label: string; at: number; change: string };
type SharedTool = { file: FileRef; change: string; at: number; shelved: Shelved | null; history: Past[] };
type Manifest = { kind: 'character'; content: CharxContent } | ({ kind: 'plugin' } & SharedTool);

function encodeManifest({ entries, pictures }: CharxContent): Uint8Array<ArrayBuffer> {
  return utf8.encode(JSON.stringify({
    format: MANIFEST,
    entries: entries.map(({ path, bytes }) => ({ path, bytes: toBase64(bytes) })),
    pictures: pictures.map(({ path, ref }) => ({ path, id: ref.id, key: ref.key })),
  }));
}

const encodeTool = ({ file, change, at, shelved, history }: SharedTool) => utf8.encode(JSON.stringify({ format: MANIFEST, plugin: { id: file.id, key: file.key, change, at, shelved, history } }));

const isRef = (value: unknown): value is FileRef => isRecord(value) && typeof value.id === 'string' && FILE_ID.test(value.id) && typeof value.key === 'string';

// null for a manifest with none, as every version published before the shelf is.
function decodeShelved(value: unknown): Shelved | null {
  if (!isRecord(value) || !PLUGIN_PLACES.includes(value.place as PluginPlace) || typeof value.line !== 'string' || typeof value.intro !== 'string' || !Array.isArray(value.pictures) || !value.pictures.every(isRef)) return null;
  return { place: value.place as PluginPlace, line: value.line, intro: value.intro, pictures: value.pictures.slice(0, LISTING_PICTURES).map(({ id, key }) => ({ id, key })) };
}

const decodeHistory = (value: unknown): Past[] =>
  Array.isArray(value) ? value.flatMap((past: unknown) => (isRecord(past) && typeof past.label === 'string' && typeof past.at === 'number' && typeof past.change === 'string' ? [{ label: past.label, at: past.at, change: past.change }] : [])) : [];

// null for anything but a manifest this format wrote.
function decodeManifest(bytes: Uint8Array): Manifest | null {
  try {
    const raw: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!isRecord(raw) || raw.format !== MANIFEST) return null;
    const { plugin } = raw;
    if (plugin !== undefined) {
      if (!isRecord(plugin) || typeof plugin.id !== 'string' || !FILE_ID.test(plugin.id) || typeof plugin.key !== 'string' || typeof plugin.change !== 'string') return null;
      return { kind: 'plugin', file: { id: plugin.id, key: plugin.key }, change: plugin.change, at: typeof plugin.at === 'number' ? plugin.at : 0, shelved: decodeShelved(plugin.shelved), history: decodeHistory(plugin.history) };
    }
    if (!Array.isArray(raw.entries) || !Array.isArray(raw.pictures)) return null;
    const entries = raw.entries.map((entry: unknown) => {
      if (!isRecord(entry) || typeof entry.path !== 'string' || typeof entry.bytes !== 'string') throw new Error('entry');
      return { path: entry.path, bytes: fromBase64(entry.bytes) };
    });
    const pictures = raw.pictures.map((picture: unknown) => {
      if (!isRecord(picture) || typeof picture.path !== 'string' || typeof picture.id !== 'string' || !FILE_ID.test(picture.id) || typeof picture.key !== 'string') throw new Error('picture');
      return { path: picture.path, ref: { id: picture.id, key: picture.key } };
    });
    return entries.some(({ path }) => path === 'card.json') ? { kind: 'character', content: { entries, pictures } } : null;
  } catch {
    return null;
  }
}

// The embed text a sharer may opt into: the card's name, its creator field and its notes' first line; none for a card
// without a name, which the embed could not title.
function coverOf(card: Pick<Card, 'name' | 'creator' | 'creatorNotes'>): ShareCover | null {
  const name = card.name.trim().slice(0, COVER_LENGTH.name);
  const line = card.creatorNotes.split('\n').map((each) => each.trim()).find(Boolean) ?? '';
  return name ? { name, creator: card.creator.trim().slice(0, COVER_LENGTH.creator), line: line.slice(0, COVER_LENGTH.line) } : null;
}

type Published = { share: Stored<'share'>; version: number };

// A first version makes the link under parent; a later one keeps it. The manifest is sealed under the link's key and
// stored among the account's files, named with the files it points at.
// listing: the version's place on the plugin shelf, which needs the link's key; made from that key once it is known.
async function publish(store: ObjectStore, files: Files, parent: string, manifest: Uint8Array<ArrayBuffer>, named: string[], cover: ShareCover | null, signal?: AbortSignal, listing: ((key: string) => Listing) | null = null): Promise<ApiResult<Published>> {
  const held = shareOf(store, parent);
  const key = held?.value.key ?? newShareKey();
  const stored = await files.put(await sealShare(key, manifest), signal);
  if (!stored.ok) return stored;
  const published = await api<{ id: string; version: number }>('POST', held ? `shares/${held.value.share}/versions` : 'shares', { manifest: stored.data, files: named, cover, listing: listing && listing(key) });
  if (!published.ok) return published;
  const { version } = published.data;
  if (held) return { ok: true, data: { share: held, version } };
  const created = await store.create('share', { share: published.data.id, key }, { parent });
  return created.ok ? { ok: true, data: { share: created.data, version } } : created;
}

// 링크 만들기 and 새 버전으로 바꾸기: the character as it is now. tools: modules left out, as 내보내기 counts them.
export async function publishShare(store: ObjectStore, files: Files, character: string, covered: boolean, signal?: AbortSignal): Promise<ApiResult<Published & { tools: number }>> {
  const content = charxContent(store, character);
  if (!content.ok) return content;
  const card = live(store.get('character', character))!.value.card;
  const published = await publish(store, files, character, encodeManifest(content.data), content.data.pictures.map(({ ref }) => ref.id), covered ? coverOf(card) : null, signal);
  return published.ok ? { ok: true, data: { ...published.data, tools: content.data.tools } } : published;
}

// 게시 and 새 버전 게시: the plugin's installed file as it is now. Only its author publishes it (username), since an
// update lands on the plugin of the same name and author; a RisuAI plugin travels as a file. shelved: 둘러보기에 올리기,
// null for a link only.
export async function publishTool(store: ObjectStore, files: Files, module: string, { change, shelved }: { change: string; shelved: ShelvedDraft | null }, username: string, signal?: AbortSignal): Promise<ApiResult<Published>> {
  noteStep('share:publish');
  const published = await publishOwn(store, files, module, change, shelved, username, signal);
  if (!published.ok) shareFailed('plugin-publish-failed', published.error, module);
  return published;
}

// The newest version of the link a plugin's author holds for it, for the next 게시 to be filled from and to fold into
// its history. null for a plugin with no link, or one whose link no longer opens (held, cut, removed).
export async function readPublished(store: ObjectStore, module: string): Promise<ApiResult<Extract<Opened, { kind: 'plugin' }> | null>> {
  const held = shareOf(store, module);
  if (!held) return { ok: true, data: null };
  const state = await readShareState(held.value.share);
  if (!state.ok) return state;
  if (state.data.state !== 'live') return { ok: true, data: null };
  const opened = await openVersion({ id: held.value.share, operator: false }, state.data.manifest, held.value.key);
  if (!opened.ok) return opened;
  return { ok: true, data: opened.data.kind === 'plugin' ? opened.data : null };
}

// A picture the account may not store (its size, the room left, a block) stops the publish.
async function savedPictures(files: Files, pictures: ShelvedDraft['pictures'], signal?: AbortSignal): Promise<ApiResult<FileRef[]>> {
  const saved = await files.save(pictures.filter((picture) => picture instanceof Uint8Array), { signal });
  if (!saved.ok) return saved;
  const fresh = [...saved.data];
  const refs = pictures.map((picture) => (picture instanceof Uint8Array ? fresh.shift()! : picture));
  return refs.every((ref) => ref !== null) ? { ok: true, data: refs } : { ok: false, error: 'picture-refused' };
}

async function publishOwn(store: ObjectStore, files: Files, module: string, change: string, shelved: ShelvedDraft | null, username: string, signal?: AbortSignal): Promise<ApiResult<Published>> {
  const tool = live(store.get('module', module)) ? store.get('tool', toolId(module))?.value : undefined;
  if (!tool) return { ok: false, error: 'gone' };
  const { manifest } = tool;
  if (manifest.risu) return { ok: false, error: 'not-native' };
  if (manifest.author !== username) return { ok: false, error: 'not-author' };
  const last = await readPublished(store, module);
  if (!last.ok) return last;
  const history = last.data ? [{ label: last.data.tool.manifest.version, at: last.data.at, change: last.data.change }, ...last.data.history].slice(0, HISTORY) : [];
  const pictures = await savedPictures(files, shelved?.pictures.slice(0, LISTING_PICTURES) ?? [], signal);
  if (!pictures.ok) return pictures;
  const shown = shelved && { place: shelved.place, line: shelved.line.trim().slice(0, LISTING_LENGTH.line), intro: shelved.intro.trim().slice(0, LISTING_LENGTH.intro), pictures: pictures.data };
  const sealed = encodeTool({ file: tool.file, change: change.trim().slice(0, CHANGE_LENGTH), at: Date.now(), shelved: shown, history });
  // A listed plugin's card is plain: its name, its author's account and its line; the list route writes 제작자 from the
  // account itself.
  const cover = shown && { name: manifest.displayName.trim().slice(0, COVER_LENGTH.name), creator: username, line: shown.line };
  const listing = shown && ((key: string): Listing => ({ key, place: shown.place, uses: manifest.uses, label: manifest.version, picture: shown.pictures[0] ?? null }));
  return publish(store, files, module, sealed, [tool.file.id, ...(shown?.pictures.map(({ id }) => id) ?? [])], cover, signal, listing);
}

export async function setShareCover(store: ObjectStore, share: Stored<'share'>, covered: boolean): Promise<ApiResult<undefined>> {
  const card = live(store.get('character', share.parent!))?.value.card;
  if (!card) return { ok: false, error: 'gone' };
  return api<undefined>('PUT', `shares/${share.value.share}/cover`, { cover: covered ? coverOf(card) : null });
}

// Where a share is read: its page reads the live link; the operator reads it in any state (server/admin).
export type ShareSource = { id: string; operator: boolean };
const base = ({ id, operator }: ShareSource) => (operator ? `admin/shares/${id}` : `shares/${id}`);

// One of a share's files, opened: a character's picture, a plugin's code or its screenshot.
export async function readSharedFile(source: ShareSource, ref: FileRef): Promise<ApiResult<Uint8Array<ArrayBuffer>>> {
  const body = await api<Uint8Array<ArrayBuffer>>('GET', `${base(source)}/files/${ref.id}`);
  if (!body.ok) return body;
  const bytes = await openFile(ref, body.data);
  return bytes ? { ok: true, data: bytes } : { ok: false, error: 'unreadable' };
}

// What the page shows of a version before anything is taken: the card's name, creator field and notes, and its face.
type Preview = { name: string; creator: string; notes: string; avatar: Blob | null };
// A plugin opens as the file an import reads, with its author's line for this version and what its page shows.
export type Opened = { kind: 'character'; content: CharxContent; preview: Preview } | ({ kind: 'plugin'; tool: ImportedTool } & Omit<SharedTool, 'file'>);

// A key that is not the link's, or a manifest it did not seal, answers 'unreadable'.
export async function openVersion(source: ShareSource, manifest: string, key: string): Promise<ApiResult<Opened>> {
  const body = await api<Uint8Array<ArrayBuffer>>('GET', `${base(source)}/files/${manifest}`);
  if (!body.ok) return body;
  const opened = await openShare(key, body.data);
  const decoded = opened && decodeManifest(opened);
  if (!decoded) return { ok: false, error: 'unreadable' };
  if (decoded.kind === 'plugin') {
    const file = await readSharedFile(source, decoded.file);
    if (!file.ok) return file;
    const read = readTool(file.data);
    const { change, at, shelved, history } = decoded;
    return read.ok ? { ok: true, data: { kind: 'plugin', tool: read.tool, change, at, shelved, history } } : { ok: false, error: 'unreadable' };
  }
  const { content } = decoded;
  const data = (() => {
    try {
      const raw: unknown = JSON.parse(new TextDecoder().decode(content.entries.find(({ path }) => path === 'card.json')!.bytes));
      return isRecord(raw) && isRecord(raw.data) ? raw.data : {};
    } catch {
      return {};
    }
  })();
  const text = (field: string) => (typeof data[field] === 'string' ? data[field] : '');
  const icon = content.pictures.find(({ path }) => path.startsWith('assets/icon/'));
  const face = icon ? await readSharedFile(source, icon.ref) : null;
  const type = face?.ok ? imageType(face.data) : null;
  return {
    ok: true,
    data: { kind: 'character', content, preview: { name: text('name'), creator: text('creator'), notes: text('creator_notes'), avatar: face?.ok && type ? new Blob([face.data], { type }) : null } },
  };
}

// 파일로 받기: the same charx 내보내기 writes, from the share's files.
export const writeShared = (source: ShareSource, content: CharxContent, output: BackupOutput, progress: (step: ExportStep) => void) =>
  writeCharxFile(content, (ref) => transfers.run(() => readSharedFile(source, ref), true), output, progress);

// The charx whole in memory, for 헤이젤로 가져오기, which reads it as a dropped file.
export async function sharedFile(source: ShareSource, content: CharxContent, name: string, progress: (step: ExportStep) => void): Promise<ApiResult<File>> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const written = await writeShared(source, content, { write: async (chunk) => void parts.push(chunk), close: async () => {}, abort: async () => {} }, progress);
  return written.ok ? { ok: true, data: new File(parts, name, { type: 'application/zip' }) } : written;
}
