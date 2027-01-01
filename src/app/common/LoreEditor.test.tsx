import { act, useImperativeHandle, useLayoutEffect, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Lore } from '../../model/library';
import type { Stored } from '../../model/kinds';
import { blankLore } from '../../runtime/library/lore';
import type { ListItem, NavBarProps, SearchField, SelectionBar, TextField } from '../ui';
import { probeRoot } from '../ui/probe';
import { useLorePage } from './LoreEditor';
import { Saves } from './saveQueue';
import { SEARCH_FROM } from './search';

const folders = [{ id: 'town', name: '지역 › 마을' }];
let entries: Stored<'lore'>[];
beforeEach(() => {
  vi.clearAllMocks();
  entries = Array.from({ length: SEARCH_FROM }, (_, i) => ({
    kind: 'lore', id: String(i), parent: 'owner', rev: 1,
    value: { ...blankLore({ children: () => [] }, 'owner'), folder: 'town', name: `인물${i}`, keys: [`인물${i}`, `별명${i}`] },
  }));
});
const update = vi.fn(async (_: string, id: string, apply: (value: Lore) => Lore) => {
  const entry = entries.find((entry) => entry.id === id)!;
  entry.value = apply(entry.value);
  return { ok: true, data: entry };
});
const batch = vi.fn();
const saves = new Saves({ addEventListener() {}, removeEventListener() {} }, () => 0);
vi.mock('../session', () => ({
  useStore: () => ({ update, batch, get: (_: string, id: string) => entries.find((row) => row.id === id) }),
  useSaves: () => saves,
  useChildren: () => entries,
  useStored: (_: string, id: string) => entries.find((entry) => entry.id === id) ?? null,
}));
const undoable = vi.fn();
vi.mock('../toast', () => ({ useToast: () => ({ undoable, failed: vi.fn() }) }));

const actions = new Map<string, () => void>();
function Action({ label, children, onClick }: { label?: string; children?: string; onClick: () => void }) {
  useLayoutEffect(() => {
    const name = label ?? children!;
    actions.set(name, onClick);
    return () => { actions.delete(name); };
  });
  return null;
}
const rows = new Map<string, ComponentProps<typeof ListItem>>();
const focus = vi.fn();
const scroll = vi.fn();
let search: ComponentProps<typeof SearchField>;
let content: ComponentProps<typeof TextField>;
function Column({ children }: { children: ReactNode }) { return children; }
vi.mock('../ui', async (original) => ({
  ...await original<typeof import('../ui')>(),
  Section: ({ action, children }: { action: ReactNode; children: ReactNode }) => <>{action}{children}</>,
  MoreMenu: Column,
  MenuItem: Action,
  Button: Action,
  Menu: Column,
  SelectionBar: ({ beside, children }: ComponentProps<typeof SelectionBar>) => <>{beside}{children}</>,
  Divider: () => null,
  List: Column,
  Stack: Column,
  Row: () => null,
  TextField: () => null,
  ChoiceGroup: () => null,
  PhraseField: () => null,
  Disclosure: () => null,
  SearchField: (props: typeof search) => { search = props; return null; },
  ListItem: function Item(props: ComponentProps<typeof ListItem>) {
    useImperativeHandle(props.ref, () => ({ isConnected: true, focus: () => focus(props.title), scrollIntoView: scroll }) as unknown as HTMLButtonElement);
    useLayoutEffect(() => {
      rows.set(props.title, props);
      return () => { rows.delete(props.title); };
    });
    return <>{props.detail}{props.children}</>;
  },
}));
vi.mock('./TranslatableField', () => ({ TranslatableField: (props: typeof content) => { content = props; return null; } }));

function Book() {
  return useLorePage({ owner: { kind: 'module', id: 'owner' }, folders, drill: true, open: null, onOpen: () => {} }).body;
}

const press = (name: string) => act(() => rows.get(name)!.onClick!());
const choose = (label: string) => act(() => actions.get(label)!());

