import jsTokens from 'js-tokens';
import type { RisuScan, ToolField, ToolManifest } from '../../tool-api/manifest';
import { RISU_MAPPED, RISU_NAMES, RISU_REPLACERS } from '../../tool-api/risu-methods';
import { failed, headerLine, identity, readTool, toolText, type HeaderLine, type ToolRead } from './tool';

// Fixed author preserves Risu plugin identity and tool variables across reimports; Risu headers have no author.
export const RISU_AUTHOR = 'risu';
const RISU_ONLY = new Set(['arg', 'link', 'update-url']);

// Raised with each release that reads some file otherwise (a Risu name mapped, a header line learned): an installed
// tool keeps the revision that read it, so its file is read again by a later one only (runtime/tools/store rereadTool).
export const TOOL_READER = 3;

// Distinguish Hazelle tools by //@author. Risu //@api may list multiple versions; missing api is legacy, not Hazelle.
// Risu reads a header line wherever a line of the file starts with it (its importPlugin), so a plugin's may stand
// behind a banner comment or after its code began: a file whose top names no api is read so, and a Risu plugin's
// header is every such line. Hazelle's own tool keeps its header at the top.
export function readToolFile(bytes: Uint8Array<ArrayBuffer>): ToolRead {
  const text = toolText(bytes);
  if (!text.ok) return text;
  const anywhere = [...text.header, ...text.body.split(/\r?\n/).flatMap((line) => (line.startsWith('//@') ? headerLine(line) ?? [] : []))];
  const header = text.header.some((line) => line.key === 'api') ? text.header : anywhere;
  const has = (key: string) => header.some((line) => line.key === key);
  const api = header.findLast((line) => line.key === 'api')?.value.split(/\s+/);
  if (api?.some((version) => /^3(\.\d+)?$/.test(version))) return readRisuPlugin(anywhere, text.body, bytes);
  const old = api ? api.some((version) => /^2(\.\d+)?$/.test(version)) : header.some((line) => RISU_ONLY.has(line.key)) || (has('name') && !has('author'));
  return old ? failed('risu-old') : readTool(bytes);
}

const ARG_META = /\{\{([\w-]+)::(.*?)\}\}/g;

