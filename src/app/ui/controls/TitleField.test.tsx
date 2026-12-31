import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { probeRoot } from '../probe';
import { TitleField } from './TitleField';

it('marks the new name ahead of a window search and selects it on focus', () => {
  const root = probeRoot();
  const select = vi.fn();
  function Probe({ focus }: { focus: boolean }) {
    const { props } = TitleField({ focus, label: '모듈 이름', value: '새 모듈', placeholder: '', onChange: vi.fn() });
    const { autoFocus, 'data-autofocus': marked, onFocus } = props;
    expect(autoFocus).toBe(focus);
    expect(Boolean(marked)).toBe(focus);
    handle = onFocus;
    return null;
  }
  let handle!: (event: { currentTarget: { select: () => void } }) => void;
  try {
    for (const focus of [true, false]) {
      act(() => root.render(<Probe key={String(focus)} focus={focus} />));
      act(() => handle({ currentTarget: { select } }));
    }
    expect(select).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
