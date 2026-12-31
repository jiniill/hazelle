import { retryImports } from './scripts/retry-imports';
import { preparePage } from './scripts/prepare-page';
import { sandbox } from './scripts/sandbox';
import { compressedAssets } from './scripts/compress';
import { tokenTable } from './scripts/token-table';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), sandbox(), preparePage(), retryImports(), compressedAssets()],
  server: { proxy: { '/api': 'http://localhost:8080' } },
  // The server swaps this placeholder for each page load's own nonce (server/static NONCE).
  html: { cspNonce: 'HAZELLE_NONCE' },
  // Emit assets as files: CSP rejects data URLs. Explicit ?inline is code-read text, never a loaded URL.
  // Build sandbox stylesheet only; scripts/sandbox emits a classic script to avoid opaque-frame module CORS fetches.
  // package.json sideEffects names CSS alone (build:server's esbuild reads it too), so the ui barrel's unused components
  // and their CSS stay out of the entry. A module imported only to run its top level would be dropped: import it by
  // name, or list it there.
  build: {
    assetsInlineLimit: 0,
    outDir: 'dist/client',
    rolldownOptions: {
      tsconfig: false,
      input: { main: 'index.html', sandbox: 'sandbox.html' },
      output: {
        // Each group takes its static dependencies before the next. Keep the public pages' shared pieces ahead
        // of Workspace so a link or a first visit never pulls the application in through a shared control.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules\/(?:react(?:-dom)?|scheduler)\// },
            { name: 'prepare', test: /\/app\/main\/prepare\.ts$/ },
            { name: 'main', test: /\/index\.html$/ },
            // The welcome page links to key providers. Their adapters wait until the form is in reach.
            { name: 'welcome', test: /\/(?:app\/common\/(?:keyChoices|arin)|connectors\/key-pages)\.ts$/ },
            { name: 'access', test: /\/(?:app\/common\/KeyForm\.tsx|runtime\/service\/pulse\.ts)$/ },
            { name: 'controls', test: /\/app\/ui\/.*\/(?:List|Disclosure|Section|PathBar|Divider|CodeBlock|Empty|Avatar|SettingGroup|Facts|Tabs)\.tsx$/ },
            { name: 'markdown', test: /\/node_modules\/markdown-it\// },
            { name: 'share', test: /\/(?:runtime\/export\/share\.ts|app\/common\/(?:SharePreview|ReportShare)\.tsx)$/ },
            { name: 'store', test: /\/runtime\/store\/store\.ts$/ },
            { name: 'session', test: /\/runtime\/(?:account\/trial|session)\.ts$/ },
            { name: 'navigation', test: /\/app\/(?:shell\/routes|common\/ModelPick|common\/meters)\.tsx?$/ },
            { name: 'Workspace', test: /\/shell\/Workspace\.tsx$/ },
            { name: 'fields', test: /\/app\/common\/(?:SpeechRows|FeatureSwitches|AgentSwitches|CountedFields|IllustrateRows|PersonaPickDialog|ToolSetting)\.tsx$/ },
            { name: 'icons', test: /\/lucide-react\//, minShareCount: 2 },
            // Small controls shared by chat and the editors. Keep story rendering and tool frames separate.
            { name: 'editing', test: /\/app\/(?:common\/(?:ModelMenu|usePromptUse)|ui\/.*\/(?:Attachments|PhraseField|TextDiff|SidePanel|dragOrder|useAutosize))\.tsx?$/ },
          ],
        },
      },
    },
  },
  // Workers are module workers (runtime/worker moduleWorker), so a worker's dynamic import stays its own chunk: the
  // evaluation worker starts small and loads the tokenizer apart (runtime/evaluation/tokenizer).
  worker: { format: 'es', plugins: () => [tokenTable()], rollupOptions: { tsconfig: false } },
  assetsInclude: ['**/*.risup'],
});