// //@update-url is left unread on purpose: a tool updates through Hazelle only (design §6.10).
function readRisuPlugin(header: HeaderLine[], body: string, bytes: Uint8Array<ArrayBuffer>): ToolRead {
  const last = (key: string) => header.findLast((line) => line.key === key)?.value;
  // Risu takes any name, spaces included (Asset Maid); only Hazelle's own tools keep to identity().
  const name = last('name')?.trim() ?? '';
  if (!name) return failed('risu-name');
  const settings: ToolField[] = [];
  for (const { key, value, written } of header) {
    if (key !== 'arg') continue;
    const arg = /^(\S+)\s+(\S+)(?:\s+(.*))?$/.exec(value);
    if (!arg || !identity(arg[1]!) || (arg[2] !== 'string' && arg[2] !== 'int') || settings.some((field) => field.key === arg[1])) return failed('tool-setting', written);
    // An arg's text may carry Risu's {{key::value}} metadata; {{name::…}} is its label.
    const text = arg[3] ?? '';
    const named = [...text.matchAll(ARG_META)].find((meta) => meta[1] === 'name')?.[2]?.trim();
    settings.push({ key: arg[1]!, type: arg[2] === 'int' ? 'number' : 'text', label: named || text.replace(ARG_META, '').trim() || arg[1]! });
  }
  const about = header.flatMap(({ key, value }) => {
    if (key === 'description') return value ? [value] : [];
    if (key !== 'link') return [];
    const [url, ...label] = value.split(/\s+/);
    return url ? [[label.join(' '), url].filter(Boolean).join(' ')] : [];
  });
  // Risu's //@allowed-ipc lines, each naming plugins after a space.
  const talks = [...new Set(header.flatMap(({ key, value }) => (key === 'allowed-ipc' ? value.split(/\s+/).filter(Boolean) : [])))];
  body = withoutComments(body);
  const risu = scanCode(body);
  // A general request replacer need not see translations. Ask at import when it names that mode and let
  // the user opt in later for replacers that pick their mode dynamically.
  if (/\baddRisuReplacer\b/.test(body)) risu.replacers = true;
  // A literal host counts too. The frame can load HTTPS resources directly with the user's consent.
  const network = /\b(?:nativeFetch|risuFetch)\b/.test(body) || risu.hosts.length > 0 || FETCH.test(body);
  const manifest: ToolManifest = {
    api: 1, name, author: RISU_AUTHOR, displayName: last('display-name') || name, version: last('version') ?? '', description: about.join('\n'),
    uses: [
      ...(/\b(?:runLLMModel|sendChat)\b/.test(body) ? ['model' as const] : []),
      ...(network ? ['network' as const] : []),
      ...(/\.chats\b/.test(body) ? ['chats' as const] : []),
      ...(/\bgetFetchLogs\b/.test(body) ? ['requests' as const] : []),
      ...(/\bregisterBodyIntercepter\b/.test(body) ? ['body' as const] : []),
      ...(/\bsetDatabase(?:Lite)?\b/.test(body) && /\benabledModules\b/.test(body) ? ['modules' as const] : []),
      ...(talks.length ? ['plugins' as const] : []),
      ...(/\bcreateInlay\b/.test(body) ? ['inlay' as const] : []),
      ...(risu.replacers && /['"\x60]translate['"\x60]/.test(body) ? ['translation' as const] : []),
    ],
    page: null, menu: [], settings, actions: [], composer: null, risu, ...(talks.length > 0 && { talks }),
  };
  return { ok: true, tool: { manifest, bytes } };
}

// A banner, example or update link asks for no permission. Keep // in strings and regexes, including those
// in template expressions. Slice only at comments so a large plugin needs no syntax tree or array of tokens.
function withoutComments(body: string): string {
  if (!body.includes('//') && !body.includes('/*') && !body.startsWith('#!')) return body;
  let code = '';
  let from = 0;
  let at = 0;
  for (const { type, value } of jsTokens(body)) {
    if (type === 'SingleLineComment' || type === 'MultiLineComment' || type === 'HashbangComment') {
      code += body.slice(from, at) + ' ';
      from = at + value.length;
    }
    at += value.length;
  }
  return code + body.slice(from);
}

// A dynamic address needs the user's answer too. Clearly local file reads need none.
const FETCH = /(?<![\w$.])(?:(?:window|globalThis|self)\s*\??\.\s*)?fetch\s*(?:\?\.\s*)?\((?!\s*(?:['"`](?:data|blob):|URL\.createObjectURL\s*\())/;

const QUOTED = /\s*(?:\?\.)?\[\s*(['"`])([A-Za-z_$][\w$]*)\1\s*\]/y;
const DOTTED = /\s*\??\.\s*([A-Za-z_$][\w$]*)/y;
const REPLACER_KIND = /\s*(?:\?\.)?\(\s*(['"`])([\w-]*)\1/y;
const sticky = (pattern: RegExp, text: string, from: number) => {
  pattern.lastIndex = from;
  return pattern.exec(text);
};

const UNMAPPED_ANYWHERE = new RegExp(`(?:\\.|\\[\\s*['"\`])\\s*(${RISU_NAMES.filter((name) => !RISU_MAPPED.has(name)).join('|')})\\b`, 'g');
const REPLACER_ANYWHERE = /\.\s*addRisuReplacer\s*(?:\?\.)?\(\s*(['"`])([\w-]*)\1/g;

// Only literal member access is exhaustively scannable; aliases/destructuring/globalThis make verdict unread.
// Bare quoted risuai is a model name, not API use. Blank URLs first so risuai.xyz is not mistaken for a member.
export function scanRisu(body: string): RisuScan {
  return scanCode(withoutComments(body));
}

function scanCode(body: string): RisuScan {
  const missing = new Set<string>();
  let unread = false;
  const code = body.replace(/https?:\/\/[^\s'"`]*/g, (url) => ' '.repeat(url.length));
  for (const found of code.matchAll(/\b[Rr]isuai\b/g)) {
    const end = found.index + found[0].length;
    if (/['"`]/.test(code[found.index - 1] ?? '') || /['"`]/.test(code[end] ?? '')) continue;
    const member = /\.\s*$/.test(code.slice(Math.max(0, found.index - 8), found.index)) ? null : (sticky(DOTTED, code, end) ?? sticky(QUOTED, code, end));
    if (!member) {
      unread = true;
      continue;
    }
    const name = member[member.length - 1]!;
    if (!RISU_MAPPED.has(name)) missing.add(name);
    if (name !== 'addRisuReplacer') continue;
    const kind = sticky(REPLACER_KIND, code, end + member[0].length);
    if (!kind) unread = true;
    else if (!RISU_REPLACERS.has(kind[2]!)) missing.add(`addRisuReplacer:${kind[2]}`);
  }
  if (unread) {
    for (const found of code.matchAll(UNMAPPED_ANYWHERE)) missing.add(found[1]!);
    for (const found of code.matchAll(REPLACER_ANYWHERE)) if (!RISU_REPLACERS.has(found[2]!)) missing.add(`addRisuReplacer:${found[2]}`);
  }
  // An XML namespace (the xmlns of an inline <svg>) is a name the browser never loads, not a host.
  const hosts = new Set([...body.replace(/http:\/\/www\.w3\.org\/(?:\d{4}|XML)\//g, '').matchAll(/https?:\/\/([\w-]+(?:\.[\w-]+)*)(?![\w-]|\.[\w-]|\.?\$)/gi)].map((url) => url[1]!.toLowerCase()));
  return { verdict: unread ? 'unread' : missing.size > 0 ? 'partial' : 'all', missing: [...missing], hosts: [...hosts] };
}
