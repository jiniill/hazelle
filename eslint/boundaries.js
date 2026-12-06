import path from 'node:path';

// Assign modules to their longest matching repo-relative area; tests inherit their subject's area.
// Allow imports/types/tests edges explicitly; unknown areas fail lint until assigned.
const RUNTIME_IMPORTS = ['toolApi', 'toolLimits', 'changeSignal', 'base64', 'hex', 'errorMessage', 'record', 'contracts', 'model', 'engine', 'connectors', 'modelsDev', 'vault'];
const BELOW_APP = ['runtime', ...RUNTIME_IMPORTS];
const FEATURES = ['account', 'admin', 'library', 'chat', 'connections', 'models', 'prompts', 'personas', 'modules', 'settings', 'share', 'pulse', 'guide', 'start', 'tools', 'board', 'search'];
const FEATURE = {
  imports: ['ui', 'routes', 'common', 'root', ...BELOW_APP],
  why: 'a feature folder imports no other feature folder and nothing from the shell but routes and router (only the shell and main.tsx compose features), and reaches the server over HTTP only.',
};
const AREAS = {
  toolApi: { paths: ['src/tool-api'], imports: ['toolLimits'], why: 'the public tool contract imports no application code.' },
  toolLimits: { paths: ['src/tool-api/limits'], why: 'every number a plugin can meet, with what it protects, is one table that the sandbox, the engine, the connectors, the model, the runtime and the server each check against; it imports nothing, so none of them learns of another layer through it.' },
  sandbox: { paths: ['src/sandbox'], imports: ['toolApi', 'toolLimits', 'errorMessage', 'base64', 'checkSweep'], why: 'the sandbox reaches only the public tool contract and its limits, the one way to say what was thrown, the one base64 codec and the checkbox sweep a tool page shares with the app.' },
  checkSweep: { paths: ['src/check-sweep'], why: 'one checkbox sweep for the app\'s document and a tool page\'s; it imports nothing, so neither learns of the other through it.' },
  changeSignal: { paths: ['src/change-signal'], why: 'argument-free change notifications import no application or environment code.' },
  base64: { paths: ['src/base64'], why: 'one base64 codec for the vault, the connectors, the engine, the server and the sandbox; it imports nothing, so none of them learns of another layer through it.' },
  hex: { paths: ['src/hex'], why: 'one lowercase hex writer for the ids and names the runtime, the vault, the engine and the server derive from bytes; it imports nothing, so none of them learns of another layer through it.' },
  errorMessage: { paths: ['src/error-message'], why: 'one way to say what was thrown for the runtime, the engine, the connectors, the server and the sandbox; it imports nothing, so none of them learns of another layer through it.' },
  record: { paths: ['src/record'], why: 'one test of a plain object for the connectors, the engine, the model, the runtime and the server; it imports nothing, so none of them learns of another layer through it.' },
  contracts: { paths: ['src/contracts'], why: 'wire values shared by the server and client import no other layer.' },
  connectors: {
    paths: ['src/connectors'],
    imports: ['base64', 'record', 'contracts', 'errorMessage', 'modelsDev', 'destination', 'toolLimits'],
    why: 'connectors are the provider contract the engine and the model build on, so they import no other layer but the wire contracts (the relayed request they build) and the table of a plugin\'s limits (what a decision API takes), and touch no DOM, network or storage so their golden tests run in node.',
  },
  modelsDev: { paths: ['src/connectors/models-dev'], why: 'which models.dev list a connection type reads, the words it uses for inputs and outputs, and its shape, is data and types only, shared by the connectors and the server.' },
  destination: { paths: ['src/connectors/destination'], why: 'how an address is matched against the operator\'s local providers is shared by 직접 연결 and the server\'s outbound policy, so it imports nothing.' },
  engine: {
    paths: ['src/engine'],
    imports: ['base64', 'hex', 'record', 'contracts', 'errorMessage', 'connectors', 'toolApi', 'toolLimits'],
    types: ['model'],
    why: 'the engine stays free of UI, network, storage and server code so its golden tests run in node, and takes only types from the model; the wire contracts and the tool contract import no application code, so their values keep the engine node-pure.',
  },
  model: {
    paths: ['src/model'],
    imports: ['record'],
    types: ['toolApi', 'connectors', 'engine', 'vault'],
    why: 'the model is pure domain, saved values and what is computed from them with no I/O, and takes only types from connectors, the engine and the vault (a stored file\'s reference); the plain-object test imports nothing.',
  },
  vault: { paths: ['src/vault'], imports: ['base64', 'hex'], why: 'the vault is crypto and device storage only; it never reaches the network.' },
  proxy: { paths: ['src/proxy'], imports: ['contracts'], why: 'the proxy is a worker of its own on another host, built without the app: it knows only the wire contract it shares with the server.' },
  server: {
    paths: ['src/server'],
    imports: ['contracts', 'base64', 'hex', 'record', 'errorMessage', 'modelsDev', 'destination', 'toolLimits'],
    why: 'the server knows nothing about the client or providers, but their wire contracts, the relay\'s daily budget and an account\'s calls a minute in the table of a plugin\'s limits, which models.dev lists to keep (connectors/models-dev), how a local provider\'s address is matched (connectors/destination), the base64 codec a stream\'s key arrives in, the hex writer its file ids and session tokens share with the client and the one way to say what was thrown.',
  },
  runtime: {
    paths: ['src/runtime'],
    imports: RUNTIME_IMPORTS,
    tests: ['harness'],
    why: 'the runtime is below the UI and reaches the server over HTTP only; only its tests run the server, through the harness.',
  },
  harness: { paths: ['src/runtime/testing'], imports: ['runtime', 'server', 'sandbox', ...RUNTIME_IMPORTS], why: 'the runtime tests\' harness is below the UI.' },
  ui: { paths: ['src/app/ui'], imports: ['changeSignal'], why: 'the kit imports only the argument-free change signal outside src/app/ui, so a component never reaches the session, router, toasts, a screen or the layers below.' },
  routes: { paths: ['src/app/shell/routes', 'src/app/shell/router'], imports: BELOW_APP, why: 'the route table and router are what features take from the shell, so they compose nothing.' },
  shell: {
    paths: ['src/app/shell'],
    imports: ['ui', 'routes', 'common', 'root', ...FEATURES, ...BELOW_APP],
    why: 'the shell composes the features and reaches the server over HTTP only.',
  },
  ...Object.fromEntries(FEATURES.map((name) => [name, { paths: [`src/app/${name}`], ...FEATURE }])),
  common: { paths: ['src/app/common'], ...FEATURE },
  root: {
    paths: ['src/app/session', 'src/app/display', 'src/app/toast', 'src/app/shortcuts'],
    imports: ['ui', 'common', ...BELOW_APP],
    why: 'session, display, toast and shortcuts are read by every feature, so they compose no feature and take nothing from the shell.',
  },
  main: { paths: ['src/app/main'], imports: ['ui', 'shell', 'routes', 'common', 'root', 'checkSweep', ...FEATURES, ...BELOW_APP], why: 'main.tsx reaches the server over HTTP only, and turns on what holds for the whole document.' },
};

