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
    config: () => ({ build: { rolldownOptions: { experimental: { nativeMagicString: true } } } }),
    // Edited through the magic string, never as plain text: scripts/decode-frames.sh reads these chunks' source maps.
    renderChunk(code, chunk, _, { magicString }) {
      const files = new Set(chunk.dynamicImports.map((path) => path.slice(path.lastIndexOf('/') + 1)));
      const loads = [...code.matchAll(/import\("\.\/([^"]+\.js)"\)/g)].filter(([, file]) => files.has(file!));
      if (!loads.length) return;
      for (const { 0: original, 1: file, index } of loads) magicString!.overwrite(index, index + original.length, `__loadChunk("./${file}", () => ${original})`);
      return { code: magicString!.prepend(RETRY) };
    },
  };
}
