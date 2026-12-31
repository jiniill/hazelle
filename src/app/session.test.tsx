import { act } from 'react';
import { serverBackend } from '../runtime/store/backend';
import { expect, it, vi } from 'vitest';
import type { ChatScope } from '../engine/render';
import type { Chat } from '../model/chat';
import { AccountFacts } from '../runtime/account/account';
import type { ApiResult, api } from '../runtime/api';
import { plainDisplay, ReadModels, type Opening, type ScreenChat } from '../runtime/store/read-model';
import type { Session } from '../runtime/session';
import { ObjectStore } from '../runtime/store/store';
import type { Turn } from '../runtime/chat/talk';
import * as display from '../runtime/chat/chat-context';
import { randomBytes } from '../vault/aead';
import { AssetUrls } from '../runtime/files/assets';
import { SessionProvider, type Account, useAssetUrl, useChatDisplay, useChatModel, useChatOpening, useReplying } from './session';
import { probeRoot } from './ui/probe';

const facts = new AccountFacts({ suspended: false, state: 'active', storage: { bytes: 0, bytesCap: null, fileBytes: 0, fileBytesCap: null }, unreadNotices: 0, unreadBoard: 0 });
const account: Account = { admin: false, localProviders: [], proxy: false, facts, guest: null, onChangePassword: async () => null, onLock() {}, onLogout: async () => null };

// A store over a server that holds nothing and takes every write.
function openStore() {
  let rev = 0;
  const request: typeof api = async <T,>(method: string): Promise<ApiResult<T>> => ({ ok: true, data: (method === 'GET'
    ? { timeline: 't', changes: [], cursor: 0, more: false, limits: { items: 100, bytes: 1_000_000, body: 100_000 } }
    : { revs: [++rev], timeline: 't' }) as T });
  return ObjectStore.open('test', randomBytes(32), serverBackend(request));
}

