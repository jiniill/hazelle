import { expect, it, vi } from 'vitest';
import { sweepChecks } from './check-sweep';

// As much of a document as a sweep reads: its listeners, called here as the browser would, and boxes that tick on a click.
function page() {
  const heard = new Map<string, (event: object) => void>();
  const cleared = vi.fn();
  const root = { addEventListener: (type: string, listener: (event: object) => void) => { heard.set(type, listener); }, removeEventListener: (type: string) => { heard.delete(type); }, getSelection: () => ({ removeAllRanges: cleared }) };
  sweepChecks(root as unknown as Document);
  const box = (checked: boolean, is = true) => {
    const made = { checked, indeterminate: false, clicks: 0, matches: () => is, closest: () => null, click: () => { made.checked = !made.checked; made.indeterminate = false; made.clicks++; } };
    return made;
  };
  const tell = (type: string, target: object, more: object = {}) => heard.get(type)?.({ target, pointerType: 'mouse', button: 0, buttons: 1, ...more });
  return { heard, cleared, box, tell };
}

it('sets every checkbox a held mouse is drawn over as the press sets the first, and takes the click that ends the press', async () => {
  const { heard, cleared, box, tell } = page();
  const [first, second, third, fourth] = [box(false), box(false), box(true), box(false)];
  tell('pointerdown', first);
  tell('pointerover', first);
  expect(first.checked).toBe(false);
  tell('pointerover', second);
  // The second box follows a turn after the first, so that a list drawn from one state hears them one at a time.
  expect([first.checked, second.checked]).toEqual([true, false]);
  await Promise.resolve();
  expect(second.checked).toBe(true);
  expect(cleared).toHaveBeenCalledOnce();
  tell('pointerover', third);
  tell('pointerover', second);
  tell('pointerover', fourth);
  expect([first, second, third, fourth].map(({ checked, clicks }) => [checked, clicks])).toEqual([[true, 1], [true, 1], [true, 0], [true, 1]]);
  const selecting = { preventDefault: vi.fn() };
  heard.get('selectstart')!(selecting);
  expect(selecting.preventDefault).toHaveBeenCalled();
  tell('pointerup', first);
  const click = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
  heard.get('click')!(click);
  expect(click.preventDefault).toHaveBeenCalled();
  expect(click.stopPropagation).toHaveBeenCalled();
  await new Promise((done) => setTimeout(done));
  expect(heard.has('click')).toBe(false);
});

it('leaves a plain click, a finger, a switch and a mouse no longer held alone, and reads a label as its box', async () => {
  const { heard, box, tell } = page();
  const [first, second, toggle] = [box(false), box(false), box(false, false)];
  tell('pointerdown', first);
  tell('pointerup', first);
  expect(heard.has('click')).toBe(false);
  tell('pointerover', second);
  tell('pointerdown', first, { pointerType: 'touch' });
  tell('pointerover', second);
  tell('pointerdown', first);
  tell('pointerover', toggle);
  tell('pointerover', second, { buttons: 0 });
  await Promise.resolve();
  expect([first.clicks, second.clicks, toggle.clicks]).toEqual([0, 0, 0]);
  const label = { closest: () => ({ control: second }) };
  tell('pointerdown', first);
  tell('pointerover', label);
  await Promise.resolve();
  expect([first.checked, second.checked]).toEqual([true, true]);
});

it('clears a mixed box with the others, and ticks it with the others', async () => {
  for (const ticked of [true, false]) {
    const { box, tell } = page();
    const [first, mixed] = [box(ticked), Object.assign(box(false), { indeterminate: true })];
    tell('pointerdown', first);
    tell('pointerover', mixed);
    await new Promise((done) => setTimeout(done));
    expect([first.checked, mixed.checked, mixed.indeterminate]).toEqual([!ticked, !ticked, false]);
  }
});
