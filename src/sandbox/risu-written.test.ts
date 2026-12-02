import { expect, it, vi } from 'vitest';
import { asWritten, keep, keptOf } from './risu-written';

it('reads an item as the object written while Hazelle holds what the writing made, and field by field as Hazelle holds it after', () => {
  const written = { id: 'x', key: 'a,b', content: 'long', mode: 'folder' };
  const kept = keep(written, 'content');
  expect(kept).toEqual({ id: 'x', key: 'a,b', content: '', mode: 'folder' });
  const made = () => ({ key: 'a, b', content: '', mode: 'normal', disabled: false });
  expect(JSON.stringify(asWritten(kept, { key: 'a, b', content: 'long', mode: 'normal', disabled: false }, made))).toBe(JSON.stringify(written));
  expect(asWritten(kept, { key: 'c', content: 'long', mode: 'normal', disabled: true }, made)).toEqual({ id: 'x', key: 'c', content: 'long', mode: 'folder', disabled: true });
  expect(asWritten(undefined, { key: 'c', content: '', mode: 'normal', disabled: false }, made)).toEqual({ key: 'c', content: '', mode: 'normal', disabled: false });
});

it('answers what to store only once a writing changed, whatever an item is named', () => {
  const store = vi.fn<(kept: unknown) => void>();
  const kept = keptOf(undefined);
  kept.save(store);
  expect(store).not.toHaveBeenCalled();
  kept.lore.set('__proto__', { id: 'x' });
  kept.save(store);
  expect(keptOf(store.mock.calls[0]![0] as never).lore.get('__proto__')).toEqual({ id: 'x' });
});
