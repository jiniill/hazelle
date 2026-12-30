import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { blankCard } from '../../engine/import/card';
import type { api, ApiResult } from '../../runtime/api';
import { Cues } from '../../runtime/chat/cues';
import { serverBackend } from '../../runtime/store/backend';
import { ReadModels } from '../../runtime/store/read-model';
import { ObjectStore } from '../../runtime/store/store';
import { randomBytes } from '../../vault/aead';
import { probeRoot } from '../ui/probe';
import { useUnreadReplies } from '../common/unreadReplies';
import { Arrivals } from './Arrivals';
import { navigate } from './router';

const toast = { show: vi.fn(), error: vi.fn() };
let session: unknown;
let open = 'open';
let arrivalToast = false;
vi.mock('../display', () => ({ useDisplay: () => ({ display: { arrivalToast } }) }));
vi.mock('../toast', () => ({ useToast: () => toast }));
vi.mock('../session', () => ({ useSession: () => session }));
vi.mock('./router', () => ({ useRoute: () => ({ kind: 'chat', id: open }), navigate: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

it('marks each background reply until its chat opens, always reports failures and only offers successful arrivals when enabled', async () => {
  let rev = 0;
  const request: typeof api = async <T,>(method: string): Promise<ApiResult<T>> => ({ ok: true, data: (method === 'GET'
    ? { timeline: 't', changes: [], cursor: 0, more: false, limits: { items: 100, bytes: 1_000_000, body: 100_000 } }
    : { revs: [++rev], timeline: 't' }) as T });
  const store = await ObjectStore.open('test', randomBytes(32), serverBackend(request));
  const character = await store.create('character', { card: blankCard('루나'), folder: null, loreFolders: [] });
  if (!character.ok) throw new Error(character.error);
  for (const id of ['open', 'away', 'other']) await store.create('chat', { title: null, character: character.data.id, models: {} }, { id });
  const cues = new Cues();
  session = { cues, store, read: new ReadModels(store) };
  const root = probeRoot();
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
  let dots: string[] = [];
  function List() {
    dots = [...useUnreadReplies().chats.keys()];
    return null;
  }
  const draw = () => act(() => root.render(<Arrivals accountId="test"><List /></Arrivals>));
  await draw();

  await act(() => {
    cues.emit('reply-ready', 'open');
    cues.emit('reply-started', 'away');
    cues.emit('reply-received', 'away');
    cues.emit('translated', 'away');
    cues.emit('reply-failed', 'away');
    cues.emit('reply-ready', 'missing');
  });
  expect(dots).toEqual([]);
  expect(toast.error).toHaveBeenCalledWith("'루나' 응답을 받지 못했어요", { action: expect.objectContaining({ label: '보기' }), rank: 'must' });

  await act(() => {
    cues.emit('reply-ready', 'away');
    cues.emit('reply-ready', 'other');
  });
  expect(dots).toEqual(['away', 'other']);
  expect(toast.show).not.toHaveBeenCalled();
  await act(() => root.render(null));
  open = 'away';
  await draw();
  expect(dots).toEqual(['away', 'other']);
  await act(async () => {
    const lease = store.retainChat('away');
    await lease.ready;
    lease.release();
  });
  expect(dots).toEqual(['other']);
  await act(async () => { await store.update('chat', 'other', (chat) => ({ ...chat, deleted: 1 })); });
  expect(dots).toEqual([]);

  arrivalToast = true;
  await draw();
  await act(() => cues.emit('reply-ready', 'open'));
  expect(dots).toEqual(['open']);
  expect(toast.show).toHaveBeenCalledWith("'루나' 응답이 도착했어요", { action: expect.objectContaining({ label: '보기' }) });
  toast.show.mock.calls[0]![1].action.onClick();
  expect(navigate).toHaveBeenCalledWith({ kind: 'chat', id: 'open' });
  await act(() => root.unmount());
  store.close();
});
