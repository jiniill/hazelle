import { expect, it, vi } from 'vitest';
import { LIMITS } from '../tool-api/limits';
import type { Down, Up } from '../tool-api/protocol';
import { connectApi } from './api';
import { regionOf } from './layer';

class FakePort {
  onmessage: ((event: MessageEvent) => void) | null = null;
  readonly sent: Up[] = [];
  postMessage(message: Up) { this.sent.push(structuredClone(message)); }
  start() {}
  close() {}
  receive(message: Down) { this.onmessage?.(new MessageEvent('message', { data: message })); }
}
const manifest = { api: 1 as const, name: 'test', author: 'jin', displayName: 'Test', version: '1', description: '', uses: [], page: null, menu: [], settings: [] };
const boxes = (count: number) => Array.from({ length: count }, (_, at): Hazelle.LayerBox => [at * 20, 0, at * 20 + 10, 10]);

it('hands a plugin every limit by name, and throws for a frame layer past its boxes rather than lose it', async () => {
  const port = new FakePort();
  let api: Hazelle.Api | undefined;
  connectApi(port, (_code, given) => { api = given; });
  port.receive({ kind: 'load', api: 1, role: 'frame', code: '', manifest, settings: {}, chat: null, theme: 'dark' });
  await vi.waitFor(() => expect(api).toBeDefined());
  expect(api!.limits).toEqual(Object.fromEntries(Object.entries(LIMITS).map(([name, { value }]) => [name, value])));
  expect(Object.isFrozen(api!.limits)).toBe(true);
  const layered = () => port.sent.filter((message) => message.kind === 'call' && message.method === 'frame.layer');
  api!.frame!.layer(boxes(LIMITS.layerBoxes.value), []);
  expect(layered()).toHaveLength(1);
  expect(() => api!.frame!.layer([], boxes(LIMITS.layerBoxes.value + 1))).toThrow(String(LIMITS.layerBoxes.value));
  expect(() => api!.frame!.layer([[0, 0, Number.NaN, 1]], [])).toThrow();
  expect(layered()).toHaveLength(1);
});

it('joins a Risu layer’s boxes past what a layer takes, the closest first, and drops none', () => {
  const found = boxes(LIMITS.layerBoxes.value + 36);
  found.push([10_000, 0, 10_010, 10]);
  const { takes, shows } = regionOf(found, found.map(([left, top, right, bottom]) => [left, top + 100, right, bottom + 100]));
  for (const fitted of [takes, shows]) expect(fitted.length).toBeLessThanOrEqual(LIMITS.layerBoxes.value);
  for (const box of found) expect(takes.some((taken) => taken[0] <= box[0] && taken[1] <= box[1] && taken[2] >= box[2] && taken[3] >= box[3])).toBe(true);
  expect(takes).toContainEqual([10_000, 0, 10_010, 10]);
  expect(shows.reduce((sum, [left, , right]) => sum + right - left, 0)).toBeLessThan(found.length * 20);
});
