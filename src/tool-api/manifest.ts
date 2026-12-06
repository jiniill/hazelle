export type Json = Hazelle.Json;
export type Settings = Hazelle.Settings;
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
// One stored value of a tool's data as a row: bound by the largest sealed body a batch takes (contracts/objects
// BATCH_LIMITS.body). The sandbox refuses a chat value past it where it is set; the host holds it again (runtime/tools/store).
export const TOOL_ROW_BYTES = 512 * 1024;
export const TOOL_KEY_CHARS = 256;
// What a tool says it is doing (Chat.progress), as the waiting mark shows it beside its name.
export const TOOL_PROGRESS_CHARS = 40;
// One line of a test run's record: a call's arguments, its answer, a console line.
export const TOOL_LOG_CHARS = 200;
// The least time, in ms, from one writing event to a plugin's next in a chat.
export const WRITING_TOLD_EVERY = 250;
const encoder = new TextEncoder();
export const dataBytes = (key: string, value: Json) => encoder.encode(key).byteLength + encoder.encode(JSON.stringify(value)).byteLength;
export const toolVar = (manifest: Pick<ToolManifest, 'author' | 'name'>, key: string) => `${TOOL_VARIABLES}${manifest.author}/${manifest.name}:${key}`;
// The most pictures a tool keeps on one message version, each under a slot of its own (Chat.picture).
export const PICTURE_SLOTS = 8;
// The most pictures one model call carries (Chat.model): Anthropic's most in a request, the fewest of the large
// providers (Gemini and OpenAI take more). A provider that takes fewer refuses the call itself.
export const MODEL_PICTURES = 100;
// What they come to as sent, in base64, each drawn within every codec's reach first (runtime/files/picture
// sentPicture), which leaves one at most 5 MB: six such, as the call took before it was bound by bytes, with room for
// the text under the 32 MiB a call carries through the relay (server/worker CALL_BYTES).
export const MODEL_PICTURE_BYTES = 30_000_000;
export const TOOL_USES = ['model', 'embed', 'decide', 'draw', 'speak', 'memory', 'illustrate', 'network', 'chats', 'requests', 'body', 'modules', 'plugins'] as const;
export type ToolUse = (typeof TOOL_USES)[number];
// The uses a //@uses line may name. plugins is a RisuAI plugin's alone, read from its //@allowed-ipc lines: the words
// between plugins are Hazelle.Frame's, which no other tool has.
export const HEADER_USES = TOOL_USES.filter((use) => use !== 'plugins');
// The uses that spend on a model, which the user answers as one.
export const callsModels = (uses: readonly ToolUse[]) => uses.some((use) => use === 'model' || use === 'embed' || use === 'decide' || use === 'draw' || use === 'speak');
// composer: the field is shown in the tool's composer popover too. lines: a text field drawn as a box that many lines tall.
export type ToolField = { key: string; type: 'text' | 'number' | 'switch' | 'choice'; label: string; options?: string[]; default?: string | number | boolean; composer?: true; lines?: number };
// Risu import scan: missing lists refused/unmapped methods; hosts lists literal hosts.
// unread means API aliasing prevented an exhaustive scan.
export type RisuScan = { verdict: 'all' | 'partial' | 'unread'; missing: string[]; hosts: string[] };
// A //@tool line: a tool the chat model may call, answered by the 'tool' event. parameters: a JSON Schema object.
export type ToolFunction = { name: string; description: string; parameters: { [key: string]: Json } };
// A //@model line: a model of the plugin's own, called by its id (Chat.model) and picked by the user on the plugin's page.
export type ToolModel = { id: string; label: string };
// Older tools omit actions/inputs/composer/functions/models and declare none; risu selects the v3 adapter.
// talks: the names of the plugins a RisuAI plugin lets talk with it (its //@allowed-ipc lines; Hazelle.Frame tell).
export type ToolManifest = {
  api: 1; name: string; author: string; displayName: string; version: string; description: string; uses: ToolUse[]; page: { label: string } | null;
  menu: { id: string; label: string }[]; settings: ToolField[]; actions?: { id: string; label: string }[]; inputs?: { id: string; label: string }[]; composer?: { label: string } | null; functions?: ToolFunction[]; models?: ToolModel[]; risu?: RisuScan; talks?: string[];
};
