import { afterEach, expect, it, vi } from 'vitest';
import { groundOpacity, samplePicture } from './backdropContrast';

afterEach(() => vi.unstubAllGlobals());

const gray = (level: number) => [level, level, level];

it('adds only the paper needed after the veil, in both display modes', () => {
  const black = gray(0);
  const white = gray(255);
  const light = groundOpacity(black, 0, white, black);
  expect(light).toBeCloseTo(0.46);
  expect(groundOpacity(black, 0.35, white, black)).toBeCloseTo(0.17);
  expect(groundOpacity(black, 0.6, white, black)).toBe(0);
  expect(groundOpacity(white, 0, white, black)).toBe(0);
  expect(groundOpacity(white, 0, black, white)).toBeCloseTo(0.54);
  expect(groundOpacity(gray(118), 0, black, white)).toBe(0);
  expect(groundOpacity(gray(119), 0, black, white)).toBeGreaterThan(0);
});

it('samples once across veil changes and leaves an unreadable picture alone', () => {
  const drawImage = vi.fn();
  const ctx = {
    drawImage,
    fillStyle: '',
    fillRect() {},
    getImageData: (_x: number, _y: number, size: number) => ({ data: new Uint8ClampedArray(size * size * 4).fill(255).map((_, i) => i % 4 === 3 || ctx.fillStyle === 'white' ? 255 : 0) }),
  };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const sample = samplePicture({} as HTMLImageElement)!;
  const style = (veil: string) => ({ getPropertyValue: (name: string) => name === '--backdrop-veil' ? veil : name === '--color-bg' ? 'white' : 'black' }) as CSSStyleDeclaration;
  expect(sample(style('0%'))).toBeGreaterThan(0);
  expect(sample(style('80%'))).toBe(0);
  expect(drawImage).toHaveBeenCalledOnce();
  ctx.getImageData = () => { throw new Error('tainted'); };
  expect(samplePicture({} as HTMLImageElement)).toBeNull();
});
