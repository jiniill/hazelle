import type { ToolRequest } from '../../engine/script-api';
import { destination, loopback, portOf } from '../../contracts/target';

export type LocalRequest = { service: string; request: ToolRequest; test: boolean };
export type LocalReply = { status: number; headers: [string, string][]; body: MessagePort | null };

// Keep the port visible even for the scheme's default. A grant always names one exact loopback service, never
// the app itself, its alias on another loopback spelling, a subdomain, a URL with credentials or a redirect.
export function serviceOf(url: URL): string | null {
  if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return null;
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port === '0') return null;
  if (typeof location !== 'undefined') {
    const page = new URL(location.href);
    if (page.origin === url.origin || (loopback(page.hostname) && portOf(page) === portOf(url))) return null;
  }
  return `${url.protocol}//${destination(url)}`;
}

export function serviceAddress(text: string): string | null {
  if (!/^https?:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d{0,4}\/?$/i.test(text) || !URL.canParse(text)) return null;
  return serviceOf(new URL(text));
}