it('C: composer and panel re-renders skip display, while streaming recomputes without replacing unchanged rows', async () => {
  const store = await openStore();
  const lease = store.retainChat('chat');
  await lease.ready;
  const chat: Chat = { title: null, character: null, models: {} };
  await store.create('chat', chat, { id: 'chat' });
  await store.create('entry', { type: 'message', role: 'user', text: '{{lastmessage}}', at: 0, receipt: null }, { parent: 'chat' });
  const read = new ReadModels(store);
  let turn: Turn | null = null;
  const listeners = new Set<() => void>();
  const talk = { snapshot: (id: string) => (turn?.chat === id ? turn : null), subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); } };
  const illustrator = { snapshot: () => new Map(), subscribe: () => () => true };
  const translator = { snapshot: () => ({ live: new Map() }), subscribe: () => () => true };
  const session = { store, read, talk, illustrator, translator, display: plainDisplay(store) } as unknown as Session;
  const opening: Opening = { chat, messages: [] };
  const screen = { width: 800, height: 600 } satisfies NonNullable<ChatScope['screen']>;
  let view: ScreenChat;
  function Probe({ composer, panel }: { composer: string; panel: boolean }) {
    view = useChatDisplay('chat', { ...opening }, { ...screen });
    void composer;
    void panel;
    return null;
  }
  const root = probeRoot();
  const render = (composer: string, panel: boolean) => root.render(<SessionProvider session={session} account={account}><Probe composer={composer} panel={panel} /></SessionProvider>);
  const displayed = vi.spyOn(display, 'evaluateChat');
  try {
    await act(() => render('', false));
    const initial = view!;
    displayed.mockClear();
    await act(() => render('typing', false));
    await act(() => render('typing', true));
    expect(view!).toBe(initial);
    expect(displayed).not.toHaveBeenCalled();
    turn = { chat: 'chat', said: null, reply: { id: 'reply', message: null, replaces: null, continues: null, by: null }, text: 'one', reasoning: '' };
    await act(() => { for (const listener of listeners) listener(); });
    const first = view!;
    turn = { ...turn, text: 'one two' };
    await act(() => { for (const listener of listeners) listener(); });
    expect(displayed).toHaveBeenCalledTimes(2);
    expect(view!.display.texts[0]).toBe('one two');
    expect(view!.messages[0]).toBe(first.messages[0]);
    expect(view!.messages[1]).not.toBe(first.messages[1]);
    const streaming = view!;
    await act(() => render('more typing', false));
    expect(view!).toBe(streaming);
    expect(displayed).toHaveBeenCalledTimes(2);
  } finally {
    await act(() => root.unmount());
    read.close();
    lease.release();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it('hands a chat its turn\'s reply, and renders it once for all the chunks of its text', async () => {
  let turn: Turn | null = null;
  const listeners = new Set<() => void>();
  const talk = { snapshot: (id: string) => (turn?.chat === id ? turn : null), subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); } };
  const session = { store: {}, talk } as unknown as Session;
  let renders = 0;
  let replying: Turn['reply'] | null = null;
  function Probe() {
    renders += 1;
    replying = useReplying('chat');
    return null;
  }
  const root = probeRoot();
  const tell = (next: Turn | null) => act(() => {
    turn = next;
    for (const listener of listeners) listener();
  });
  try {
    await act(() => root.render(<SessionProvider session={session} account={account}><Probe /></SessionProvider>));
    expect(replying).toBeNull();
    const reply = { id: 'reply', message: null, replaces: null, continues: null, by: null };
    await tell({ chat: 'chat', said: null, reply, text: 'one', reasoning: '' });
    const drawn = renders;
    await tell({ chat: 'chat', said: null, reply, text: 'one two', reasoning: '' });
    expect(replying).toBe(reply);
    expect(renders).toBe(drawn);
    await tell(null);
    expect(replying).toBeNull();
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

function mountedPictures() {
  const store = {
    get: (_kind: string, id: string) => ({ value: { type: 'image/png', file: { id, key: 'k' } } }),
    subscribe: () => () => {},
  } as unknown as ObjectStore;
  const read = vi.fn(async () => ({ ok: true as const, data: new Uint8Array(1) }));
  const assets = new AssetUrls(store, { read }, 0);
  const session = { store, assets } as Session;
  const root = probeRoot();
  const shown = new Map<string, string | undefined>();
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  function Row({ row, picture }: { row: string; picture: string }) {
    const url = useAssetUrl([picture]);
    shown.set(row, url('asset', picture));
    return null;
  }
  return {
    shown, revoke, read,
    // And the task its pictures are told in, once read.
    render: async (rows: [string, string][]) => {
      await act(() => root.render(
        <SessionProvider session={session} account={account}>
          {rows.map(([row, picture]) => <Row key={row} row={row} picture={picture} />)}
        </SessionProvider>,
      ));
      await act(() => new Promise((resolve) => setTimeout(resolve)));
    },
    close: async () => {
      await act(() => root.unmount());
      assets.close();
      revoke.mockRestore();
      vi.unstubAllGlobals();
    },
  };
}

it('releases only pictures whose mounted rows leave or stop using them with no inactive budget', async () => {
  const pictures = mountedPictures();
  try {
    await pictures.render([['earlier', 'a'], ['current', 'b']]);
    const a = pictures.shown.get('earlier');
    const b = pictures.shown.get('current');
    expect(a).toMatch(/^blob:/);
    expect(b).toMatch(/^blob:/);
    await pictures.render([['current', 'b']]);
    expect(pictures.revoke).toHaveBeenCalledExactlyOnceWith(a);
    expect(pictures.shown.get('current')).toBe(b);
    await pictures.render([['current', 'c']]);
    expect(pictures.revoke.mock.calls).toEqual([[a], [b]]);
    expect(pictures.shown.get('current')).toMatch(/^blob:/);
  } finally {
    await pictures.close();
  }
});

it('draws again only the row whose picture loaded', async () => {
  const loads = new Map<string, () => void>();
  const store = { get: (_kind: string, id: string) => ({ value: { type: 'image/png', file: { id, key: 'k' } } }), subscribe: () => () => {} } as unknown as ObjectStore;
  const read = ({ id }: { id: string }) => new Promise<ApiResult<Uint8Array<ArrayBuffer>>>((resolve) => loads.set(id, () => resolve({ ok: true, data: new Uint8Array(1) })));
  const assets = new AssetUrls(store, { read });
  const root = probeRoot();
  const draws = new Map<string, (string | undefined)[]>();
  function Row({ picture }: { picture: string }) {
    const url = useAssetUrl([picture]);
    draws.set(picture, [...(draws.get(picture) ?? []), url('asset', picture)]);
    return null;
  }
  try {
    await act(() => root.render(<SessionProvider session={{ store, assets } as Session} account={account}><Row picture="a" /><Row picture="b" /></SessionProvider>));
    // AssetUrls batches notifications in a later task, after the read promise settles.
    await act(() => new Promise<void>((resolve) => {
      const unsubscribe = assets.subscribe(() => {
        unsubscribe();
        resolve();
      });
      loads.get('a')!();
    }));
    expect(draws.get('a')).toEqual([undefined, expect.stringMatching(/^blob:/)]);
    expect(draws.get('b')).toEqual([undefined]);
  } finally {
    await act(() => root.unmount());
    assets.close();
    vi.unstubAllGlobals();
  }
});

it('shares a picture until its last row leaves, holding replacement owners before releasing old ones', async () => {
  const pictures = mountedPictures();
  try {
    await pictures.render([['first', 'shared'], ['second', 'shared']]);
    const shared = pictures.shown.get('first');
    expect(shared).toMatch(/^blob:/);
    expect(pictures.shown.get('second')).toBe(shared);
    await pictures.render([['second', 'shared']]);
    expect(pictures.revoke).not.toHaveBeenCalled();
    await pictures.render([['replacement', 'shared']]);
    expect(pictures.shown.get('replacement')).toBe(shared);
    expect(pictures.revoke).not.toHaveBeenCalled();
    expect(pictures.read).toHaveBeenCalledTimes(1);
    await pictures.render([]);
    expect(pictures.revoke).toHaveBeenCalledExactlyOnceWith(shared);
  } finally {
    await pictures.close();
  }
});

it('a chat passes from the hold that opened it to its page without being unloaded between', async () => {
  const store = await openStore();
  await store.create('chat', { title: null, character: null, models: {} } satisfies Chat, { id: 'chat' });
  const read = new ReadModels(store);
  const session = { store, read } as unknown as Session;
  const states: string[] = [];
  const unsubscribe = store.subscribe(() => states.push(store.scopeState('chat')));
  let opening = false;
  let state = '';
  const Held = () => { opening = useChatOpening('chat'); return null; };
  const Shown = () => { state = useChatModel('chat').state; return null; };
  const root = probeRoot();
  const render = (shown: boolean) => root.render(<SessionProvider session={session} account={account}>{shown ? <Shown /> : <Held />}</SessionProvider>);
  try {
    act(() => render(false));
    expect(opening).toBe(true);
    await act(async () => {});
    expect(opening).toBe(false);
    states.length = 0;
    await act(() => render(true));
    expect(state).toBe('loaded');
    expect(states).not.toContain('unloaded');
    expect(states).not.toContain('loading');
  } finally {
    await act(() => root.unmount());
    unsubscribe();
    read.close();
    vi.unstubAllGlobals();
  }
});
