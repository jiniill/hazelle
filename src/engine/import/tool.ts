import { isRecord } from '../../record';
import { HEADER_USES, ILLUSTRATE_OPTIONS, type Json, type Settings, type ToolField, type ToolFunction, type ToolManifest, type ToolUse } from '../../tool-api/manifest';
import type { ToolIdentity } from '../../model/tool';
import type { ImportFailure } from './types';
import { LIMITS } from '../../tool-api/limits';

// The header word of each kind of a plugin's own model, and the use its line declares.
const MODEL_LINES = { model: { kind: undefined, use: 'model' }, 'image-model': { kind: 'image', use: 'draw' }, 'decide-model': { kind: 'decide', use: 'decide' } } as const;
const ROLES = ['main', 'aux'];
export type ImportedTool = { manifest: ToolManifest; bytes: Uint8Array<ArrayBuffer> };
export type ToolRead = { ok: true; tool: ImportedTool } | { ok: false; failure: ImportFailure };
const HEADER_KEYS = new Set(['api', 'name', 'author', 'display-name', 'version', 'description', 'page']);
export const identity = (value: string) => /^[\p{L}\p{N}_.-]+$/u.test(value);
const FUNCTION_NAME = new RegExp(`^[A-Za-z][A-Za-z0-9_-]{0,${LIMITS.toolNameChars.value - 1}}$`);
// written: the line as the file has it, quoted back in a failure.
export type HeaderLine = { key: string; value: string; written: string };
// header: the leading //@ lines, blank lines between them skipped; body: the code after them.
export type ToolText = { ok: true; header: HeaderLine[]; body: string } | { ok: false; failure: ImportFailure };
export const failed = (detail: string, line?: string): { ok: false; failure: ImportFailure } => ({ ok: false, failure: { kind: 'unreadable', detail, ...(line && { line }) } });

export function fieldValue(field: ToolField, value: unknown): value is Settings[string] {
  switch (field.type) {
    case 'text': return typeof value === 'string';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'switch': return typeof value === 'boolean';
    case 'choice': return typeof value === 'string' && !!field.options?.includes(value);
  }
}

// No parameters is a tool that takes none, as the providers' own empty schema says.
export function functionOf(value: unknown): ToolFunction | null {
  if (!isRecord(value) || typeof value.name !== 'string' || !FUNCTION_NAME.test(value.name) || typeof value.description !== 'string' || !value.description.trim()) return null;
  if (value.parameters !== undefined && (!isRecord(value.parameters) || value.parameters.type !== 'object')) return null;
  return { name: value.name, description: value.description, parameters: (value.parameters as { [key: string]: Json } | undefined) ?? { type: 'object', properties: {} } };
}

function fieldOf(value: unknown): ToolField | null {
  if (!isRecord(value) || typeof value.key !== 'string' || !identity(value.key) || typeof value.label !== 'string' || !value.label.trim()) return null;
  if (value.type !== 'text' && value.type !== 'number' && value.type !== 'switch' && value.type !== 'choice') return null;
  if (value.type === 'choice' && (!Array.isArray(value.options) || value.options.length === 0 || !value.options.every((option) => typeof option === 'string'))) return null;
  if (value.composer !== undefined && value.composer !== true) return null;
  if (value.illustrate !== undefined && value.illustrate !== true) return null;
  if (value.lines !== undefined && !(value.type === 'text' && typeof value.lines === 'number' && Number.isInteger(value.lines) && value.lines >= 2 && value.lines <= LIMITS.settingLines.value)) return null;
  const field: ToolField = {
    key: value.key, label: value.label, type: value.type,
    ...(value.type === 'choice' && { options: value.options as string[] }),
    ...(value.composer === true && { composer: true }),
    ...(value.illustrate === true && { illustrate: true }),
    ...(typeof value.lines === 'number' && { lines: value.lines }),
  };
  if (value.default !== undefined) {
    if (!fieldValue(field, value.default)) return null;
    field.default = value.default;
  }
  return field;
}

export function toolText(bytes: Uint8Array<ArrayBuffer>): ToolText {
  if (bytes.byteLength > LIMITS.fileBytes.value) return failed('tool-too-large');
  let code: string;
  try { code = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return failed('tool-encoding'); }
  return { ok: true, ...headerOf(code) };
}

export function headerLine(line: string): HeaderLine | null {
  const match = /^\s*\/\/@([\w-]+)(?:\s+(.*))?$/.exec(line);
  return match && { key: match[1]!, value: match[2]?.trim() ?? '', written: line.trim() };
}

function headerOf(code: string): { header: HeaderLine[]; body: string } {
  const lines = code.split(/\r?\n/);
  const header: HeaderLine[] = [];
  let next = 0;
  for (; next < lines.length; next++) {
    const line = lines[next]!;
    if (!line.trim()) continue;
    const read = headerLine(line);
    if (!read) break;
    header.push(read);
  }
  return { header, body: lines.slice(next).join('\n') };
}

// A studio draft keeps these header lines in its own fields and the rest of the file, the code's own header lines
// included, as its body; toolSource joins them into the file that is applied and exported.
const IDENTITY_KEYS: Record<string, keyof ToolIdentity | null> = { api: null, name: 'name', author: 'author', 'display-name': 'displayName', version: 'version', description: 'description' };

export function toolSource(identity: ToolIdentity, body: string): string {
  const lines = ['//@api 1', `//@name ${identity.name}`, `//@author ${identity.author}`, ...(identity.displayName ? [`//@display-name ${identity.displayName}`] : []), `//@version ${identity.version}`, ...(identity.description ? [`//@description ${identity.description}`] : [])];
  return `${lines.join('\n')}\n\n${body}`;
}

