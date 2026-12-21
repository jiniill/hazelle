export type Json = Hazelle.Json;
export type Settings = Hazelle.Settings;
export function isBinary(value: unknown): value is Hazelle.Binary {
  return value instanceof ArrayBuffer || (value instanceof Uint8Array && value.buffer instanceof ArrayBuffer) || value instanceof Blob;
}

export function isJson(value: unknown): value is Json {
  try { JSON.stringify(value); } catch { return false; }
  const pending = [value];
  const seen = new Set<object>();
  while (pending.length) {
    const next = pending.pop();
    if (next === null || typeof next === 'string' || typeof next === 'boolean') continue;
    if (typeof next === 'number' && Number.isFinite(next)) continue;
    if (typeof next !== 'object' || !next || (!Array.isArray(next) && Object.getPrototypeOf(next) !== Object.prototype && Object.getPrototypeOf(next) !== null)) return false;
    if (seen.has(next)) continue;
    seen.add(next);
    for (const value of Object.values(next)) pending.push(value);
  }
  return true;
}
// Where every tool's own chat state lives among the chat's variables; the bot's are the rest.
export const TOOL_VARIABLES = 'tool:';
// One line of a test run's record: a call's arguments, its answer, a console line.
export const TOOL_LOG_CHARS = 200;
const encoder = new TextEncoder();
export const dataBytes = (key: string, value: Json) => encoder.encode(key).byteLength + encoder.encode(JSON.stringify(value)).byteLength;
export const toolVar = (manifest: Pick<ToolManifest, 'author' | 'name'>, key: string) => `${TOOL_VARIABLES}${manifest.author}/${manifest.name}:${key}`;
export const TOOL_USES = ['model', 'embed', 'decide', 'draw', 'speak', 'memory', 'illustrate', 'network', 'chats', 'requests', 'body', 'modules', 'plugins', 'inlay', 'translation'] as const;
export type ToolUse = (typeof TOOL_USES)[number];
// Only the Risu adapter registers channels, inlays and translation replacers.
export const HEADER_USES = TOOL_USES.filter((use) => use !== 'plugins' && use !== 'inlay' && use !== 'translation');
// The uses that spend on a model, which the user answers as one.
export const callsModels = (uses: readonly ToolUse[]) => uses.some((use) => use === 'model' || use === 'embed' || use === 'decide' || use === 'draw' || use === 'speak');
// Only the holder can hide these controls in a chat. Model, prompt, cost confirmation and automatic drawing stay available.
export const ILLUSTRATE_OPTIONS = ['ladder', 'pov', 'comic', 'note'] as const;
export type IllustrateOption = (typeof ILLUSTRATE_OPTIONS)[number];
// composer and illustrate also show the plugin's field in the corresponding chat menu.
export type ToolField = { key: string; type: 'text' | 'number' | 'switch' | 'choice'; label: string; options?: string[]; default?: string | number | boolean; composer?: true; illustrate?: true; lines?: number };
// Risu import scan: missing lists refused/unmapped methods; hosts lists literal hosts.
// unread means API aliasing prevented an exhaustive scan.
export type RisuScan = { verdict: 'all' | 'partial' | 'unread'; missing: string[]; hosts: string[]; replacers?: true };
// A //@tool line: a tool the chat model may call, answered by the 'tool' event. parameters: a JSON Schema object.
export type ToolFunction = { name: string; description: string; parameters: { [key: string]: Json } };
// A //@model line: a model of the plugin's own, called by its id (Chat.model) and picked by the user on the plugin's page.
// kind: an //@image-model line's (Chat.draw) or a //@decide-model line's (Chat.decide); absent, a //@model line's.
export type ToolModel = { id: string; label: string; kind?: 'image' | 'decide' };
// Older tools omit actions/inputs/composer/functions/models and declare none; risu selects the v3 adapter.
// talks: the names of the plugins a RisuAI plugin lets talk with it (its //@allowed-ipc lines; Hazelle.Frame tell).
export type ToolManifest = {
  api: 1; name: string; author: string; displayName: string; version: string; description: string; uses: ToolUse[]; page: { label: string } | null;
  illustrate?: { hide: IllustrateOption[] };
  menu: { id: string; label: string }[]; settings: ToolField[]; actions?: { id: string; label: string }[]; inputs?: { id: string; label: string }[]; composer?: { label: string } | null; functions?: ToolFunction[]; models?: ToolModel[]; risu?: RisuScan; talks?: string[];
};
