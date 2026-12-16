import type { ToolIssue } from '../../engine/script-api';
import type { Chat } from '../../model/chat';
import type { ToolFunction, ToolManifest } from '../../tool-api/manifest';
import type { EventName } from '../../tool-api/protocol';

export type ToolMenu = { module: string; manifest: ToolManifest };
export type ToolPage = { window: Window; chat: string | null; theme: 'dark' | 'light'; colors: Hazelle.Colors; close: () => void };
export type MenuItem = { id: string; label: string };
// Where a frame tool's document is shown (a tool page or a chat's tool panel): place puts the frame over it, null
// takes it away; close ends the page around it. look: the mode and colours worn there now.
export type ToolSlot = { chat: string | null; place(frame: HTMLIFrameElement | null): void; close(): void; look(): Hazelle.Look };
// Where a frame tool's layer is drawn, over the open chat (design §6.10).
// - draw lays the frame there, seen on its boxes alone; null takes it away.
// - missed is the frame's word that a pointer is on nothing of its own. It says no more than that: where is the
//   app's to know.
export type LayerRegion = { takes: Hazelle.LayerBox[]; shows: Hazelle.LayerBox[] };
export type ToolLayer = { chat: string; theme: 'dark' | 'light'; colors(): Hazelle.Colors; draw(frame: HTMLIFrameElement | null, region: LayerRegion): void; missed(what: Hazelle.LayerMiss): void };
// taken: the screen took the frame's pointer input back after letting go of it, which the frame is told. pressed: a
// press on the chat's messages, which the frame is told of too (Hazelle.Frame pressed). roomed: where the screen draws
// the tool's rooms now, each under its message by id, which the frame is told by its own row names (Hazelle.Frame
// roomed).
export type LaidLayer = { taken(): void; pressed(press: Hazelle.LayerPress): void; roomed(rooms: { message: string; box: Hazelle.LayerBox }[]): void; close(): void };
// Each running frame tool: its ⋯ items, its message actions, the chat it runs for, and whether it asks to be shown with
// no slot to show it. page: a page tool instead, whose background asks for its page in that chat; it lays no layer.
export type ToolShown = { menu: MenuItem[]; actions: MenuItem[]; chat: string | null; asking: boolean; page?: true };
export type ToolFrames = ReadonlyMap<string, ToolShown>;
// By module, the rooms a frame tool keeps under its chat's messages (Hazelle.Frame room): each message's id, the
// greeting's too, with the height asked.
export type ToolRooms = ReadonlyMap<string, { chat: string; rows: ReadonlyMap<string, number> }>;
// By module, the hosts its tool's fetches went to in this page session and how many times; nothing they sent is kept.
export type ToolHosts = ReadonlyMap<string, ReadonlyMap<string, number>>;
export type ToolIssues = ReadonlyMap<string, readonly ToolIssue[]>;
export type Tools = {
  warm(chat: string): Promise<void>;
  menus(chat: string): ToolMenu[];
  // A new chat's, from its settings before its first save.
  menusOf(chat: Chat): ToolMenu[];
  // Runs a new chat's tools before its first save, until the call it answers; its presses save it first (useChat).
  draft(chat: string, value: Chat): () => void;
  // A tool's ⋯ items: its header's, or for a frame tool what its frame registered while it runs.
  items(module: string): MenuItem[];
  // Its items in a message's ⋯, from the same source as items.
  actions(module: string): MenuItem[];
  // Its tools for the chat model, from the same source as items.
  functions(module: string): ToolFunction[];
  // Whether the module's running tool listens for event; null until it has loaded.
  hears(module: string, event: EventName): boolean | null;
  page(module: string, page: ToolPage): () => void;
  attach(module: string, slot: ToolSlot): () => void;
  layer(module: string, layer: ToolLayer): LaidLayer;
  subscribe(listener: () => void): () => void;
  frames(): ToolFrames;
  rooms(): ToolRooms;
  hosts(): ToolHosts;
  issues(): ToolIssues;
};
