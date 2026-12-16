import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';
import type { Plugin } from 'vite';
import { LOCAL_WORKER, LOCAL_WORKER_CSP } from '../src/contracts/sandbox';
import { sandboxDocument } from '../src/server/static';

const options = { bundle: true, write: false, format: 'iife' as const, platform: 'browser' as const, target: 'es2023', logLevel: 'silent' as const };

async function localSource() {
  const built = await build({ ...options, entryPoints: ['src/runtime/tools/local-worker.ts'] });
  return built.outputFiles![0]!.text;
}

export async function sandboxSource(): Promise<string> {
  const background = await build({ ...options, entryPoints: ['src/sandbox/background.ts'] });
  const page = await build({ ...options, entryPoints: ['src/sandbox/page.ts'], define: { BACKGROUND_SOURCE: JSON.stringify(background.outputFiles![0]!.text) } });
  return page.outputFiles![0]!.text;
}

export function sandbox(): Plugin {
  return {
    name: 'hazelle-sandbox',
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: LOCAL_WORKER.slice(1), source: await localSource() });
      this.emitFile({ type: 'asset', fileName: 'sandbox/host.js', source: await sandboxSource() });
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0];
        if (path === '/sandbox.html') {
          const query = new URLSearchParams(request.url?.split('?')[1]);
          void readFile(join(server.config.root, 'sandbox.html'), 'utf8').then((template) => {
            const { headers, html } = sandboxDocument(template, query.get('role') ?? undefined, query.get('network') === '1');
            response.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' });
            response.end(html);
          }, next);
          return;
        }
        // HMR needs its own script policy; tool pages still cannot navigate off-origin in development.
        response.setHeader('Content-Security-Policy', path === LOCAL_WORKER ? LOCAL_WORKER_CSP : "frame-src 'self'");
        if (path !== '/sandbox/host.js' && path !== LOCAL_WORKER) return next();
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        response.setHeader('Cache-Control', 'no-cache');
        void (path === LOCAL_WORKER ? localSource() : sandboxSource()).then((source) => response.end(source), (error: unknown) => next(error));
      });
    },
  };
}
