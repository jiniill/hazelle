import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { probeRoot } from '../ui/probe';
import { useComposerFocus } from './ChatComposer';

it('focuses on opening and deletion without scrolling, skipping touch, occupied chats and focus taken elsewhere', async () => {
  const root = probeRoot();
  const pointer = { matches: true };
  vi.stubGlobal('matchMedia', () => pointer);
  const focus = vi.fn();
  function Probe({ removals, occupied }: { removals: number; occupied: boolean }) {
    useComposerFocus(removals, occupied).current = { focus } as unknown as HTMLTextAreaElement;
    return null;
  }
  const draw = (removals: number, occupied = false) => act(() => root.render(<Probe removals={removals} occupied={occupied} />));
  try {
    Object.assign(document, { activeElement: { matches: () => true, closest: () => null } });
    await draw(0);
    Object.assign(document, { activeElement: null });
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    await draw(0);
    await draw(1);
    expect(focus).toHaveBeenCalledTimes(2);
    await draw(2, true);
    await draw(2);
    pointer.matches = false;
    await draw(3);
    pointer.matches = true;
    Object.assign(document, { activeElement: { matches: () => false } });
    await draw(4);
    expect(focus).toHaveBeenCalledTimes(2);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
