import type { Plugin } from 'vite';

// Execute the tiny shared module while React and the main bundle are in flight. Importing it from main.tsx
// also runs it in dev, and the module map ensures the browser only fetches and executes it once.
export function preparePage(): Plugin {
  return {
    name: 'hazelle-prepare-page',
    apply: 'build',
    transformIndexHtml(html, { bundle, path }) {
      if (path !== '/index.html') return html;
      const prepare = Object.values(bundle!).find((chunk) => chunk.type === 'chunk' && chunk.name === 'prepare');
      if (!prepare) throw new Error('Missing prepare chunk');
      // Both scripts are async. A deferred main can hold this module in WebKit, and stylesheets can delay it in Chromium.
      return [{ tag: 'script', attrs: { type: 'module', async: true, crossorigin: true, src: '/' + prepare.fileName }, injectTo: 'head-prepend' }];
    },
  };
}
