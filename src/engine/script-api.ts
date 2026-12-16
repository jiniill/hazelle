import type { EmbedPurpose, Source, Voice } from '../connectors/types';
import type { HttpRequest } from '../contracts/http';
import type { Receipt } from '../model/chat';
import type { Shape } from '../model/illustration';
import type { Lore, PackOwner } from '../model/library';
import type { SpeechPart } from '../model/speech';
import type { Trigger } from './import/types';
import type { Fired } from './lorebook/activate';

export type ScriptUnit = Trigger & { owner: PackOwner };
export type ModelRefusal = Hazelle.ModelRefusal;
// sources: the pages a reply that searched the web cites. code: with failed, why the app or the model's connection
// refused it, as the app names it; with unsupported, the setting refused.
export type ModelResult = { success: true; result: string; sources?: Source[] } | { success: false; result: string; reason: ModelRefusal | 'no-vision' | 'no-search' | 'unsupported' | 'too-large'; code?: string };
// A tool's call is told the call that answered it.
export type CalledResult = Exclude<ModelResult, { success: true }> | (Extract<ModelResult, { success: true }> & { receipt: Receipt });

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

export type ToolRequest = Omit<HttpRequest, 'method'> & { method: HttpRequest['method'] | Hazelle.DeviceMethod };
export type ToolReach = Omit<Host, 'model'> & {
  // false: past the cap on them, and nothing was offered.
  undoable(text: string, from: PackOwner, undo: Undo): boolean;
  // role: one of its own models too (//@model), by id. onText: told the reply so far, whole, each time it changes.
  // search: the call goes with the provider's own web search, as a chat's 웹 검색 sends its turns. settings: laid over
  // the model's 설정 묶음 for this call.
  model(role: string, messages: Hazelle.AskedMessage[], spender: PackOwner, signal?: AbortSignal, onText?: (text: string) => void, search?: boolean, settings?: Hazelle.ModelSettings): Promise<CalledResult>;
  progress(text: string): void;
  // The app's 그리는 중 on the message a 삽화 run of the holder is for (Hazelle.Chat.sketch); what refused it, else null.
  sketch(at: Pick<Hazelle.At, 'id' | 'version'>, place: SketchPlace): 'not-illustrating' | 'no-paragraph' | null;
  // The entries the chat's lorebooks fire for a prompt built now, as lore places them.
  loreFired(): Promise<Fired[]>;
  // By the chat's 번역, under the same answer as model. language: null for the one its replies are translated into.
  // role: a model's role as model takes it, in place of the 번역 모델; null for the 번역 모델.
  translate(text: string, language: string | null, spender: PackOwner, signal?: AbortSignal, onText?: (text: string) => void, role?: string | null): Promise<CalledResult>;
  // With the account's 판단 모델, under the same answer as model. role: one of its own decision models (//@decide-model).
  decide(input: string, questions: Record<string, Hazelle.DecideQuestion>, spender: PackOwner, signal?: AbortSignal, role?: string | null): Promise<DecideResult>;
  // With the chat's image model, under the same answer as model. role: one of its own image models (//@image-model).
  draw(picture: Hazelle.DrawRequest, spender: PackOwner, signal?: AbortSignal, role?: string | null): Promise<DrawResult>;
  // With the chat's 음성 모델 and voices, under the same answer as model; asked: what of it the tool asked otherwise.
  speak(text: string, spender: PackOwner, signal?: AbortSignal, asked?: SpeakAsked): Promise<SpeakResult>;
  // The voices of the chat's 음성 모델's connection, under the same answer as model.
  voices(spender: PackOwner, signal?: AbortSignal): Promise<VoicesResult>;
  // Through the relay, under module's one answer for the network; the upstream's answer whatever its status.
  fetch(request: ToolRequest, module: string, signal?: AbortSignal, frameFile?: string): Promise<FetchResult>;
  // Whether module's tool may read the account's chats past this one or the chat's model calls, or make modules of its
  // own, under its module's one answer for each.
  granted(use: 'chats' | 'requests' | 'modules' | 'plugins' | 'inlay', module: string, signal?: AbortSignal): Promise<boolean>;
};
// parts: 읽을 부분; into: 읽는 언어; voice: the id of one of voices' in place of the 목소리.
export type SpeakAsked = { parts?: SpeechPart[]; into?: string; voice?: string };
export type VoicesResult = { ok: true; voices: Voice[] } | { ok: false; reason: Exclude<ModelRefusal, 'not-declared' | 'flood'>; code?: string };
export type FetchResult = { ok: true; response: Response } | { ok: false; reason: Exclude<Hazelle.FetchRefusal, 'not-declared'>; code?: string; location?: string };

// Kept only for this page's inspection. Never include a request path, query, body or provider error.
export type ToolIssue = {
  resource: 'script' | 'image' | 'font' | 'style' | 'media' | 'worker' | 'frame' | 'connection' | 'request' | 'storage';
  host: string;
  method?: ToolRequest['method'];
  reason: 'network' | 'undeclared' | 'reload' | 'unsupported' | 'inline' | 'https' | 'private' | 'redirect' | 'local' | 'local-method' | 'local-upgrade' | 'local-failed' | 'offline' | 'quota' | 'storage' | 'failed';
};

export type EditStage = 'editInput' | 'editOutput' | 'editRequest';
export type ToolEvent =
  | { kind: 'reply'; reply: Hazelle.Replied }
  | { kind: 'opened' }
  | { kind: 'writing'; writing: Hazelle.Writing }
  | { kind: 'replying'; text: string; turn: Hazelle.Turning }
  | { kind: 'sending'; text: string; turn: Hazelle.Turning & { message: Hazelle.At } }
  | { kind: 'requesting'; messages: Hazelle.RequestMessage[]; turn: Hazelle.Turning }
  | { kind: 'wiring'; body: { [key: string]: Hazelle.Json }; wire: Hazelle.Wire }
  | { kind: 'translating'; pair: string; messages: ModelMessage[] }
  | { kind: 'translated'; pair: string; text: string }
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
  | { kind: 'tool'; name: string; args: { [key: string]: Hazelle.Json }; turn: Hazelle.Turning & { round: number } };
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
// lore replaces chat-local entries by name; folder: the name of the folder to put one in, made where the lorebook has
// none by it, null in none; absent leaves one written over in its own.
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
  lore: (Omit<Lore, 'folder'> & { folder?: string | null })[];
  errors: ScriptError[];
  missing: string[];
};

export const UNSET = 'null';
