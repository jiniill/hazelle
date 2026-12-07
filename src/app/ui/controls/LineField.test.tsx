import { act, type ReactElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { probeRoot } from '../probe';
import { LineField } from './LineField';

type Key = { key: string; nativeEvent: { isComposing: boolean; keyCode: number }; preventDefault: () => void; currentTarget: { blur: () => void } };
type Area = { readOnly: boolean; onChange: (event: { target: { value: string } }) => void; onKeyDown: (event: Key) => void };

function areaIn(node: ReactNode): Area | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) return node.map(areaIn).find(Boolean) ?? null;
  const { type, props } = node as ReactElement<{ children?: ReactNode } & Area>;
  return type === 'textarea' ? props : areaIn(props.children);
}

it('keeps its value to one line and leaves on Enter, unless it is a passage, and is only read without a way to change it', () => {
  const root = probeRoot();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const onChange = vi.fn();
  const shown: Record<string, Area | null> = {};
  function Probe() {
    shown.written = areaIn(LineField({ label: '위치', value: '야영지', onChange }));
    shown.passage = areaIn(LineField({ label: '기록', showLabel: false, breaks: true, value: '', onChange }));
    shown.read = areaIn(LineField({ label: '위치', value: '야영지' }));
    return null;
  }
  act(() => root.render(<Probe />));
  shown.written!.onChange({ target: { value: '강가\n나루터' } });
  expect(onChange).toHaveBeenCalledWith('강가 나루터');
  const press = (composing: boolean) => {
    const event = { key: 'Enter', nativeEvent: { isComposing: composing, keyCode: 13 }, preventDefault: vi.fn(), currentTarget: { blur: vi.fn() } };
    shown.written!.onKeyDown(event);
    return event.currentTarget.blur.mock.calls.length;
  };
  expect([press(true), press(false), shown.written!.readOnly, shown.read!.readOnly]).toEqual([0, 1, false, true]);
  shown.passage!.onChange({ target: { value: '강가\n나루터' } });
  expect(onChange).toHaveBeenLastCalledWith('강가\n나루터');
  const kept = { key: 'Enter', nativeEvent: { isComposing: false, keyCode: 13 }, preventDefault: vi.fn(), currentTarget: { blur: vi.fn() } };
  shown.passage!.onKeyDown(kept);
  expect(kept.preventDefault).not.toHaveBeenCalled();
  act(() => root.unmount());
  vi.unstubAllGlobals();
});
