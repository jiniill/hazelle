import { afterEach, expect, it, vi } from 'vitest';
import { groundOpacity, samplePicture } from './backdropContrast';

afterEach(() => vi.unstubAllGlobals());

const gray = (level: number) => [level, level, level];

const words = (level: number) => [{ rgb: gray(level), least: 4.5 }];

const plain = (rgb: number[]) => new Uint8ClampedArray([...rgb, 255]);

it('uses the least ground for nine tenths of the sample, including transparent cells on the page', () => {
  const pixels = new Uint8ClampedArray(16 * 16 * 4);
  const opacity = () => groundOpacity(pixels, 0, gray(0), words(255));
  pixels.fill(255, 0, 25 * 4);
  expect(opacity()).toBe(0);
  expect(groundOpacity(pixels, 0, gray(255), words(0))).toBe(0);
  pixels.fill(255, 0, 26 * 4);
  expect(opacity()).toBe(0.54);
  for (let i = 0; i < 256; i++) pixels.set([...gray(i % 16 < 8 ? 0 : 255), 255], i * 4);
  expect(opacity()).toBe(0.54);
  expect(groundOpacity(pixels, 0, gray(255), words(0))).toBe(0.46);
});

it('adds only the paper needed after the veil, in both display modes', () => {
  const black = gray(0);
  const white = gray(255);
  const light = groundOpacity(plain(black), 0, white, words(0));
  expect(light).toBeCloseTo(0.46);
  expect(groundOpacity(plain(black), 0.35, white, words(0))).toBeCloseTo(0.17);
  expect(groundOpacity(plain(black), 0.6, white, words(0))).toBe(0);
  expect(groundOpacity(plain(white), 0, white, words(0))).toBe(0);
  expect(groundOpacity(plain(white), 0, black, words(255))).toBeCloseTo(0.54);
  expect(groundOpacity(plain(gray(118)), 0, black, words(255))).toBe(0);
  expect(groundOpacity(plain(gray(119)), 0, black, words(255))).toBeGreaterThan(0);
});

it('is as strong as the word that needs it most, a quiet one needing less contrast than the story', () => {
  const quiet = { rgb: gray(150), least: 3 };
  const alone = groundOpacity(plain(gray(255)), 0, gray(0), [quiet]);
  expect(alone).toBeGreaterThan(groundOpacity(plain(gray(255)), 0, gray(0), words(255)));
  expect(groundOpacity(plain(gray(255)), 0, gray(0), [...words(255), quiet])).toBe(alone);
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