// found: the identity lines the text holds, for a body that should hold none.
export function splitTool(text: string): { identity: Partial<ToolIdentity>; found: HeaderLine[]; body: string } {
  const { header, body } = headerOf(text);
  const found = header.filter(({ key }) => Object.hasOwn(IDENTITY_KEYS, key));
  const kept = header.filter((line) => !found.includes(line)).map(({ written }) => written);
  const identity: Partial<ToolIdentity> = {};
  for (const { key, value } of found) {
    const field = IDENTITY_KEYS[key];
    if (field) identity[field] = value;
  }
  return { identity, found, body: kept.length > 0 ? `${kept.join('\n')}\n\n${body}` : body };
}

export function readTool(bytes: Uint8Array<ArrayBuffer>): ToolRead {
  const text = toolText(bytes);
  if (!text.ok) return text;
  const header = new Map<string, string>();
  const manifest: ToolManifest = { api: 1, name: '', author: '', displayName: '', version: '', description: '', uses: [], page: null, menu: [], settings: [], actions: [], inputs: [], composer: null, functions: [], models: [] };
  const actions = manifest.actions!;
  const inputs = manifest.inputs!;
  const functions = manifest.functions!;
  const models = manifest.models!;
  // A model of its own is a call of its kind.
  const owned = new Set<ToolUse>();
  let unknown: string | null = null;
  // The first line that shows in the composer button, which //@composer must name.
  let shown: string | null = null;
  let illustrate: string | null = null;
  for (const { key, value, written } of text.header) {
    if (key === 'setting') {
      let json: unknown;
      try { json = JSON.parse(value); } catch { return failed('tool-setting', written); }
      const field = fieldOf(json);
      if (!field || manifest.settings.some((each) => each.key === field.key)) return failed('tool-setting', written);
      manifest.settings.push(field);
      if (field.composer) shown ??= written;
      if (field.illustrate) illustrate ??= written;
    } else if (key === 'illustrate') {
      let json: unknown;
      try { json = JSON.parse(value); } catch { return failed('tool-illustrate', written); }
      if (manifest.illustrate || !isRecord(json) || Object.keys(json).length !== 1 || !Array.isArray(json.hide)) return failed('tool-illustrate', written);
      const hide = json.hide;
      if (!hide.every((option) => ILLUSTRATE_OPTIONS.includes(option)) || new Set(hide).size !== hide.length) return failed('tool-illustrate', written);
      manifest.illustrate = { hide };
      illustrate ??= written;
    } else if (key === 'menu') {
      const item = /^(\S+)\s+(.+)$/.exec(value);
      if (!item || !identity(item[1]!) || manifest.menu.some((each) => each.id === item[1])) return failed('tool-menu', written);
      manifest.menu.push({ id: item[1]!, label: item[2]! });
    } else if (key === 'action') {
      const item = /^(\S+)\s+(.+)$/.exec(value);
      if (!item || !identity(item[1]!) || [...item[2]!].length > LIMITS.labelChars.value || actions.length === LIMITS.actions.value || actions.some((each) => each.id === item[1])) return failed('tool-action', written);
      actions.push({ id: item[1]!, label: item[2]! });
    } else if (key === 'input') {
      const item = /^(\S+)\s+(.+)$/.exec(value);
      if (!item || !identity(item[1]!) || [...item[2]!].length > LIMITS.labelChars.value || inputs.length === LIMITS.actions.value || inputs.some((each) => each.id === item[1])) return failed('tool-input', written);
      inputs.push({ id: item[1]!, label: item[2]! });
      shown ??= written;
    } else if (key === 'tool') {
      let json: unknown;
      try { json = JSON.parse(value); } catch { return failed('tool-function', written); }
      const made = functionOf(json);
      if (!made || functions.some((each) => each.name === made.name)) return failed('tool-function', written);
      functions.push(made);
    } else if (Object.hasOwn(MODEL_LINES, key)) {
      const item = /^(\S+)\s+(.+)$/.exec(value);
      if (!item || !identity(item[1]!) || ROLES.includes(item[1]!) || [...item[2]!].length > LIMITS.labelChars.value || models.length === LIMITS.models.value || models.some((each) => each.id === item[1])) return failed('tool-model', written);
      const { kind, use } = MODEL_LINES[key as keyof typeof MODEL_LINES];
      models.push({ id: item[1]!, label: item[2]!, ...(kind && { kind }) });
      owned.add(use);
    } else if (key === 'composer') {
      if (!value || [...value].length > LIMITS.composerChars.value || manifest.composer) return failed('tool-composer', written);
      manifest.composer = { label: value };
    } else if (key === 'uses') {
      const use = HEADER_USES.find((each) => each === value);
      if (!use) return failed('tool-uses', written);
      if (!manifest.uses.includes(use)) manifest.uses.push(use);
    } else if (HEADER_KEYS.has(key)) header.set(key, value);
    else unknown ??= written;
  }
  for (const use of owned) if (!manifest.uses.includes(use)) manifest.uses.push(use);
  if (!manifest.composer && shown) return failed('tool-composer-needed', shown);
  if (illustrate && !manifest.uses.includes('illustrate')) return failed('tool-illustrate-needed', illustrate);
  if (header.get('api') !== '1') return failed('tool-api');
  // After the api check, so a file for another app is told it is not a tool at all.
  if (unknown) return failed('tool-unknown', unknown);
  const name = header.get('name') ?? '';
  const author = header.get('author') ?? '';
  if (!identity(name) || !identity(author)) return failed('tool-identity');
  Object.assign(manifest, { name, author, displayName: header.get('display-name') || name, version: header.get('version') ?? '', description: header.get('description') ?? '', page: header.get('page') ? { label: header.get('page')! } : null });
  return { ok: true, tool: { manifest, bytes } };
}
