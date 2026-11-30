import { afterEach, expect, it, vi } from 'vitest';
import { croppedPicture } from './picture';

afterEach(() => vi.unstubAllGlobals());

it('cuts the part asked for out of a picture, in its pixels, and draws it again', async () => {
  const cuts: number[][] = [];
  const sizes: number[][] = [];
  vi.stubGlobal('createImageBitmap', async (_from: unknown, ...part: number[]) => {
    if (part.length) cuts.push(part);
    return { width: part[2] ?? 1440, height: part[3] ?? 900, close: () => {} };
  });
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(readonly width: number, readonly height: number) {
      sizes.push([width, height]);
    }
    getContext = () => ({ drawImage: () => {} });
    convertToBlob = async ({ type }: { type: string }) => new Blob([new Uint8Array([1, 2, 3])], { type });
  });
  const cut = await croppedPicture(new Blob([]), { x: 0.25, y: 0.5, w: 0.5, h: 0.25 });
  expect(cuts).toEqual([[360, 450, 720, 225]]);
  expect(sizes).toEqual([[720, 225]]);
  expect(cut).toEqual({ bytes: new Uint8Array([1, 2, 3]), type: 'image/webp' });
});

it('answers null for what is no picture', async () => {
  vi.stubGlobal('createImageBitmap', async () => {
    throw new Error('not a picture');
  });
  expect(await croppedPicture(new Blob([]), { x: 0, y: 0, w: 1, h: 1 })).toBeNull();
});
