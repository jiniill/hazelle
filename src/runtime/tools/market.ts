import type { ListedPlugin, Market, MarketQuery } from '../../contracts/plugins';
import { imageType } from '../../engine/import/card';
import type { FileRef } from '../../vault/files';
import { api, type ApiResult } from '../api';
import { noteStep, shareFailed } from '../diagnostics/auto-diagnosis';
import { openVersion, readSharedFile, type Opened } from '../export/share';
import { readShareState } from '../export/share-link';

// The plugin shelf (둘러보기): the listed links anyone reads, and opening one with the key its listing gives.

export function readMarket({ q, place, plain, author, sort, after, limit }: MarketQuery): Promise<ApiResult<Market>> {
  const query = new URLSearchParams({ sort });
  if (q?.trim()) query.set('q', q.trim());
  if (place) query.set('place', place);
  if (plain) query.set('plain', '1');
  if (author) query.set('author', author);
  if (after) query.set('after', String(after));
  if (limit) query.set('limit', String(limit));
  return api<Market>('GET', `plugins?${query}`);
}

export const readListed = (id: string) => api<ListedPlugin>('GET', `plugins/${id}`);

// 둘러보기에서 내리기: the link stays.
export const unlistPlugin = (share: string) => api<undefined>('DELETE', `shares/${share}/listing`);

export type ListedOpen = { opened: Extract<Opened, { kind: 'plugin' }>; version: number; received: number };

// A listed plugin's newest version. The card's 제작자 is the account that listed it, so a file that names another
// author is refused here: taking it would land on, and from then on update, that author's plugin (importTool).
export async function openListed({ id, key, author }: Pick<ListedPlugin, 'id' | 'key' | 'author'>): Promise<ApiResult<ListedOpen>> {
  noteStep('market:open');
  const state = await readShareState(id);
  if (!state.ok) return state;
  if (state.data.state !== 'live') return { ok: false, error: state.data.state === 'held' ? 'share-held' : 'not-found' };
  const opened = await openVersion({ id, operator: false }, state.data.manifest, key);
  if (!opened.ok) return opened;
  if (opened.data.kind !== 'plugin') return { ok: false, error: 'unreadable' };
  if (opened.data.tool.manifest.author !== author) {
    shareFailed('plugin-take-failed', 'not-author', id);
    return { ok: false, error: 'not-author' };
  }
  return { ok: true, data: { opened: opened.data, version: state.data.version, received: state.data.received } };
}

// A shared plugin's picture (a card's face, a screenshot), kept while the app is open: the shelf draws the same ones
// again at every search and sort. null for a file that is no picture.
const KEPT = 120;
const pictures = new Map<string, Promise<ApiResult<Blob | null>>>();
export function readSharedPicture(share: string, ref: FileRef): Promise<ApiResult<Blob | null>> {
  const kept = pictures.get(ref.id);
  if (kept) return kept;
  const read = readSharedFile({ id: share, operator: false }, ref).then((file): ApiResult<Blob | null> => {
    if (!file.ok) return file;
    const type = imageType(file.data);
    return { ok: true, data: type ? new Blob([file.data], { type }) : null };
  });
  pictures.set(ref.id, read);
  // A failed read is asked again the next time it is shown.
  void read.then((answer) => !answer.ok && pictures.delete(ref.id));
  if (pictures.size > KEPT) pictures.delete(pictures.keys().next().value!);
  return read;
}
