import { expect, it } from 'vitest';
import { between } from './place';

it("cuts a room to the story's view, and leaves none of one wholly outside it", () => {
  expect(between([0, 50, 100, 300], 100, 200)).toEqual([0, 100, 100, 200]);
  expect(between([0, 120, 100, 160], 100, 200)).toEqual([0, 120, 100, 160]);
  expect(between([0, 200, 100, 300], 100, 200)).toBeNull();
});
