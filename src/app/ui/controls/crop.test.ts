import { expect, it } from 'vitest';
import { pulled, shaped, WHOLE, type Crop } from './crop';

const near = (crop: Crop) => Object.fromEntries(Object.entries(crop).map(([side, value]) => [side, Math.round(value * 1000) / 1000]));
const MIDDLE = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };

it('carries the frame whole and stops it at the picture\'s edges', () => {
  expect(near(pulled(MIDDLE, { h: 0, v: 0 }, 0.1, -0.1, null, 0.05))).toEqual({ x: 0.35, y: 0.15, w: 0.5, h: 0.5 });
  expect(near(pulled(MIDDLE, { h: 0, v: 0 }, 2, -2, null, 0.05))).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 });
});

it('moves only the sides a grip holds, never past the picture or the side across', () => {
  expect(near(pulled(MIDDLE, { h: -1, v: 0 }, -0.1, 0.3, null, 0.05))).toEqual({ x: 0.15, y: 0.25, w: 0.6, h: 0.5 });
  expect(near(pulled(MIDDLE, { h: 1, v: 1 }, 2, -2, null, 0.05))).toEqual({ x: 0.25, y: 0.25, w: 0.75, h: 0.05 });
});

it('keeps a shape while a corner is pulled, the corner across staying', () => {
  expect(near(pulled(MIDDLE, { h: 1, v: 1 }, 0.2, 0, 2, 0.05))).toEqual({ x: 0.25, y: 0.25, w: 0.7, h: 0.35 });
  expect(near(pulled(MIDDLE, { h: -1, v: -1 }, 0, 0.2, 1, 0.05))).toEqual({ x: 0.45, y: 0.45, w: 0.3, h: 0.3 });
  expect(near(pulled(MIDDLE, { h: 1, v: 1 }, 2, 0, 1, 0.05))).toEqual({ x: 0.25, y: 0.25, w: 0.75, h: 0.75 });
  expect(near(pulled(MIDDLE, { h: 1, v: 1 }, -2, 0, 2, 0.05))).toEqual({ x: 0.25, y: 0.25, w: 0.1, h: 0.05 });
});

it('fits the largest frame of a shape inside the one it had', () => {
  expect(near(shaped(WHOLE, 0.5))).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
  expect(near(shaped(MIDDLE, 2))).toEqual({ x: 0.25, y: 0.375, w: 0.5, h: 0.25 });
});
