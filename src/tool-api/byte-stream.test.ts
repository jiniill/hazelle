import { expect, it, vi } from 'vitest';
import { readBytes, sendBytes } from './byte-stream';

it('delivers each bounded slice as it arrives, with consumer demand and without detaching shared buffers', async () => {
  const bytes = new Uint8Array([0, 1, 2, 3]);
  const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
    const i = pull.mock.calls.length;
    controller.enqueue(bytes.subarray(i, i + 1));
    if (i === 2) controller.close();
  });
  const { transfer, done } = sendBytes(new ReadableStream({ pull }, { highWaterMark: 0 }), undefined, 2);
  expect(pull).not.toHaveBeenCalled();
  const reader = readBytes(transfer).getReader();
  const results = await Promise.all([reader.read(), reader.read(), reader.read()]);
  expect(results.map(({ value }) => value && [...value])).toEqual([[1], [2], undefined]);
  expect(results[0]?.value?.buffer.byteLength).toBe(1);
  expect([...bytes]).toEqual([0, 1, 2, 3]);
  await done;
});

it.each(['caller', 'revoked', 'reader', 'limit', 'error'])('closes both ends on %s while a read is waiting', async (why) => {
  const cancelled = vi.fn();
  const ended = vi.fn();
  const caller = new AbortController();
  const host = new AbortController();
  let source!: ReadableStreamDefaultController<Uint8Array>;
  const { transfer, done } = sendBytes(new ReadableStream({ start(controller) { source = controller; }, cancel: cancelled }), host.signal, 1);
  const reader = readBytes(transfer, caller.signal, ended).getReader();
  source.enqueue(Uint8Array.of(7));
  expect((await reader.read()).value).toEqual(Uint8Array.of(7));
  const next = reader.read();
  if (why === 'caller') caller.abort();
  if (why === 'revoked') host.abort();
  if (why === 'reader') await reader.cancel();
  if (why === 'limit') source.enqueue(Uint8Array.of(8));
  if (why === 'error') source.error(new Error('upstream'));
  if (why === 'reader') expect((await next).done).toBe(true);
  else await expect(next).rejects.toThrow(why === 'limit' ? /limit/ : /abort|failed/i);
  await done;
  expect(ended).toHaveBeenCalledOnce();
  expect(cancelled).toHaveBeenCalledTimes(why === 'error' ? 0 : 1);
});

it('keeps the cumulative limit error across both the device worker and frame ports', async () => {
  const device = sendBytes(new ReadableStream({ start(controller) { controller.enqueue(Uint8Array.of(1, 2)); } }), undefined, 1);
  const host = sendBytes(readBytes(device.transfer));
  await expect(readBytes(host.transfer).getReader().read()).rejects.toThrow(/limit/);
  await Promise.all([device.done, host.done]);
});