const REPO = path.dirname(import.meta.dirname);
const BY_LENGTH = Object.entries(AREAS)
  .flatMap(([name, { paths }]) => paths.map((at) => ({ at, name })))
  .sort((a, b) => b.at.length - a.at.length);
const modulePath = (file) => path.relative(REPO, file).replace(/(\.test)?\.[jt]sx?$/, '');
const areaOf = (module) => BY_LENGTH.find(({ at }) => module === at || module.startsWith(`${at}/`))?.name;

export default {
  meta: {
    messages: {
      forbidden: '{{from}} may not import {{to}}: {{why}} (eslint/boundaries.js)',
      typesOnly: '{{from}} takes only types from {{to}}, with `import type`: {{why}} (eslint/boundaries.js)',
      unmapped: '{{module}} is in no area of the import table in eslint/boundaries.js.',
    },
  },
  create(context) {
    const from = areaOf(modulePath(context.filename));
    if (!from) return { Program: (node) => context.report({ node, messageId: 'unmapped', data: { module: modulePath(context.filename) } }) };
    const { imports = [], types = [], tests = [], why } = AREAS[from];
    const isTest = /\.test\.[jt]sx?$/.test(context.filename);
    // Only `import type` and `export type` are types: under verbatimModuleSyntax, `import { type X }` still loads the module.
    const check = ({ source }, typeOnly) => {
      if (typeof source?.value !== 'string' || !/^\.\.?(\/|$)/.test(source.value)) return;
      const target = modulePath(path.resolve(path.dirname(context.filename), source.value.replace(/\?.*$/, '')));
      const to = areaOf(target);
      if (!to) return context.report({ node: source, messageId: 'unmapped', data: { module: target } });
      if (to === from || imports.includes(to) || (typeOnly && types.includes(to)) || (isTest && tests.includes(to))) return;
      context.report({ node: source, messageId: types.includes(to) ? 'typesOnly' : 'forbidden', data: { from, to, why } });
    };
    return {
      ImportDeclaration: (node) => check(node, node.importKind === 'type'),
      ExportNamedDeclaration: (node) => check(node, node.exportKind === 'type'),
      ExportAllDeclaration: (node) => check(node, node.exportKind === 'type'),
      ImportExpression: (node) => check(node, false),
      TSImportType: (node) => check(node, true),
    };
  },
};
