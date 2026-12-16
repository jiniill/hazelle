import type { Json, Settings, ToolManifest } from './manifest';

export type EventName = keyof Hazelle.Events;
// An event about the user's own change must not rewrite the story under them, nor one inside a turn or a showing. Both
// sides hold to it: the sandbox throws on such a write, and the host drops what a frame posts of one.
export const STORY_LOCKED = new Set<EventName>(['change', 'branch', 'replying', 'sending', 'requesting', 'wiring', 'calling', 'translating', 'translated', 'showing', 'tool', 'illustrating', 'writing']);
// Nothing a showing or a wiring answers is saved, so a write there would be lost; an illustrating's or a writing's
// reply is not saved yet, so a write there would have no version to stay with.
export const QUIET = new Set<EventName>(['showing', 'wiring', 'calling', 'translating', 'translated', 'illustrating', 'writing']);
export type ChatHeader = Pick<Hazelle.Chat, 'id' | 'character' | 'persona' | 'length' | 'title' | 'starred' | 'folder' | 'origin'>;
export type Message = Hazelle.Message;
// data undefined deletes; badges use message indices with null to clear.
// lore replaces chat-owned entries by name; variables writes shared bot variables, not tool state, undefined unsetting one.
export type ToolOutcome = {
  value?: Hazelle.PromptAnswer | Hazelle.RequestMessage[] | string[] | { [key: string]: Json }; writes: [string, Json | undefined][]; edits: { index: number; text: string }[]; removed: number[]; added: { role: 'user' | 'char'; text: string }[];
  data: [string, Json | undefined][]; badges: { index: number; text: string | null }[]; lore: Hazelle.LoreWrite[];
  variables: [string, string | undefined][];
};
export type Method =
  | 'chat.messages' | 'chat.greeting' | 'chat.card' | 'chat.cast' | 'chat.portraits' | 'chat.state.get' | 'chat.variables.get' | 'chat.variables.entries' | 'chat.data.get' | 'chat.data.keys' | 'chat.lorebook' | 'chat.loreFolders' | 'chat.loreFired' | 'chat.memory' | 'chat.requests' | 'chat.open' | 'chat.inlay' | 'chat.asset' | 'chat.cbs' | 'chat.setup' | 'chat.picture' | 'chat.sketch' | 'chat.send' | 'chat.rendered' | 'chat.card.edit' | 'chat.portraits.edit' | 'model' | 'translate' | 'embed' | 'decide' | 'draw' | 'speak' | 'voices' | 'fetch' | 'ask' | 'say' | 'undoable' | 'progress' | 'tokens' | 'lore'
  | 'chat.versions' | 'chat.details' | 'chat.file'
  | 'storage.get' | 'storage.set' | 'storage.delete' | 'storage.keys' | 'assets.save' | 'assets.read' | 'settings' | 'settings.set' | 'account' | 'chats' | 'read' | 'modules' | 'libraryModules' | 'module.save' | 'module.always' | 'post' | 'page.close' | 'frame.chat' | 'frame.inlay' | 'frame.inlayPermission' | 'frame.show' | 'frame.hide' | 'frame.menu' | 'frame.actions' | 'frame.functions' | 'frame.tell' | 'frame.missing' | 'frame.blocked' | 'frame.layer' | 'frame.missed' | 'frame.rendered' | 'frame.composer' | 'frame.place' | 'frame.room' | 'frame.look';
// A method as a plugin's code names it (hazelle.d.ts), for a test run's record of its calls; the arguments stay as sent.
const ON_CHAT = new Set<string>(['model', 'translate', 'embed', 'decide', 'draw', 'speak', 'voices', 'fetch', 'ask', 'say', 'undoable', 'progress', 'tokens', 'lore'] satisfies Method[]);
const RENAMED: Partial<Record<string, string>> = { 'chat.card.edit': 'chat.editCard', 'chat.portraits.edit': 'chat.editPortraits', 'settings.set': 'hazelle.setSetting', 'module.save': 'hazelle.saveModule', 'module.always': 'hazelle.setModuleAlways' } satisfies Partial<Record<Method, string>>;
export const called = (method: string) => RENAMED[method] ?? (method.startsWith('chat.') ? method : ON_CHAT.has(method) ? `chat.${method}` : `hazelle.${method}`);
// Distinct compatibility issues per plugin in one session. A repeated blocked resource must not fill the port or log.
export const TOOL_ISSUES = 24;
export const deviceMethod = (method: unknown): method is Hazelle.DeviceMethod => method === 'PUT' || method === 'PATCH' || method === 'DELETE';
export const LOG_LEVELS = ['log', 'info', 'warn', 'error', 'debug'] as const;
export type Role = 'background' | 'page' | 'frame';
export type Down =
  // console: a test run, whose console output is sent up as log.
  | { kind: 'load'; api: 1; role: Role; code: string; manifest: ToolManifest; settings: Settings; chat: ChatHeader | null; theme: 'dark' | 'light'; colors?: Hazelle.Colors; console?: true }
  | { kind: 'event'; id: number; event: EventName; chat: ChatHeader | null; reply?: Hazelle.Replied; writing?: Hazelle.Writing; turn?: Hazelle.Turn; turning?: Hazelle.Turning & { message?: Hazelle.At; round?: number }; change?: Hazelle.Change; from?: Hazelle.Branched; item?: string; message?: Hazelle.At; ask?: Hazelle.Illustrate | Hazelle.Illustrating; text?: string; messages?: Hazelle.RequestMessage[]; role?: 'main' | 'aux'; shown?: Hazelle.Shown[]; name?: string; args?: { [key: string]: Hazelle.Json }; body?: { [key: string]: Hazelle.Json }; wire?: Hazelle.Wire }
  | { kind: 'answer'; call: number; ok: boolean; value: unknown }
  // More of a model call's reply, ahead of its answer: the reply so far is its first from characters, then text.
  | { kind: 'part'; call: number; from: number; text: string }
  // The 되돌리기 of the notice a chat.undoable call offered under that key was pressed.
  | { kind: 'undo'; key: number }
  | { kind: 'storage'; keys: string[] }
  | { kind: 'message'; data: Json }
  | { kind: 'settings'; values: Settings }
  | { kind: 'open' }
  | { kind: 'layer'; on: boolean; theme: 'dark' | 'light' }
  | { kind: 'press'; press: Hazelle.LayerPress }
  // The screen of a chat whose rows the frame read (frame.rendered) drew them anew, or left.
  | { kind: 'redrawn' }
  // Where the frame's rooms under the chat's messages are drawn now (frame.room).
  | { kind: 'roomed'; rooms: { row: string | null; box: Hazelle.LayerBox }[] }
  // Another frame tool's word to this one (frame.tell), by its sender's name.
  | { kind: 'heard'; from: string; channel: string; data: Json }
  | { kind: 'ping' };
export type Up =
  | { kind: 'loaded'; listens: EventName[] }
  // line: in the file, when the error's stack names it.
  | { kind: 'load-failed'; message: string; line?: number }
  | { kind: 'done'; id: number; outcome: ToolOutcome }
  | { kind: 'failed'; id: number; message: string; line?: number }
  | { kind: 'call'; call: number; event?: number; method: Method; args: unknown[] }
  | { kind: 'cancel'; call: number }
  | { kind: 'log'; level: (typeof LOG_LEVELS)[number]; text: string }
  | { kind: 'pong' };

export type Port = Pick<MessagePort, 'onmessage' | 'postMessage' | 'start' | 'close'>;
