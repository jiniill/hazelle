import { fromBase64 } from '../../base64';
import { LIMITS } from '../../tool-api/limits';
import { serviceOf, type LocalReply, type LocalRequest } from './local-request';

// Dedicated to a single request. The host terminates this worker on cancellation, revocation or session close.
async function send({ service, request, test }: LocalRequest): Promise<LocalReply | null> {
  const url = new URL(request.url);
  if (!service || serviceOf(url) !== service || request.publicOnly || request.proxy || !['GET', 'POST'].includes(request.method)) return null;
  const response = await fetch(url, {
    method: request.method, headers: request.headers, body: request.binary && request.body !== null ? fromBase64(request.body) : request.body,
    credentials: 'omit', mode: 'cors', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
  });
  const status = response.status;
  if (test || !response.body) return { status, headers: test ? [] : [...response.headers], body: null };
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > LIMITS.localReplyBytes.value) return null;
    parts.push(part.value);
  }
  return { status, headers: [...response.headers], body: await new Blob(parts).arrayBuffer() };
}

self.onmessage = ({ data }: MessageEvent<LocalRequest>) => {
  void send(data).then((reply) => self.postMessage(reply, { transfer: reply?.body ? [reply.body] : [] }), () => self.postMessage(null));
};
