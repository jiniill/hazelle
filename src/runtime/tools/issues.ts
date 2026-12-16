import { loopback } from '../../contracts/target';
import type { ToolIssue, ToolRequest } from '../../engine/script-api';

const resources = new Map<string, ToolIssue['resource']>([
  ['script-src', 'script'], ['script-src-elem', 'script'], ['script-src-attr', 'script'],
  ['img-src', 'image'], ['font-src', 'font'], ['style-src', 'style'], ['style-src-elem', 'style'],
  ['media-src', 'media'], ['connect-src', 'connection'], ['frame-src', 'frame'], ['worker-src', 'worker'],
]);

// Treat even a violation report as untrusted. Only known decisions and a parsed host reach the journal.
export function blockedResource(directive: string, origin: string, network: 'undeclared' | 'network' | 'reload' | 'unsupported'): ToolIssue | null {
  const resource = resources.get(directive);
  if (!resource) return null;
  if (origin === 'inline' && resource === 'script') return { resource, host: '', reason: 'inline' };
  const url = URL.canParse(origin) ? new URL(origin) : null;
  if (origin && (!url || url.origin !== origin || !['https:', 'http:', 'ws:', 'wss:'].includes(url.protocol))) return null;
  const host = url?.hostname ?? '';
  if (url && ['image', 'style', 'font', 'media'].includes(resource)) {
    return { resource, host, reason: url.protocol === 'https:' ? network : 'https' };
  }
  return { resource, host, reason: 'unsupported' };
}

export function requestIssue(url: URL, { reason, code }: Extract<Hazelle.FetchAnswer, { ok: false }>, method: ToolRequest['method']): ToolIssue | null {
  if (reason === 'stopped' || reason === 'flood') return null;
  const host = loopback(url.hostname) ? url.host : url.hostname;
  const issue = (why: ToolIssue['reason']): ToolIssue => ({ resource: 'request', host, method, reason: why });
  if (reason === 'not-declared') return issue('undeclared');
  if (reason === 'not-allowed') return issue('network');
  if (reason === 'offline') return issue('offline');
  switch (code) {
    case 'local-not-allowed': return issue('local');
    case 'local-method': return issue('local-method');
    case 'local-upgrade': return issue('local-upgrade');
    case 'local-failed': return issue('local-failed');
    case 'upstream-redirect': return issue('redirect');
    case 'not-public': return issue('private');
    case 'not-https': return issue('https');
    case 'relay-traffic-limit': case 'relay-host-limit': return issue('quota');
    default: return issue('failed');
  }
}
