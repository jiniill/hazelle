import type { EmbedPurpose, Source } from '../connectors/types';
import type { HttpRequest } from '../contracts/http';
import type { Shape } from '../model/illustration';
import type { Lore, PackOwner } from '../model/library';
import type { Trigger } from './import/types';

export type ScriptUnit = Trigger & { owner: PackOwner };
export type ModelRefusal = Hazelle.ModelRefusal;
// sources: the pages a reply that searched the web cites.
export type ModelResult = { success: true; result: string; sources?: Source[] } | { success: false; result: string; reason: ModelRefusal | 'no-vision' | 'no-search' };

export type EmbedResult = Hazelle.EmbedAnswer;
export type DecideResult = Hazelle.DecideAnswer;
export type DrawResult = Hazelle.DrawAnswer;
export type SpeakResult = Hazelle.SpeakAnswer;

export type Question = Hazelle.Question;
export type ModelMessage = Hazelle.ModelMessage;

// What a script reaches outside its run, each of which may take as long as the user or a provider does.
export type Host = {
  say(kind: 'normal' | 'error', text: string, from: PackOwner): void;
  // input: the text typed; confirm: 'yes'; select: the option's index. null: dismissed.
  ask(question: Question, from: PackOwner, signal?: AbortSignal): Promise<string | null>;
  model(role: 'main' | 'aux', messages: ModelMessage[], spender: PackOwner, signal?: AbortSignal): Promise<ModelResult>;
  // With the account's 임베딩 모델, under the same answer as model.
  embed(texts: string[], as: EmbedPurpose | null, spender: PackOwner, signal?: AbortSignal): Promise<EmbedResult>;
  tokens(text: string): Promise<number>;
  // The lorebook entries a prompt built now would hold, each as sent, while their tokens fit within the model's
  // context less reserve; all of them when reserve is no number, as Risu's sum then never passes its limit.
  lore(reserve: number | null): Promise<{ role: 'system' | 'user' | 'assistant'; text: string }[]>;
  // Saves html as the chat's character's background (Risu's backgroundHTML), under the character's one answer; false
  // when refused or not saved.
  background(html: string, from: PackOwner, signal?: AbortSignal): Promise<boolean>;
};
// A tool reaches the network too, which Lua never does, and says what it is doing to whoever waits on its run.
// A notice's 되돌리기 as its sayer holds it. gone: aborted once nothing could run it, which withdraws the notice.
export type Undo = { run(): void; gone: AbortSignal };

// paragraph null: the last.
export type SketchPlace = { slot: string; paragraph: number | null; shape: Shape };

export type ToolReach = Omit<Host, 'model'> & {
  // false: past the cap on them, and nothing was offered.
  undoable(text: string, from: PackOwner, undo: Undo): boolean;
  // role: one of its own models too (//@model), by id. onText: told the reply so far, whole, each time it changes.
  // search: the call goes with the provider's own web search, as a chat's 웹 검색 sends its turns.
  model(role: string, messages: Hazelle.AskedMessage[], spender: PackOwner, signal?: AbortSignal, onText?: (text: string) => void, search?: boolean): Promise<ModelResult>;
  progress(text: string): void;
  // The app's 그리는 중 on the message a 삽화 run of the holder is for (Hazelle.Chat.sketch); what refused it, else null.
  sketch(at: Pick<Hazelle.At, 'id' | 'version'>, place: SketchPlace): 'not-illustrating' | 'no-paragraph' | null;
  // By the chat's 번역, under the same answer as model. language: null for the one its replies are translated into.
  translate(text: string, language: string | null, spender: PackOwner, signal?: AbortSignal, onText?: (text: string) => void): Promise<ModelResult>;
  // With the account's 판단 모델, under the same answer as model.
  decide(input: string, questions: Record<string, Hazelle.DecideQuestion>, spender: PackOwner, signal?: AbortSignal): Promise<DecideResult>;
  // With the chat's image model, under the same answer as model.
  draw(picture: Hazelle.DrawRequest, spender: PackOwner, signal?: AbortSignal): Promise<DrawResult>;
  // With the chat's 음성 모델 and voices, under the same answer as model.
  speak(text: string, spender: PackOwner, signal?: AbortSignal): Promise<SpeakResult>;
  // Through the relay, under module's one answer for the network; the upstream's answer whatever its status.
  fetch(request: HttpRequest, module: string, signal?: AbortSignal): Promise<FetchResult>;
  // Whether module's tool may read the account's chats past this one or the chat's model calls, or make modules of its
  // own, under its module's one answer for each.
  granted(use: 'chats' | 'requests' | 'modules' | 'plugins', module: string, signal?: AbortSignal): Promise<boolean>;
};
export type FetchResult = { ok: true; response: Response } | { ok: false; reason: Exclude<Hazelle.FetchRefusal, 'not-declared'>; code?: string };

