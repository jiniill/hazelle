import { TOOL_ISSUES } from '../tool-api/protocol';
import { sweepChecks } from '../check-sweep';
import { connectApi, sourced } from './api';
import { pageLayer, wear } from './layer';
import { installRisu, risuScript } from './risu';

declare const BACKGROUND_SOURCE: string;
let connected = false;
let worker: Worker | null = null;
let unload = () => {};
const ready = () => parent.postMessage({ kind: 'hazelle-ready' }, '*');
addEventListener('message', (event: MessageEvent) => {
  // An opaque document's origin is null. Only the embedding window supplies its port.
  if (event.source !== parent) return;
  if (event.data?.kind === 'hazelle-hello' && !connected) return ready();
  if (event.data?.kind === 'hazelle-stop') { worker?.terminate(); unload(); return; }
  const port = event.ports[0];
  if (connected || event.data?.kind !== 'hazelle-connect' || !port) return;
  connected = true;
  if (event.data.role === 'background') {
    const url = URL.createObjectURL(new Blob([BACKGROUND_SOURCE], { type: 'text/javascript' }));
    worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.postMessage(null, [port]);
    return;
  }
  // WebRTC bypasses connect-src in Chromium and Firefox; page code must never see these constructors.
  Reflect.deleteProperty(globalThis, 'RTCPeerConnection');
  Reflect.deleteProperty(globalThis, 'webkitRTCPeerConnection');
  if (event.data.role === 'frame') {
    connectApi(port, (code, api) => {
      // The browser may supply a whole URL, including secrets. Only a web origin can cross the frame port.
      const reported = new Set<string>();
      const blocked = (event: SecurityPolicyViolationEvent) => {
        if (!event.isTrusted || event.disposition !== 'enforce' || reported.size >= TOOL_ISSUES) return;
        const uri = event.blockedURI;
        const origin = /^(?:https?|wss?):/i.test(uri) && URL.canParse(uri) ? new URL(uri).origin : uri === 'inline' ? 'inline' : '';
        const key = `${event.effectiveDirective} ${origin}`;
        if (reported.has(key)) return;
        reported.add(key);
        api.frame!.blocked(event.effectiveDirective, origin);
      };
      document.addEventListener('securitypolicyviolation', blocked);
      const stop = installRisu(api, globalThis as unknown as Record<string, unknown>, pageLayer);
      unload = () => { document.removeEventListener('securitypolicyviolation', blocked); stop(); };
      return (0, eval)(risuScript(code)) as Promise<void>;
    });
    return;
  }
  connectApi(port, (code, api) => {
    Object.defineProperty(globalThis, 'hazelle', { value: api });
    sweepChecks(document);
    if (api.page?.theme === 'light') document.documentElement.dataset.mode = 'light';
    if (api.page) wear(document.documentElement, api.page.colors);
    return (0, eval)(sourced(code)) as void | Promise<void>;
  });
});
ready();
