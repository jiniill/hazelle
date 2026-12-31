import type { Plugin } from 'vite';

// Keep the literal import for Vite's preload graph and Rolldown's export selection. Only a rejected
// import needs a new URL on the next call: a browser can remember the rejection for the life of the tab.
const RETRY = `
const __attempts = new Map();
function __loadChunk(path, first) {
  const attempt = __attempts.get(path) || 0;
  return (attempt ? import(path + '?retry=' + attempt) : first()).catch(error => {
    __attempts.set(path, attempt + 1);
    throw error;
  });
}
`;

export function retryImports(): Plugin {
  return {
    name: 'hazelle-retry-imports',
    apply: 'build',
    renderChunk(code, chunk) {
      if (!chunk.dynamicImports.length) return;
      const files = new Set(chunk.dynamicImports.map((path) => path.slice(path.lastIndexOf('/') + 1)));
      const wrapped = code.replace(/import\("\.\/([^"]+\.js)"\)/g, (original, file: string) =>
        files.has(file) ? `__loadChunk("./${file}", () => ${original})` : original,
      );
      if (wrapped !== code) return RETRY + wrapped;
    },
  };
}
