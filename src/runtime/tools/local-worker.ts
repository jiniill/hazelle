import { fromBase64 } from '../../base64';
import { sendBytes } from '../../tool-api/byte-stream';
import { LIMITS } from '../../tool-api/limits';
import { deviceMethod } from '../../tool-api/protocol';
import { serviceOf, type LocalReply, type LocalRequest } from './local-request';

// One worker per request. The host owns its lifetime until the body ends, including after the headers arrive.
async function send({ service, request, test }: LocalRequest): Promise<LocalReply | null> {
  const url = new URL(request.url);
  if (!service || serviceOf(url) !== service || request.publicOnly || request.proxy) return null;
  if (request.method !== 'GET' && request.method !== 'POST' && !deviceMethod(request.method)) return null;
  const response = await fetch(url, {
    method: request.method, headers: request.headers, body: request.binary && request.body !== null ? fromBase64(request.body) : request.body,
    credentials: 'omit', mode: 'cors', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
  });
  const body = !test && response.body ? sendBytes(response.body, undefined, LIMITS.localReplyBytes.value).transfer : null;
  return { status: response.status, headers: test ? [] : [...response.headers], body };
}

self.onmessage = ({ data }: MessageEvent<LocalRequest>) => {
  void send(data).then((reply) => self.postMessage(reply, { transfer: reply?.body ? [reply.body] : [] }), () => self.postMessage(null));
};
