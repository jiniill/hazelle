import { describe, expect, it, vi } from 'vitest';
import { painterOn, parseFade, parseGradients } from './paint';
import { walkVisible } from './paintedScene';

it('skips the forest behind the room and restores it at the current position as the room fades', () => {
  const forest = { layer: { walk: vi.fn((share: number) => ({ x: share * 100 })) }, walked: {} };
  const room = { layer: { walk: (share: number) => ({ covers: share === 0.5 }) }, walked: {} };
  const grain = { layer: {}, walked: {} };
  const layers = [forest, room, grain];
  const phone = { w: 390, h: 844 };
  expect(walkVisible(layers, 0.5, phone)).toBe(1);
  expect(forest.layer.walk).not.toHaveBeenCalled();
  expect(walkVisible(layers, 0.6, phone)).toBe(0);
  expect(forest.walked).toEqual({ x: 60 });
});

it('releases replaced textures and ignores late decodes after a second rotation or leaving the page', async () => {
  const createTexture = vi.fn(() => ({}));
  const deleteTexture = vi.fn();
  const gl = new Proxy({ createTexture, deleteTexture }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
  const canvas = { getContext: () => gl } as unknown as HTMLCanvasElement;
  const uploaded = vi.fn();
  const painter = painterOn(canvas, uploaded)!;
  const pending: (() => void)[] = [];
  const picture = { currentSrc: 'tall', complete: true, naturalWidth: 900, decode: () => new Promise<void>((ready) => pending.push(ready)) };
  const image = picture as unknown as HTMLImageElement;
  painter.pictureOf(image);
  painter.pictureOf(image);
  expect(pending).toHaveLength(1);
  picture.currentSrc = 'wide';
  painter.discardReplaced();
  painter.pictureOf(image);
  pending[1]!();
  await Promise.resolve();
  const wide = painter.pictureOf(image)!.texture;
  picture.currentSrc = 'tall';
  painter.discardReplaced();
  expect(deleteTexture).toHaveBeenCalledExactlyOnceWith(wide);
  painter.pictureOf(image);
  pending[0]!();
  pending[2]!();
  await Promise.resolve();
  const tall = painter.pictureOf(image)!.texture;
  painter.pictureOf({ ...picture, currentSrc: 'other' } as unknown as HTMLImageElement);
  painter.close();
  pending[3]!();
  await Promise.resolve();
  expect(createTexture).toHaveBeenCalledTimes(2);
  expect(uploaded).toHaveBeenCalledTimes(2);
  expect(deleteTexture.mock.calls).toEqual([[wide], [tall]]);
});

describe('parseGradients', () => {
  it('reads a token as written and as a browser computes it, bottom layer first', () => {
    const [shadow, light] = parseGradients('radial-gradient(50% 56% at 52% 60%, rgba(255, 180, 96, 0.24), rgba(255, 180, 96, 0.06) 62%, rgba(0, 0, 0, 0)), radial-gradient(closest-side, #06071ea6 40%, transparent)');
    expect(light).toMatchObject({ cx: 0.52, cy: 0.6, rx: 0.5, ry: 0.56 });
    expect(light!.stops.map((stop) => stop.at)).toEqual([0, 0.62, 1]);
    expect(light!.stops[0]!.color[3]).toBeCloseTo(0.24);
    expect(shadow).toMatchObject({ cx: 0.5, cy: 0.5, rx: 0.5, ry: 0.5 });
    expect(shadow!.stops.map((stop) => stop.at)).toEqual([0.4, 1]);
    expect(shadow!.stops[0]!.color[0]).toBeCloseTo((6 / 255) * (0xa6 / 255));
    expect(parseGradients('radial-gradient(closest-side at center bottom, #fff, transparent)')[0]).toMatchObject({ cx: 0.5, cy: 1 });
  });
});

describe('parseFade', () => {
  it('reads where a foot mask starts and ends', () => {
    expect(parseFade('linear-gradient(rgb(0, 0, 0) 96%, rgba(0, 0, 0, 0))')).toEqual({ from: 0.96, to: 1 });
    expect(parseFade('none')).toBeNull();
  });
});
