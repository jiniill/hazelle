import { describe, expect, it } from 'vitest';
import type { Stored } from './kinds';
import type { Lore } from './library';
import { branchIds, loreTree, whenOf, whenPatch } from './lore';

const entry = (id: string, folder: string | null, insertionOrder: number): Stored<'lore'> => ({ id, kind: 'lore', parent: 'owner', rev: 1, value: { name: id, folder, insertionOrder } as Lore });

describe('loreTree', () => {
  it('keeps first appearance order, fills missing parents and counts sorted entries under each level', () => {
    const tree = loreTree([entry('b', 'sea', 2), entry('a', 'sea', 1), entry('c', null, 5), entry('d', 'gone', 1), entry('e', 'town', 3)], [
      { id: 'sea', name: '지역 › 마을 › 바다' },
      { id: 'other', name: '기타' },
      { id: 'town', name: '지역 › 마을' },
      { id: 'hill', name: '지역 › 산' },
    ]);
    expect(tree.loose.map(({ id }) => id)).toEqual(['d', 'c']);
    expect(tree.folders).toMatchObject([
      { key: '지역', name: '지역', folder: null, count: 3, inside: [
        { key: 'town', name: '마을', folder: { name: '지역 › 마을' }, count: 3, entries: [{ id: 'e' }], inside: [
          { key: 'sea', name: '바다', count: 2, entries: [{ id: 'a' }, { id: 'b' }] },
        ] },
        { key: 'hill', count: 0 },
      ] },
      { key: 'other', count: 0 },
    ]);
  });

  it('collects stored folders and entries below both a path level and a stored parent', () => {
    const tree = loreTree([entry('a', 'sea', 1), entry('b', 'town', 2), entry('c', null, 3)], [
      { id: 'sea', name: '지역 › 마을 › 바다' }, { id: 'town', name: '지역 › 마을' }, { id: 'hill', name: '지역 › 산' }, { id: 'other', name: '기타' },
    ]);
    const region = tree.folders[0]!;
    expect(branchIds(region)).toEqual({ folders: ['town', 'sea', 'hill'], entries: ['b', 'a'] });
    expect(branchIds(region.inside[0]!)).toEqual({ folders: ['town', 'sea'], entries: ['b', 'a'] });
  });

  it('keeps duplicate paths separate and gives children to the first', () => {
    const tree = loreTree([entry('a', 'second', 1), entry('b', 'child', 1)], [
      { id: 'first', name: '마을' }, { id: 'second', name: '마을' }, { id: 'child', name: '마을 › 바다' },
    ]);
    expect(tree.folders).toMatchObject([
      { key: 'first', entries: [], count: 1, inside: [{ key: 'child' }] },
      { key: 'second', entries: [{ id: 'a' }], count: 1, inside: [] },
    ]);
  });

  it.each([' › 바다', '마을 › ', '마을 ›   › 바다', '마을›바다', '마을 / 바다'])('leaves %s whole', (name) => {
    expect(loreTree([], [{ id: 'a', name }]).folders).toMatchObject([{ key: 'a', name, inside: [] }]);
  });
});

it('turns off without changing constant and explicitly sets both fields when enabling', () => {
  expect(whenPatch('off')).toEqual({ enabled: false });
  for (const constant of [true, false]) {
    for (const when of ['keys', 'always', 'off'] as const) {
      const changed = { constant, ...whenPatch(when) };
      expect(whenOf(changed)).toBe(when);
    }
  }
});
