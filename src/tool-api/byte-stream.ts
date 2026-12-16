// MessagePorts also work on browsers that cannot transfer a ReadableStream. One chunk per pull keeps
// outstanding data bounded across both hops (device worker → host → plugin).
class ReplyLimit extends TypeError {}

type Chunk = Uint8Array<ArrayBuffer> | 'end' | 'failed' | 'limit';
export function sendBytes(body: ReadableStream<Uint8Array>, signal?: AbortSignal, limit = Infinity) {
  const { port1: port, port2: transfer } = new MessageChannel();
  const reader = body.getReader();
  let remaining = limit;
  let reading = false;
  let closed = false;
  const done = new Promise<void>((resolve) => {
    const finish = (last: 'end' | 'failed' | 'limit') => {
      if (closed) return;
      closed = true;
      signal?.removeEventListener('abort', fail);
      if (last !== 'end') void reader.cancel().catch(() => {});
      port.postMessage(last);
      port.close();
      resolve();
    };
    const fail = (error?: unknown) => finish(error instanceof ReplyLimit ? 'limit' : 'failed');
    if (signal?.aborted) return fail();
    signal?.addEventListener('abort', fail, { once: true });
    port.onmessageerror = fail;
    void reader.closed.catch(fail);
    port.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (data !== 'pull' || reading || closed) return fail();
      reading = true;
      void reader.read().then((part) => {
        if (closed) return;
        if (part.done) return finish('end');
        const bytes = part.value;
        remaining -= bytes.byteLength;
        if (remaining < 0) return finish('limit');
        // A view may share its backing store with the next chunk or cover unrelated bytes.
        const chunk = new Uint8Array(bytes);
        port.postMessage(chunk, [chunk.buffer]);
        reading = false;
      }).catch(fail);
    };
  });
  return { transfer, done };
}

export function readBytes(port: MessagePort, signal?: AbortSignal, finished?: () => void) {
  let pending = false;
  let closed = false;
  let abort: () => void;
  const finish = (cancel: boolean) => {
    if (closed) return;
    closed = true;
    signal?.removeEventListener('abort', abort);
    if (cancel) port.postMessage('cancel');
    port.close();
    finished?.();
  };
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      abort = () => { controller.error(signal?.reason ?? new TypeError('Response stream failed')); finish(true); };
      if (signal?.aborted) return abort();
      signal?.addEventListener('abort', abort, { once: true });
      port.onmessageerror = abort;
      port.onmessage = ({ data }: MessageEvent<Chunk>) => {
        if (closed) return;
        pending = false;
        if (data instanceof Uint8Array) { controller.enqueue(data); return; }
        if (data === 'end') controller.close();
        else controller.error(data === 'limit' ? new ReplyLimit('Response exceeds the device service limit') : new TypeError('Response stream failed'));
        finish(false);
      };
    },
    pull() {
      if (closed || pending) return;
      pending = true;
      port.postMessage('pull');
    },
    cancel() { finish(true); },
  });
}
