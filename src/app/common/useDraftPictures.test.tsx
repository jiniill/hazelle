import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { probeRoot } from '../ui/probe';
import { isDraft, useDraftPictures } from './useDraftPictures';

vi.mock('../../runtime/files/picture', () => ({ postedPicture: async (file: File) => ({ bytes: new Uint8Array(await file.arrayBuffer()), type: file.type }) }));

it('keeps what it held in place among the new, and stands a picture cut again where the one it came from stood', async () => {
  const made: string[] = [];
  const gone: string[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => made[made.push(`blob:${made.length}`) - 1]!);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void gone.push(url));
  let pictures: ReturnType<typeof useDraftPictures<{ key: string; ref: string }>>;
  function Probe() {
    pictures = useDraftPictures(3, [{ key: 'kept', ref: 'file' }]);
    return null;
  }
  const root = probeRoot();
  try {
    await act(() => root.render(<Probe />));
    const file = (byte: number) => new File([new Uint8Array([byte])], 'shot.png', { type: 'image/png' });
    let added: { key: string }[] = [];
    await act(async () => void (added = await pictures!.add([file(1), file(2), file(3)])));
    expect(added).toHaveLength(2);
    expect(pictures!.items.map((item) => (isDraft(item) ? item.bytes[0] : item.ref))).toEqual(['file', 1, 2]);

    await act(() => pictures!.replace('kept', { bytes: new Uint8Array([9]), type: 'image/webp' }));
    await act(() => pictures!.replace(added[0]!.key, { bytes: new Uint8Array([8]), type: 'image/webp' }));
    expect(pictures!.items.map((item) => isDraft(item) && item.bytes[0])).toEqual([9, 8, 2]);
    expect(gone).toEqual(['blob:0']);

    await act(() => root.unmount());
    expect(gone.sort()).toEqual(['blob:0', 'blob:1', 'blob:2', 'blob:3']);
  } finally {
    vi.restoreAllMocks();
  }
});
