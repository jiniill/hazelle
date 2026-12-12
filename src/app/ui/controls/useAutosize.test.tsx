import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { probeRoot } from '../probe';
import { useAutosize } from './useAutosize';

it('keeps the natural height while the text fits, and still measures wrapping and shrinking', async () => {
  const root = probeRoot();
  const style = { lineHeight: '20px', borderTopWidth: '0px', borderBottomWidth: '0px' };
  vi.stubGlobal('getComputedStyle', () => style);
  const setProperty = vi.fn();
  const field = { scrollHeight: 40, clientHeight: 40, style: { height: '', setProperty } };
  const area = { current: field as unknown as HTMLTextAreaElement };
  function Probe({ value }: { value: string }) {
    useAutosize(area, value);
    return null;
  }
  const draw = (value: string) => act(() => root.render(<Probe value={value} />));
  try {
    await draw('한');
    await draw('한 줄');
    expect(setProperty).toHaveBeenCalledTimes(1);
    field.scrollHeight = 60;
    await draw('한\n두\n세');
    expect(setProperty).toHaveBeenLastCalledWith('--autosize', '60px');
    field.scrollHeight = 40;
    await draw('');
    expect(setProperty).toHaveBeenLastCalledWith('--autosize', '40px');
    style.lineHeight = '24px';
    field.clientHeight = field.scrollHeight = 48;
    await draw('다시');
    expect(setProperty).toHaveBeenLastCalledWith('--autosize', '48px');
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('measures a new element put in the area\'s place, its text unchanged', async () => {
  const root = probeRoot();
  vi.stubGlobal('getComputedStyle', () => ({ borderTopWidth: '1px', borderBottomWidth: '1px' }));
  const element = (scrollHeight: number) => {
    const set = new Map<string, string>();
    return { scrollHeight, set, style: { height: '', setProperty: (name: string, value: string) => void set.set(name, value) } };
  };
  const [first, second] = [element(40), element(80)];
  const area = { current: first as unknown as HTMLTextAreaElement };
  function Probe({ mounted }: { mounted: string }) {
    useAutosize(area, '같은 글', mounted);
    return null;
  }
  try {
    await act(async () => root.render(<Probe mounted="box" />));
    expect(first.set.get('--autosize')).toBe('42px');
    area.current = second as unknown as HTMLTextAreaElement;
    await act(async () => root.render(<Probe mounted="bar" />));
    expect(second.set.get('--autosize')).toBe('82px');
    await act(async () => root.unmount());
  } finally {
    vi.unstubAllGlobals();
  }
});
