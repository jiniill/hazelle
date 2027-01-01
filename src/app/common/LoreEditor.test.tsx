import { act, useImperativeHandle, useLayoutEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { Lore } from '../../model/library';
import type { Stored } from '../../model/kinds';
import { blankLore } from '../../runtime/library/lore';
import type { ListItem, NavBarProps, SearchField, TextField } from '../ui';
import { probeRoot } from '../ui/probe';
import { useLorePage } from './LoreEditor';
import { Saves } from './saveQueue';
import { SEARCH_FROM } from './search';

const folders = [{ id: 'town', name: '지역 › 마을' }];
const entries: Stored<'lore'>[] = Array.from({ length: SEARCH_FROM }, (_, i) => ({
  kind: 'lore', id: String(i), parent: 'owner', rev: 1,
  value: { ...blankLore({ children: () => [] }, 'owner'), folder: 'town', name: `인물${i}`, keys: [`인물${i}`, `별명${i}`] },
}));
const update = vi.fn(async (_: string, id: string, apply: (value: Lore) => Lore) => {
  const entry = entries.find((entry) => entry.id === id)!;
  entry.value = apply(entry.value);
  return { ok: true, data: entry };
});
const saves = new Saves({ addEventListener() {}, removeEventListener() {} }, () => 0);
vi.mock('../session', () => ({
  useStore: () => ({ update }),
  useSaves: () => saves,
  useChildren: () => entries,
  useStored: (_: string, id: string) => entries.find((entry) => entry.id === id) ?? null,
}));
vi.mock('../toast', () => ({ useToast: () => ({}) }));

const rows = new Map<string, ComponentProps<typeof ListItem>>();
const focus = vi.fn();
const scroll = vi.fn();
let search: ComponentProps<typeof SearchField>;
let content: ComponentProps<typeof TextField>;
function Column({ children }: { children: ReactNode }) { return children; }
vi.mock('../ui', async (original) => ({
  ...await original<typeof import('../ui')>(),
  Section: Column,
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
  const press = (name: string) => act(() => rows.get(name)!.onClick!());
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
