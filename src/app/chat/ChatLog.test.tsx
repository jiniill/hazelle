import { act, Fragment, isValidElement, useEffect, useSyncExternalStore, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { pictureSizes } from '../../engine/illustrate';
import { shown, type Message, type Receipt } from '../../model/chat';
import type { Stored } from '../../model/kinds';
import { Cues } from '../../runtime/chat/cues';
import { withTurn, type Shown, type Turn } from '../../runtime/chat/talk';
import { navigate } from '../shell/router';
import { Button, EditBox, IconButton, MenuItem, type StoryMessage } from '../ui';
import { probeRoot } from '../ui/probe';
import { ChatLog } from './ChatLog';
import { rowPart } from './rowPart';
import type { OpenChat } from './useChat';

type Split = { icon?: unknown; label: string; actions?: { label: string; onClick: () => void }[] };
const cues = new Cues();
const announced = vi.fn<(words: string) => null>(() => null);
type Row = ComponentProps<typeof StoryMessage>;
const rendered = vi.fn<(props: Row) => null>(() => null);
const divided = vi.fn<(props: Split) => null>(() => null);
const live = vi.hoisted(() => ({ origin: null as { title: string } | null, edits: { forgetOrigin: vi.fn() } }));
const translations = vi.hoisted(() => ({ live: new Map<string, string>(), listeners: new Set<() => void>() }));
let connection: Stored<'connection'> | null = null;
vi.mock('../shell/router', () => ({ navigate: vi.fn() }));
vi.mock('../session', () => ({
  useSession: () => ({ cues }),
  useStored: (kind: string, id: string | null) => kind === 'connection' && connection?.id === id ? connection : null,
  useChatSummary: () => live.origin,
  useAssetUrl: () => () => undefined,
  useTranslatingVersion: (version: string) => ({
    text: useSyncExternalStore((listener) => (translations.listeners.add(listener), () => translations.listeners.delete(listener)), () => translations.live.get(version) ?? null),
    failed: null,
    awaited: false,
  }),
}));
vi.mock('./ChatEdits', () => ({ useChatEdits: () => live.edits }));
vi.mock('./useReveal', () => ({ useReveal: (_version: string, text: string) => ({ text, revealing: false }) }));
vi.mock('../ui', async (original) => ({
  ...await original<typeof import('../ui')>(),
  ReplyStatus: ({ children }: { children: string }) => {
    useEffect(() => { announced(children); }, [children]);
    return null;
  },
  StoryMessage: (props: Row) => rendered(props),
  Divider: (props: Split) => divided(props),
  useWide: () => true,
  Viewport: ({ keys, children }: { keys: string[]; children: (index: number) => ReactNode }) => keys.map((key, index) => <Fragment key={key}>{children(index)}</Fragment>),
}));

afterEach(() => { connection = null; vi.unstubAllGlobals(); });

const picture = { id: 'picture', value: { version: 'old', at: 1, scene: { paragraph: 0 } } } as Stored<'illustration'>;
const closed = { open: false, from: null };
const modelMenu = { read: () => closed, subscribe: () => () => {}, set: () => {} };
const messageTools: OpenChat['messageTools'] = [];
const lineage = vi.fn();
let status = 'HP 7';
let bookmarked = new Set<string>();
const frame = (messages: OpenChat['messages'], item: OpenChat['item'] = null, translated: Record<string, string> = {}) => ({
  chatId: 'chat', newReply: null, item, messages, texts: messages.map((message) => shown(message).text), keys: messages.map(({ id }) => id),
  view: { translated: messages.map(({ id }) => (translated[id] === undefined ? null : { text: translated[id], boxes: [] })) },
  names: { character: { name: 'Bot', image: null }, me: null, modelName: null },
  decor: { bot: true, css: '', buttons: 'inert' },
  agents: { pre: false, post: true }, features: { translate: true, illustrate: true, mascot: false }, translate: { original: false },
  awaited: () => false, flipped: new Set(),
  pictures: new Map([['old', [picture]]]), placed: new Map(), illustrating: new Map(), pictureSizes: pictureSizes({}), readings: new Map(), keptOf: () => false,
  remarks: new Map(), polishing: new Map(), badges: new Map([['old', ['badge']]]), messageTools, rooms: new Map(),
  hosted: (index: number) => index === 0 ? [{ id: 'status', script: 0, html: status, at: 'top', message: 0 }] : [],
  offered: () => [{ id: 'status', name: 'Status', marked: true }],
  bookmarked, states: [], busy: true, branching: false, editing: null, timePin: null, scroll: { seek: null }, modelMenu,
  actions: { watch: () => () => {}, copy: () => {}, lineage },
}) as unknown as OpenChat;

it('renders only changed rows through chunks and translation, including rebuilt feature values and illustrated history', async () => {
  const history: Message[] = [{ id: 'old', role: 'assistant', at: 1, selected: 0, versions: [{ id: 'old', seed: 'old', text: 'Before', at: 1, receipt: null, edited: false }] }];
  const turn: Turn = { chat: 'chat', said: null, reply: { id: 'new', message: null, replaces: null, continues: null, by: null }, text: 'Now', reasoning: '' };
  const counts = () => ['old', 'new'].map((id) => rendered.mock.calls.filter(([props]) => props.id === id).length);
  const root = probeRoot();
  try {
    await act(() => root.render(<ChatLog chat={frame(withTurn(history, turn, 'chat'))} />));
    expect(counts()).toEqual([1, 1]);
    const chunk = withTurn(history, { ...turn, text: 'Now more' }, 'chat');
    await act(() => root.render(<ChatLog chat={frame(chunk)} />));
    expect(counts()).toEqual([1, 2]);
    translations.live = new Map([['new', '지금']]);
    await act(() => translations.listeners.forEach((listener) => listener()));
    expect(counts()).toEqual([1, 3]);
    // The translation being written shows once the display has it.
    const latest = () => htmls(rendered.mock.calls.findLast(([props]) => props.id === 'new')![0]).join('');
    expect(latest()).not.toContain('지금');
    const translated = { new: '<i>지금</i>' };
    await act(() => root.render(<ChatLog chat={frame(chunk, null, translated)} />));
    expect(counts()).toEqual([1, 4]);
    expect(latest()).toContain('<i>지금</i>');
    status = 'HP 6';
    await act(() => root.render(<ChatLog chat={frame(chunk, null, translated)} />));
    expect(counts()).toEqual([2, 4]);
    bookmarked = new Set(['old']);
    await act(() => root.render(<ChatLog chat={frame(chunk, null, translated)} />));
    expect(counts()).toEqual([3, 4]);
    await act(() => root.render(<ChatLog chat={frame(chunk, null, translated)} />));
    expect(counts()).toEqual([3, 4]);
  } finally {
    await act(() => root.unmount());
  }

  // @ts-expect-error A new structured row field must declare its equality rule at its producer.
  rowPart({ feature: { enabled: true } }, {});
});

it('marks the split with the origin as it is named now, its kept name once the origin is gone, an act that opens the map and one that forgets it', async () => {
  const messages: Shown[] = [{ id: 'u1', role: 'user', at: 1, selected: 0, live: null, versions: [{ id: 'u1', seed: 'u1', text: 'Hi', at: 1, receipt: null, edited: false }] }];
  const item = { id: 'branch', chat: { title: null, character: null, models: {}, origin: { id: 'a', name: '그때 이름', after: 'u1' } } } as OpenChat['item'];
  const split = () => divided.mock.calls.map(([props]) => props).findLast((props) => props.icon)!;
  const labels = () => split().actions!.map(({ label }) => label);
  live.origin = { title: '지금 이름' };
  const root = probeRoot();
  try {
    await act(() => root.render(<ChatLog chat={frame(messages, item)} />));
    expect(split().label).toBe("'지금 이름'에서 분기됨");
    expect(labels()).toEqual(['원본 보기', '분기 지도', '원본 연결 끊기']);
    split().actions![1]!.onClick();
    expect(lineage).toHaveBeenCalled();
    split().actions![2]!.onClick();
    expect(live.edits.forgetOrigin).toHaveBeenCalledWith('branch');
    live.origin = null;
    await act(() => root.render(<ChatLog chat={frame(messages, item)} />));
    expect(split().label).toBe("삭제된 채팅 '그때 이름'에서 분기됨");
    expect(labels()).toEqual(['분기 지도', '원본 연결 끊기']);

    // A chat carried on has no split: its mark stands before its first message.
    const carried = { ...item!, chat: { ...item!.chat, origin: { id: 'a', name: '그때 이름', after: null, shared: 20, left: 12 } } };
    live.origin = { title: '지금 이름' };
    divided.mockClear();
    await act(() => root.render(<ChatLog chat={frame(messages, carried)} />));
    expect(divided.mock.calls.map(([props]) => props).filter((props) => props.icon).map(({ label }) => label)).toEqual(["'지금 이름'에서 이어짐 · 이전 메시지 12개는 장기 기억에 담김"]);
    expect(labels()).toEqual(['원본 보기', '분기 지도', '원본 연결 끊기']);
  } finally {
    await act(() => root.unmount());
  }
});

// Every html a message's row draws.
const htmls = (node: unknown): string[] => {
  if (Array.isArray(node)) return node.flatMap(htmls);
  if (isValidElement(node)) return htmls(node.props);
  if (!node || typeof node !== 'object') return [];
  return Object.entries(node).flatMap(([key, value]) => (key === 'html' && typeof value === 'string' ? [value] : key === 'children' ? htmls(value) : []));
};

// Every name a message's row gives its controls: labels, and words a button holds.
const names = (node: unknown): string[] => {
  if (Array.isArray(node)) return node.flatMap(names);
  if (isValidElement(node)) return Object.entries(node.props as Record<string, unknown>).flatMap(([key, value]) => (key === 'label' || key === 'children') && typeof value === 'string' ? [value] : names(value));
  if (node && typeof node === 'object' && 'label' in node && typeof node.label === 'string') return [node.label];
  return [];
};

it('names each act on a reply once: 다시 시도 on a failed one, and → apart from ⟳ on the last version', async () => {
  const failed = { state: 'failed', error: { kind: 'offline' } } as Receipt;
  const version = (id: string, receipt: Receipt | null) => ({ id, seed: id, text: receipt ? '' : id, at: 1, receipt, edited: false });
  const messages: Shown[] = [
    { id: 'u1', role: 'user', at: 1, selected: 0, live: null, versions: [version('u1', null)] },
    { id: 'a1', role: 'assistant', at: 1, selected: 1, live: null, versions: [version('v1', null), version('v2', null)] },
    { id: 'u2', role: 'user', at: 1, selected: 0, live: null, versions: [version('u2', null)] },
    { id: 'a2', role: 'assistant', at: 1, selected: 0, live: null, versions: [version('v3', failed)] },
  ];
  const row = (id: string) => rendered.mock.calls.findLast(([props]) => props.id === id)![0];
  const named = (id: string) => [row(id).tools, row(id).after, row(id).children].flatMap(names);
  const root = probeRoot();
  try {
    await act(() => root.render(<ChatLog chat={{ ...frame(messages), busy: false }} />));
    expect(named('a2').filter((name) => name === '다시 시도')).toHaveLength(1);
    expect(named('a1')).toEqual(expect.arrayContaining(['다시 생성', '새 버전']));
  } finally {
    await act(() => root.unmount());
  }
});

function controls<T>(node: unknown, type: ComponentType<T>): T[] {
  if (Array.isArray(node)) return node.flatMap((child) => controls(child, type));
  if (!isValidElement(node)) return [];
  if (node.type === type) return [node.props as T];
  return Object.values(node.props as Record<string, unknown>).flatMap((child) => controls(child, type));
}

it('disables version deletion in both places while busy and leaves whole-message deletion alone', async () => {
  const root = probeRoot();
  const version = (id: string) => ({ id, seed: id, text: id, at: 1, receipt: null, edited: false });
  const multi: Shown = { id: 'a', role: 'assistant', at: 1, selected: 1, live: null, versions: [version('a'), version('b')] };
  const single = { ...multi, id: 'c', selected: 0, versions: [version('c')] };
  const tools = (id: string) => rendered.mock.calls.findLast(([props]) => props.id === id)![0].tools;
  const button = (id: string) => controls(tools(id), IconButton).find(({ label }) => label === '삭제')!;
  const item = (label: string) => controls(tools('a'), MenuItem).find((each) => each.label === label)!;
  try {
    await act(() => root.render(<ChatLog chat={frame([multi, single])} />));
    expect(item('이 버전만 삭제').disabled).toBe(true);
    expect(item('여기부터 끝까지 삭제').disabled).toBeFalsy();
    expect(button('c').disabled).toBeFalsy();
    await act(() => root.render(<ChatLog chat={frame([multi])} />));
    expect(button('a').disabled).toBe(true);
    await act(() => root.render(<ChatLog chat={{ ...frame([multi]), busy: false }} />));
    expect(button('a').disabled).toBeFalsy();
  } finally {
    await act(() => root.unmount());
  }
});

it('closes the editor on Escape and discards only on the explicit cancel button', async () => {
  const root = probeRoot();
  const closeEdit = vi.fn();
  const cancelEdit = vi.fn();
  const chat = frame([{ id: 'm', role: 'user', at: 1, selected: 0, live: null, versions: [{ id: 'v', seed: 'v', text: 'old', at: 1, receipt: null, edited: false }] }]);
  try {
    await act(() => root.render(<ChatLog chat={{ ...chat, editing: { id: 'm', text: 'draft', translation: null }, actions: { ...chat.actions, closeEdit, cancelEdit } }} />));
    const { children, tools } = rendered.mock.lastCall![0];
    const box = controls(children, EditBox)[0]!;
    box.onKeyDown({ key: 'Escape', altKey: false, nativeEvent: {}, preventDefault() {} } as React.KeyboardEvent<HTMLTextAreaElement>);
    expect(closeEdit).toHaveBeenCalledOnce();
    expect(cancelEdit).not.toHaveBeenCalled();
    controls(tools, Button).find((button) => button.children === '취소')!.onClick!();
    expect(cancelEdit).toHaveBeenCalledOnce();
  } finally {
    await act(() => root.unmount());
  }
});

it('leads only credential failures with the original connection, using its sign-in method, until it is gone', async () => {
  const root = probeRoot();
  const actions = async (error: Receipt['error']) => {
    const receipt = { state: 'failed', connection: 'original', error } as Receipt;
    const reply: Shown = { id: 'fail', role: 'assistant', at: 1, selected: 0, live: null, versions: [{ id: 'v', seed: 'v', text: '', at: 1, receipt, edited: false }] };
    await act(() => root.render(<ChatLog chat={frame([reply])} />));
    return controls(rendered.mock.lastCall![0].children, Button);
  };
  const lead = async (error: Receipt['error']) => (await actions(error))[0]!.children;
  try {
    connection = { id: 'original', value: { type: 'openrouter' } } as Stored<'connection'>;
    const [first, retry] = await actions({ kind: 'provider', status: 403, detail: '' });
    expect(first!.children).toBe('키 바꾸기');
    first!.onClick!();
    expect(navigate).toHaveBeenCalledWith({ kind: 'connection', id: 'original', credentials: true });
    expect(retry).toMatchObject({ children: '다시 시도', variant: 'secondary' });
    expect(await lead({ kind: 'refused', code: 'unreadable-key' })).toBe('키 바꾸기');
    expect(await lead({ kind: 'provider', status: 429, detail: '401 invalid key' })).toBe('다시 시도');
    connection.value.type = 'copilot';
    const auth = { kind: 'provider' as const, status: 401, detail: '' };
    const [signIn] = await actions(auth);
    expect(signIn!.children).toBe('다시 로그인');
    signIn!.onClick!();
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'connection', id: 'original', credentials: true });
    expect(await lead({ kind: 'no-token' })).toBe('다시 로그인');
    connection = null;
    expect(await lead(auth)).toBe('다시 시도');
  } finally {
    await act(() => root.unmount());
  }
});

