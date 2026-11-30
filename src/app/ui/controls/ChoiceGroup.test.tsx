import type { ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import { ChoiceSet } from './ChoiceGroup';

type Part = 'a' | 'b' | 'c';
type Pressed = ReactElement<{ 'aria-pressed': boolean; onClick: () => void }>;

const OPTIONS = (['a', 'b', 'c'] as const).map((value) => ({ value, label: value }));
const set = (value: Part[], onChange: (value: Part[]) => void) => (ChoiceSet({ label: '읽을 부분', options: OPTIONS, value, onChange }).props as { children: Pressed[] }).children;

it("turns one of several on or off, in the options' order, and keeps the last one picked", () => {
  const picked = vi.fn();
  const [a, b, c] = set(['c', 'a'], picked);
  expect([a, b, c].map((each) => each!.props['aria-pressed'])).toEqual([true, false, true]);
  b!.props.onClick();
  expect(picked).toHaveBeenLastCalledWith(['a', 'b', 'c']);
  a!.props.onClick();
  expect(picked).toHaveBeenLastCalledWith(['c']);
  picked.mockClear();
  set(['c'], picked)[2]!.props.onClick();
  expect(picked).not.toHaveBeenCalled();
});