export type EditStage = 'editInput' | 'editOutput' | 'editRequest';
export type ToolEvent =
  | { kind: 'reply'; reply: Hazelle.At }
  | { kind: 'opened' }
  | { kind: 'writing'; writing: Hazelle.Writing }
  | { kind: 'replying' | 'sending'; text: string }
  | { kind: 'requesting'; messages: Hazelle.RequestMessage[] }
  | { kind: 'wiring'; body: { [key: string]: Hazelle.Json }; wire: Hazelle.Wire }
  | { kind: 'calling'; role: 'main' | 'aux'; messages: ModelMessage[] }
  | { kind: 'showing'; shown: Hazelle.Shown[] }
  | { kind: 'prompt'; turn: Hazelle.Turn }
  | { kind: 'change'; change: Hazelle.Change }
  | { kind: 'branch'; from: Hazelle.Branched }
  | { kind: 'menu'; item: string }
  | { kind: 'action'; item: string; message: Hazelle.At }
  | { kind: 'illustrate'; ask: Hazelle.Illustrate }
  | { kind: 'illustrating'; ask: Hazelle.Illustrating }
  // A //@input item pressed in the composer, not Lua's input, which a send is.
  | { kind: 'input'; item: string; text: string }
  // The chat model called one of the file's //@tool tools; args: its arguments, read as a JSON object.
  | { kind: 'tool'; name: string; args: { [key: string]: Hazelle.Json } };
// A //@tool tool's name on the wire: its plugin's place among the turn's plugins with tools, then its own name, so two
// plugins' tools never share one name. toolShown reads the name back for the reply's line.
export const toolWire = (plugin: number, name: string) => `p${plugin + 1}_${name}`;
export const toolShown = (wire: string) => wire.replace(/^p\d+_/, '');

export type Event =
  | ToolEvent
  | { kind: 'input' | 'start' | 'output' }
  | { kind: 'button'; data: string }
  // A <form risu-form> submitted: onFormSubmit's, with Risu's arguments (name, then the fields as JSON under data).
  | { kind: 'form'; name: string; fields: Record<string, string | string[]> }
  // risu-trigger runs Lua globals and block triggers by name regardless of event; id is risu-id or empty.
  | { kind: 'call'; name: string; id: string }
  | { kind: 'edit'; stage: EditStage; value: unknown; meta: Record<string, unknown> };

// An event the user's own press raised (a menu's item, a message's, the composer's, a bot's button or form), whose words
// answer that press; any other comes of itself, with a reply or a screen.
export const pressed = (event: Event): boolean =>
  event.kind === 'menu' || event.kind === 'action' || event.kind === 'button' || event.kind === 'form' || event.kind === 'call' || (event.kind === 'input' && 'item' in event);

// Every Lua script hears every event and answers what it holds a function for; a block trigger runs for its own
// event, and for a call by its name whatever its event.
export const listens = (trigger: { kind: 'lua' } | Pick<Extract<ScriptUnit, { kind: 'blocks' }>, 'kind' | 'name' | 'on'>, event: Event) =>
  trigger.kind === 'lua' || (event.kind === 'call' ? trigger.name === event.name : (event.kind === 'start' || event.kind === 'input' || event.kind === 'output') && trigger.on === event.kind);

// runaway: the CBS the script evaluated ran away (cbs/evaluate Runaway), which the app words as its other runaway
// notices; the message is only what the script itself sees.
export type Failure = { message: string } | { runaway: true };
export type ScriptError = { script: string; from: PackOwner } & Failure;

// Snapshot indices identify messages. handled means a listener/trigger existed; missing names unsupported calls.
// lore replaces chat-local entries by name.
export type Outcome = {
  value: unknown;
  stop: boolean;
  handled: boolean;
  writes: [string, string][];
  edits: { index: number; text: string }[];
  removed: number[];
  // before: the snapshot index of the message it goes ahead of (insertChat); null after the last.
  added: { role: 'user' | 'char'; text: string; before: number | null }[];
  reload: boolean;
  lore: Omit<Lore, 'folder'>[];
  errors: ScriptError[];
  missing: string[];
};

export const UNSET = 'null';