it('drills into a search result, returns to the same rows and focus, and unfolds several on a wide page', async () => {
  const root = probeRoot();
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  let head: NavBarProps | undefined;
  function Probe({ drill }: { drill: boolean }) {
    const [open, onOpen] = useState<string | null>(null);
    const page = useLorePage({ owner: { kind: 'module', id: 'owner' }, folders, drill, open, onOpen });
    head = page.head;
    return page.body;
  }
  try {
    await act(() => root.render(<Probe drill />));
    await press('지역');
    await press('마을');
    const kit = await vi.importActual<typeof import('../ui')>('../ui');
    const result = rows.get('인물0')!;
    expect(result.description).toBe('별명0');
    expect(renderToStaticMarkup(<kit.List tree places label="목록"><kit.ListItem {...result} /></kit.List>)).not.toContain('aria-expanded');
    await act(() => search.onChange('별명0'));
    await press('인물0');
    expect(head).toMatchObject({ title: '인물0', description: folders[0]!.name, backLabel: '로어북' });
    expect(content).toMatchObject({ fill: true, lines: 12 });
    expect(rows.size).toBe(0);
    await act(() => head!.rename!.onChange('이름'));
    await act(() => content.onChange('본문'));
    await act(async () => head!.onBack!());
    expect(update).toHaveBeenCalledExactlyOnceWith('lore', '0', expect.any(Function));
    expect(entries[0]!.value).toMatchObject({ name: '이름', content: '본문' });
    expect(search.value).toBe('별명0');
    expect(focus).not.toHaveBeenCalled();
    frames.forEach((run) => run(0));
    expect(focus).toHaveBeenCalledExactlyOnceWith('이름');
    expect(scroll).toHaveBeenCalledOnce();
    await act(() => search.onChange(''));
    expect(rows.get('지역')?.expanded).toBe(true);
    expect(rows.get('마을')?.expanded).toBe(true);
    await act(() => root.render(<Probe drill={false} />));
    await press('이름');
    await press('인물1');
    expect(head).toBeUndefined();
    expect(rows.get('이름')?.expanded).toBe(true);
    expect(rows.get('인물1')?.expanded).toBe(true);
    expect(content).toMatchObject({ fill: false, lines: 8 });
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('picks a folded path level, keeps folding separate and shows a mixed pick after unpicking one entry', async () => {
  const root = probeRoot();
  const pick = () => rows.get('지역')!.groupPick!;
  try {
    await act(() => root.render(<Book />));
    await choose('선택');
    expect(pick()).toMatchObject({ ticked: 0, rows: entries.length });
    await act(() => pick().onChange(true));
    expect(pick().ticked).toBe(entries.length);
    await press('지역');
    await press('마을');
    for (const entry of entries) expect(rows.get(entry.value.name)?.selected).toBe(true);
    await press('인물0');
    expect(pick().ticked).toBe(entries.length - 1);
    expect(rows.get('마을')!.groupPick!.ticked).toBe(entries.length - 1);
    await press('지역');
    expect(rows.has('마을')).toBe(false);
    expect(pick().ticked).toBe(entries.length - 1);
    const kit = await vi.importActual<typeof import('../ui')>('../ui');
    const markup = renderToStaticMarkup(<kit.List tree label="목록"><kit.ListItem {...rows.get('지역')!} /></kit.List>);
    expect(markup).toMatch(/<\/button>.*type="checkbox"/);
    expect(markup).not.toContain('메뉴');
    await act(() => pick().onChange(false));
    expect(pick()).toMatchObject({ ticked: 0, rows: entries.length });
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('lists names and keywords first, lights only content hits and picks every result', async () => {
  entries[0]!.value.content = '첫 줄\nSea and sea';
  entries[1]!.value.keys = ['SEA'];
  entries[2]!.value.content = 'sea';
  entries[3]!.value.name = 'Seaside';
  entries[3]!.value.content = 'sea';
  const root = probeRoot();
  try {
    await act(() => root.render(<Book />));
    await act(() => search.onChange(' sea '));
    expect([...rows.keys()]).toEqual(['인물1', 'Seaside', '인물0', '인물2']);
    expect(rows.get('인물1')!.description).toBe('SEA');
    expect(rows.get('Seaside')!.description).toBe('인물3, 별명3');
    const kit = await vi.importActual<typeof import('../ui')>('../ui');
    const markup = renderToStaticMarkup(<kit.ListItem {...rows.get('인물0')!} />);
    expect(markup).toMatch(/첫 줄 <mark[^>]*>Sea<\/mark> and sea/);
    await choose('선택');
    await choose('모두 선택');
    await act(() => search.onChange(''));
    expect(rows.get('지역')!.groupPick!.ticked).toBe(4);
    await press('지역');
    await press('마을');
    for (const [i, entry] of entries.entries()) expect(rows.get(entry.value.name)?.selected).toBe(i < 4);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('stops 항목과 폴더 모두 삭제 before the batch when a queued entry cannot be saved', async () => {
  const root = probeRoot();
  const failed = vi.fn();
  try {
    await act(() => root.render(<Book />));
    saves.queue<Lore>('lore:0', async () => ({ ok: false, error: 'storage-full' }), failed).change({ content: '편집' });
    await choose('선택');
    await choose('항목과 폴더 모두 삭제');
    expect(failed).toHaveBeenCalledOnce();
    expect(batch).not.toHaveBeenCalled();
    expect(rows.get('지역')!.groupPick).toBeUndefined();
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('moves a live pick to a full path, skipping entries already there or gone, and offers one undo', async () => {
  const root = probeRoot();
  entries[0]!.value.folder = null;
  entries[1]!.value.folder = null;
  try {
    await act(() => root.render(<Book />));
    await choose('선택');
    await choose('모두 선택');
    entries = entries.slice(1);
    await act(() => root.render(<Book />));
    await choose('지역 › 마을');
    expect(update).toHaveBeenCalledExactlyOnceWith('lore', '1', expect.any(Function));
    expect(entries[0]!.value.folder).toBe('town');
    expect(rows.get('지역')!.groupPick).toBeUndefined();
    expect(undoable).toHaveBeenCalledExactlyOnceWith("항목 1개를 '지역 › 마을' 폴더로 옮겼어요.", expect.any(Function));
    await undoable.mock.calls[0]![1]();
    expect(entries[0]!.value.folder).toBeNull();
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('leaves out of 폴더와 항목 삭제 an entry that a waiting edit moved to another folder', async () => {
  const root = probeRoot();
  batch.mockResolvedValue({ ok: false, error: 'bad-input' });
  try {
    await act(() => root.render(<Book />));
    saves.queue<Lore>('lore:0', async () => {
      entries[0]!.value.folder = 'hill';
      return { ok: true };
    }, () => {}).change({ folder: 'hill' });
    const menu = rows.get('지역')!.control as ReactElement<{ onRemoveAll: () => void }>;
    await act(() => menu.props.onRemoveAll());
    expect(batch.mock.calls[0]![0].map(({ id }: { id: string }) => id)).toEqual(entries.slice(1).map(({ id }) => id));
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
