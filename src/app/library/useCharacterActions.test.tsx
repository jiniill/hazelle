import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { blankCard } from '../../engine/import/card';
import { exportCharacter } from '../../runtime/export/card-file';
import { probeRoot } from '../ui/probe';
import { useCharacterActions, type CharacterActions } from './useCharacterActions';
import type { Editing } from './editing';

const toast = { show: vi.fn(), undoable: vi.fn() };
const update = vi.fn();
const output = { abort: vi.fn() };
vi.mock('../session', () => ({ useStore: () => ({ update }), useFiles: () => null }));
vi.mock('../toast', () => ({ useToast: () => toast }));
vi.mock('../common/download', () => ({ downloadOutput: async () => output, fileNamed: () => 'card.charx' }));
vi.mock('../../runtime/export/card-file', () => ({ exportCharacter: vi.fn(async () => ({ ok: true, data: { tools: 0 } })) }));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function probe(editing?: Editing) {
  let actions!: CharacterActions;
  function Probe() {
    actions = useCharacterActions(editing);
    return null;
  }
  const root = probeRoot();
  act(() => root.render(<Probe />));
  return { actions: () => actions, close: () => act(() => root.unmount()) };
}

it('deletes and restores the selected characters in their original folders in one undo', async () => {
  const rows = new Map([['a', { folder: null }], ['b', { folder: 'folder' }]]);
  update.mockImplementation(async (kind, id, change) => {
    rows.set(id, change(rows.get(id)));
    return { ok: true, data: { kind, id, value: rows.get(id) } };
  });
  const p = probe();
  await p.actions().removeMany(['a', 'b']);
  expect([...rows.values()]).toEqual([{ folder: null, deleted: expect.any(Number) }, { folder: 'folder', deleted: expect.any(Number) }]);
  expect(toast.undoable).toHaveBeenCalledOnce();
  await toast.undoable.mock.calls[0]![1]();
  expect([...rows.values()]).toEqual([{ folder: null }, { folder: 'folder' }]);
  p.close();
});

it('holds export and sharing until the card has saved, aborting both if it cannot save', async () => {
  const shelf = { id: 'a', character: { card: blankCard('루나'), folder: null, loreFolders: [] }, face: null, avatar: null, chats: [] };
  const flush = vi.fn(async () => false);
  const p = probe({ flush, remove: vi.fn() });
  await act(async () => {
    p.actions().exportFile(shelf);
    await p.actions().share(shelf);
  });
  expect(flush).toHaveBeenCalledTimes(2);
  expect(exportCharacter).not.toHaveBeenCalled();
  expect(output.abort).toHaveBeenCalledOnce();
  expect(p.actions().sharing).toBeNull();
  flush.mockResolvedValue(true);
  await act(async () => {
    p.actions().exportFile(shelf);
    await p.actions().share(shelf);
  });
  expect(exportCharacter).toHaveBeenCalledOnce();
  expect(p.actions().sharing).toBe(shelf);
  p.close();
});
