import { act, createElement } from 'react';
import { expect, test } from 'vitest';
import { probeRoot } from '../ui/probe';
import { folds, nextFold, useComposerFold, type ComposerFold, type Fold, type FoldEvent } from './useComposerFold';

const after = (...events: FoldEvent[]) => events.reduce(nextFold, { wants: false, opened: false } satisfies Fold);

test('a composer being typed in folds when the story is scrolled away, and opens on a press or a key', () => {
  const typing = after('open');
  expect(folds(after('open', { wants: true }))).toBe(true);
  expect(folds(nextFold(typing, { wants: true }))).toBe(true);
  expect(folds(after({ wants: true }, 'open'))).toBe(false);
});

test('opened while away, it folds again only when the reader moves the story or the next fold begins', () => {
  const opened = after({ wants: true }, 'open');
  expect(folds(nextFold(opened, { wants: true }))).toBe(false);
  expect(folds(nextFold(opened, 'read'))).toBe(true);
  expect(folds(after({ wants: true }, 'open', { wants: false }, { wants: true }))).toBe(true);
});

test('typing in the open field skips the screen render until the reader folds it again', async () => {
  const root = probeRoot();
  const scroll = { current: new EventTarget() as HTMLElement };
  let field: ComposerFold;
  let renders = 0;
  function Screen() {
    renders++;
    field = useComposerFold(true, scroll);
    return null;
  }
  try {
    await act(() => root.render(createElement(Screen)));
    await act(() => field.open());
    expect(field!.folded).toBe(false);
    const opened = renders;
    await act(() => field.open());
    expect(renders).toBe(opened);
    await act(() => { scroll.current.dispatchEvent(new Event('touchmove')); });
    expect(field!.folded).toBe(true);
    await act(() => field.open());
    expect(field!.folded).toBe(false);
  } finally {
    await act(() => root.unmount());
  }
});