it('requests composer focus after the failed version leaves only once a different model is picked', async () => {
  const root = probeRoot();
  const receipt = { state: 'failed', error: { kind: 'no-token' } } as Receipt;
  const reply: Shown = { id: 'fail', role: 'assistant', at: 1, selected: 0, live: null, versions: [{ id: 'v', seed: 'v', text: '', at: 1, receipt, edited: false }] };
  const chat = frame([reply]);
  const set = vi.fn();
  const retry = vi.fn();
  const focusAfter = vi.fn();
  try {
    await act(() => root.render(<ChatLog chat={{ ...chat, busy: false, modelMenu: { ...modelMenu, set }, actions: { ...chat.actions, retry, focusAfter } }} />));
    controls(rendered.mock.lastCall![0].children, Button).find((button) => button.children === '다른 모델로')!.onClick!();
    expect(focusAfter).not.toHaveBeenCalled();
    set.mock.lastCall![0].afterPick();
    expect(focusAfter).toHaveBeenCalledExactlyOnceWith(reply);
    expect(retry).toHaveBeenCalledExactlyOnceWith(reply);
  } finally {
    await act(() => root.unmount());
  }
});

it('announces one start and arrival across chunks, ignoring history, other chats, translation and failure', async () => {
  const history = { id: 'a', role: 'assistant' as const, at: 1, selected: 0, versions: [{ id: 'a', seed: 'a', text: 'old', at: 1, receipt: null, edited: false }] };
  const root = probeRoot();
  const draw = (id: string | null, text = '') => {
    const turn: Turn | null = id ? { chat: 'chat', said: null, reply: { id, message: null, replaces: null, continues: null, by: 'user' }, text, reasoning: '' } : null;
    const chat = frame(withTurn([history], turn, 'chat'));
    return act(() => root.render(<ChatLog chat={{ ...chat, newReply: id }} />));
  };
  const heard = () => announced.mock.calls.flatMap(([words]) => words || []);
  announced.mockClear();
  try {
    await draw(null);
    await act(() => cues.emit('reply-received', 'elsewhere'));
    expect(heard()).toEqual([]);
    await draw('reply');
    await draw('reply', 'one');
    await draw('reply', 'one two');
    await act(() => cues.emit('reply-received', 'chat'));
    await draw(null);
    await act(() => cues.emit('reply-ready', 'chat'));
    await act(() => cues.emit('translated', 'chat'));
    expect(heard()).toEqual(['응답을 쓰고 있어요.', '응답이 도착했어요.']);
    await draw('failed');
    await act(() => cues.emit('reply-failed', 'chat'));
    await draw(null);
    expect(announced.mock.lastCall).toEqual(['']);
  } finally {
    await act(() => root.unmount());
  }
});
