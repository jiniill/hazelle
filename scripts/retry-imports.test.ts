import { runInNewContext } from 'node:vm';
import { build } from 'vite';
import { expect, it, vi } from 'vitest';
import { retryImports } from './retry-imports';

it('keeps the preload graph and requests a fresh built URL after each failed import', async () => {
  const sources: Record<string, string> = {
    'main.js': 'globalThis.openPanel = () => import("./panel.js").then(module => module.panel)',
    './panel.js': 'import "./panel.css"; export const panel = 1',
    './panel.css': 'h1 { display: none }',
  };
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [{ name: 'fixture', resolveId: (id) => id in sources ? id : null, load: (id) => sources[id] }, retryImports()],
    build: { write: false, rolldownOptions: { input: 'main.js' } },
  });
  const main = [built].flat().flatMap((bundle) => 'output' in bundle ? bundle.output : []).find((chunk) => chunk.type === 'chunk' && chunk.isEntry);
  if (main?.type !== 'chunk') throw new Error('missing entry');
  expect(main.code).toMatch(/panel-[\w-]+\.css/);
  const request = vi.fn().mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ panel: 1 });
  const document = {
    createElement: () => ({ addEventListener: (type: string, run: () => void) => { if (type === 'load') run(); } }),
    getElementsByTagName: () => [],
    querySelector: () => null,
    head: { appendChild() {} },
  };
  const env = { request, document, meta: { resolve: (path: string) => path }, Event: class {}, window: { dispatchEvent() {} } };
  const open = runInNewContext(main.code.replaceAll('import.meta', 'meta').replaceAll('import(', 'request(') + '\nopenPanel', env) as () => Promise<number>;
  await expect(open()).rejects.toThrow('offline');
  await expect(open()).rejects.toThrow('offline');
  await expect(open()).resolves.toBe(1);
  const url = request.mock.calls[0]![0];
  expect(request.mock.calls).toEqual([[url], [url + '?retry=1'], [url + '?retry=2']]);
});
