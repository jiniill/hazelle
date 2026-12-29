import { splitThoughts, thoughtRuns } from '../connectors/thoughts';
import type { ConversationPrompt, TextBlock } from '../model/prompt';
import { unescapeCbs } from './cbs/escape';
import { previousMessages } from './cbs/history';
import { evaluate, Runaway, type CbsContext } from './cbs/evaluate';
import type { HistoryMessage } from './history';
import type { Card, Pack } from './import/types';
import type { LoreEntries, LoreScan } from './lorebook/activate';
import { progressed } from './progress';
import { Scripts, type Box } from './regex/scripts';
import type { TextFile } from '../model/library';
import type { StatusDefinition, StatusState } from '../model/status';
import { assetsOf, placeInlays, placeTextFiles } from './assets';

export type Stage = 'display' | 'prompt';

export type ChatScope = {
  card: Card | null;
  // 등장인물 (design §6.9), live ones only, in the order added.
  cast: { id: string; card: Card }[];
  // In order: the card's own first, so a script's place in the card's regex is its place among all the packs'.
  packs: Pack[];
  // Each null when the chat's is gone: the display still renders, and a turn stops before sending.
  persona: CbsContext['persona'];
  prompt: ConversationPrompt | null;
  // model/chat keepsPromptOut: the request takes engine/pipeline UTILITY's blocks in place of the prompt's.
  promptOut: boolean;
  // 추론을 본문에 표시 (model/library keepThoughts).
  keepsThoughts?: boolean;
  // The chat's own 작가의 노트; null follows the prompt's.
  note: string | null;
  lore: (LoreEntries[number] & { parent: string | null })[];
  // The lorebook folders' names by the id of the pack or 등장인물 that holds them, for those that have any: block
  // triggers number a lorebook's entries with its folders first, as Risu's list holds them when they lead it.
  loreFolders: Record<string, string[]>;
  loreScan: LoreScan;
  // Oldest first, each as its shown version.
  messages: HistoryMessage[];
  // The chat's own starting variables, over the card's defaults.
  variables: [string, string][];
  // What the chat's prompt and packs declare its state to hold, and the state after the messages (design §6.1).
  status: { definitions: StatusDefinition[]; state: StatusState };
  // The variables the bot's Lua wrote for the reply being made, which stand after the last message.
  pending?: [string, string][];
  greeting: CbsContext['greeting'];
  // The declared toggles' values, the one table a turn, the display and the bot's Lua globals read; a key nothing
  // declares reads null.
  toggles: ReadonlyMap<string, string | null>;
  model: CbsContext['model'];
  axModel: CbsContext['axModel'];
  clock: CbsContext['clock'];
  assets: CbsContext['assets'];
  // The chat's own pictures (model/library Inlay), each named by its tag's id exactly; never one of assets.
  inlays: readonly { id: string; name: string; type: string; attached?: true }[];
  // The chat's own text files (model/library TextFile), each named by its tag's name exactly.
  textfiles: readonly TextFile[];
  modules: CbsContext['modules'];
  faces: CbsContext['faces'];
  // The window the chat is shown in, which only the display reads; null in a turn and in a chat's preview.
  screen: CbsContext['screen'];
  // The character and the chat, which pick and rollp seed with a message count.
  pick: string;
};

// What crosses to a worker beside the messages, which travel as a tail (history-delta).
export type ChatBasis = Omit<ChatScope, 'messages'>;

// The bot's Lua editDisplay pass over the display, when its card listens for one (design §6.8): what a version's text
// became, as far as the pass has run. fresh: it was run on this text at this state; otherwise it is the last one made,
// shown until the new one lands. null: never run, and the message shows nothing until it is. wrote: what the pass
// wrote, which the message's own display stage reads over the state as of it, as Risu's CBS reads its Lua's writes.
// translated: the pass is over the version's translation, a pass of its own beside its text's.
export type LuaDisplay = (version: string, text: string, stamp: string, translated: boolean) => { text: string; wrote: [string, string][]; fresh: boolean } | null;

// A version's translation as the reader reads it. passed: it went through the display stage (Translation of).
export type Translated = { text: string; boxes: Box[]; passed: boolean };

export const authorNote = (note: string | null, prompt: ConversationPrompt | null) => note ?? prompt?.authorNote ?? '';
const marked = (prompt: ConversationPrompt, mark: 'main' | 'globalNote') => prompt.blocks.find((block): block is TextBlock => block.kind === 'text' && block.mark === mark)?.text ?? '';

// toggles: the bot's Lua reads them from its globals as they stand mid-run.
export function contexts(scope: Omit<ChatScope, 'toggles' | 'cast' | 'status'> & { toggles: Pick<ChatScope['toggles'], 'get'> }, stage: Stage, language: string | null, triggerId: string, unfound: CbsContext['unfound'], sized: CbsContext['sized']): (source: CbsContext['source'], variables: Map<string, string>) => CbsContext {
  const { card, persona, prompt, note, messages, greeting, toggles, model, axModel, clock, assets, modules, faces, screen, pick } = scope;
  const fixed = {
    stage,
    card,
    persona,
    prompt: prompt && { main: marked(prompt, 'main'), globalNote: marked(prompt, 'globalNote'), authorNote: authorNote(note, prompt) },
    lore: scope.lore.map(({ value }) => value),
    messages,
    previous: previousMessages(messages),
    greeting,
    toggle: (key: string) => toggles.get(key) ?? null,
    model,
    axModel,
    triggerId,
    screen: stage === 'display' ? screen : null,
    sized,
    clock,
    language,
    assets: assetsOf(assets),
    unfound,
    // Each text of a request collects its own (pipeline lay).
    problems: null,
    modules,
    faces,
    defaults: defaultVariables(scope),
  };
  return (source, variables) => ({ ...fixed, source, variables, pickSeed: `${pick}:${'message' in source ? source.message : messages.length}` });
}

// The card's defaults over the prompt's, as Risu reads its preset's templateDefaultVariables after the card's; a later
// pair of one name wins.
export const defaultVariables = (scope: Pick<ChatScope, 'prompt' | 'card'>): [string, string][] => [...(scope.prompt?.variables ?? []), ...(scope.card?.variables ?? [])];

// Only the input/output pass writes to the chat's variables. Lua and readers of those variables can stop there:
// process and display work on a copy and their text is not part of the replay.
export type Replay = { staged: string[]; wrote: [string, string][][]; variables: Map<string, string> };

// take indexes pack regex for status-box extraction; drawn/boxes are per-message display results.
// translated: each message's translation as shown, for the display stage only; null without one.
// staged is post-input/output text for Lua; wrote holds that stage's CBS writes; missed lists stale Lua editDisplay passes.
// unfound includes finish's missing assets, null outside display. A runaway stage keeps its input with literal tags;
// stopped is null when none ran away.
type Rendered = Replay & { texts: string[]; translated: (Translated | null)[]; start: [string, string][]; drawn: number[][]; boxes: Box[][]; missed: Missed[]; unfound: Set<string> | null; sized: CbsContext['sized']; stopped: Runaway | null; finish: ((index: number, text: string, wrote: [string, string][]) => ReturnType<typeof renderStage>) | null; failures: Record<'input' | 'display' | 'translated', Map<number, Runaway>>; scripts: Scripts };

export function renderChat(mode: 'replay', scope: ChatScope): Replay;
export function renderChat(mode: Stage, scope: ChatScope, take?: ReadonlySet<number>, lua?: LuaDisplay, trace?: VariableTrace): Rendered;
export function renderChat(
  mode: Stage | 'replay',
  scope: ChatScope,
  take: ReadonlySet<number> = new Set(),
  lua?: LuaDisplay,
  trace?: VariableTrace,
): Replay | Rendered {
  const stage = mode === 'replay' ? 'prompt' : mode;
  const unfound = stage === 'display' ? new Set<string>() : null;
  const sized = stage === 'display' ? { read: false } : null;
  const context = contexts(scope, stage, null, '', unfound, sized);
  const scripts = new Scripts(scope.packs.flatMap(({ regex }) => regex), scope.messages);
  const start: [string, string][] = [...defaultVariables(scope), ...scope.variables];
  const variables = trace ? new Traced(trace) : new Logged();
  if (lua) variables.changed = new Set();
  // Through set, so the stamp tells one start from another; then cleared, since a pass begins from start.
  trace?.at({ kind: 'prompt' });
  for (const [name, value] of scope.prompt?.variables ?? []) variables.set(name, value);
  trace?.at({ kind: 'card' });
  for (const [name, value] of scope.card?.variables ?? []) variables.set(name, value);
  trace?.at({ kind: 'chat' });
  for (const [name, value] of scope.variables) variables.set(name, value);
  variables.changed?.clear();
  const states = lua ? new VariableTimeline(start) : null;
  variables.record = states;
  const failures = { input: new Map<number, Runaway>(), display: new Map<number, Runaway>(), translated: new Map<number, Runaway>() };
  const first = scope.greeting === null ? 0 : 1;
  // Once a reply stands, the greeting's buttons write to the last message (runtime/scripts/effects onLast), so the greeting
  // is read again below with the chat's current variables, as Risu reads it (ruled 2026-10-14).
  const later = first === 1 && scope.messages.length > 1;
  const missed: Missed[] = [];
  const wrote: [string, string][][] = [];
  const drawn: number[][] = [];
  const boxes: Box[][] = [];
  const translated: (Translated | null)[] = [];
  const past: string[] = [];
  let stopped: Runaway | null = null;
  // What the stage's CBS wrote before the stop stays written.
  const guarded = <T>(index: number, run: () => T, unrun: T): T => {
    try {
      return run();
    } catch (error) {
      if (!(error instanceof Runaway)) throw error;
      stopped ??= error;
      failures.input.set(index, error);
      return unrun;
    }
  };
  const shownAt = (index: number, place: number, version: string, replayed: string, stamp: string, translation = false) => {
    let edited = replayed;
    let wrote: [string, string][] | undefined;
    if (lua) {
      const held = lua(version, replayed, stamp, translation);
      if (!held?.fresh) {
        missed.push({ index: place, version, text: replayed, stamp, variables: [...variables.changed!].map((name) => [name, variables.get(name)!]), ...(translation && { translated: true }) });
        variables.changed!.clear();
      }
      edited = held?.text ?? '';
      wrote = held?.wrote;
    }
    const shown = renderStage(stage, scripts, context, scope, index, edited, variables, take, wrote);
    if (shown.stopped) { stopped ??= shown.stopped; failures[translation ? 'translated' : 'display'].set(index, shown.stopped); }
    return shown;
  };
  // Risu's edittrans: the translation-stage scripts over a translation each time it is shown, with no CBS, as Risu runs
  // them (applyEdittransRegex); the stored translation stays as the model wrote it (design §6.3). One of the source
  // then takes the message's own display stage, with the state as of the message; one of the displayed text never does,
  // or its scripts would run twice.
  const translatedAt = (index: number, place: number, version: string, stamp: string): Translated | null => {
    const translation = stage === 'display' ? scope.messages[index]!.translation : undefined;
    if (!translation) return null;
    const text = scripts.apply('translation', translation.text, { index: -1, cbs: (each) => each }).text;
    if (translation.of !== 'source') return { text, boxes: [], passed: false };
    const shown = shownAt(index, place, version, text, stamp, true);
    return { text: shown.text, boxes: shown.boxes, passed: true };
  };
  const texts: string[] = [];
  scope.messages.forEach(({ id, message, role, text, staged, before = [], after = [], byHand = [] }, index) => {
    states?.begin();
    progressed('message', index, null, text.length);
    const cbs = (read: Map<string, string>) => (part: string) => evaluate(part, context({ message: index }, read));
    // Neither the user nor the model wrote the greeting, so it skips their stages, as does a text already past them; its
    // CBS still writes. Risu reads a greeting afresh with the chat's state, so it reads what its buttons wrote: a bot's
    // opening picker shows the opening picked. Those writes still stand after its own.
    const greeting = index === 0 && scope.greeting !== null;
    const written = !(greeting || staged);
    trace?.at({ kind: 'script', version: id, message, index, phase: 'before' });
    for (const [name, value] of before) variables.set(name, value);
    const kept = () => {
      trace?.at({ kind: 'script', version: id, message, index, phase: 'after' });
      for (const [name, value] of after) variables.set(name, value);
      trace?.at({ kind: 'hand', version: id, message, index });
      for (const [name, value] of byHand) variables.set(name, value);
    };
    if (greeting) kept();
    trace?.at({ kind: 'cbs', version: id, message, index, stage: greeting ? 'greeting' : staged ? 'staged' : role === 'user' ? 'input' : 'output' });
    variables.log = [];
    const replayed = guarded(index, () => written ? scripts.apply(role === 'user' ? 'input' : 'output', text, { index, cbs: cbs(variables) }).text : cbs(variables)(text), text);
    wrote.push(variables.log);
    variables.log = null;
    kept();
    past.push(unescapeCbs(replayed));
    if (mode === 'replay') return;
    if (greeting && later) { drawn.push([]); boxes.push([]); translated.push(null); texts.push(replayed); return; }
    // A pass is made again when its message's place or the state as of it changes, and for the last LATEST
    // messages when the chat grows or shrinks, which is when Risu draws them again: bots draw their status on the
    // last message and take it off the one before. Older messages keep their pass until reloadDisplay.
    const place = index - first;
    const length = scope.messages.length - first;
    const stamp = `${place}/${place >= length - LATEST ? length : ''}/${variables.stamp}`;
    const shown = shownAt(index, place, id, replayed, stamp);
    drawn.push(shown.drawn);
    boxes.push(shown.boxes);
    translated.push(translatedAt(index, place, id, stamp));
    texts.push(shown.text);
  });
  variables.record = null;
  trace?.at({ kind: 'pending' });
  for (const [name, value] of scope.pending ?? []) variables.set(name, value);
  if (mode === 'replay') return { staged: past, wrote, variables };
  if (later) {
    // Its own writes stood in order above; this reading's are dropped.
    const { id, text } = scope.messages[0]!;
    const replayed = guarded(0, () => evaluate(text, context({ message: 0 }, new Map(variables))), text);
    // The greeting shows the current state, so it is passed again whenever the chat grows or shrinks, as the last
    // LATEST messages are.
    const stamp = `-1/${scope.messages.length - first}/${variables.stamp}`;
    const shown = shownAt(0, -1, id, replayed, stamp);
    texts[0] = shown.text;
    drawn[0] = shown.drawn;
    boxes[0] = shown.boxes;
    translated[0] = translatedAt(0, -1, id, stamp);
  }
  return { texts, translated, staged: past, wrote, start, variables, drawn, boxes, missed, unfound, sized, stopped, finish: states ? (index, text, wrote) => renderStage(stage, scripts, context, scope, index, text, index === 0 && later ? variables : states.at(index), take, wrote) : null, failures, scripts };
}

function renderStage(stage: Stage, scripts: Scripts, context: ReturnType<typeof contexts>, { inlays, textfiles, messages, keepsThoughts }: Pick<ChatScope, 'inlays' | 'textfiles' | 'messages' | 'keepsThoughts'>, index: number, text: string, variables: ReadonlyMap<string, string>, take: ReadonlySet<number>, wrote: [string, string][] = []) {
  progressed('show', index, null, text.length);
  const read = new Map(variables);
  for (const [name, value] of wrote) read.set(name, value);
  let stopped: Runaway | null = null;
  let result: { text: string; drawn: number[]; boxes: Box[] };
  try {
    result = scripts.apply(stage === 'prompt' ? 'process' : 'display', text, { index, take, cbs: (part) => evaluate(part, context({ message: index }, read)) });
  } catch (error) {
    if (!(error instanceof Runaway)) throw error;
    stopped = error;
    result = { text, drawn: [], boxes: [] };
  }
  progressed('finish', index, null, result.text.length, stage === 'prompt' ? 'process' : 'display');
  // Before unescapeCbs, so an escaped tag stays text.
  const finished = (html: string) => unescapeCbs(stage === 'display' ? placeTextFiles(placeInlays(html, inlays), textfiles) : html);
  // A bot's regex writes a thinking block around what the model planned. It is never sent back, and is drawn folded
  // where it stands, by block, where Risu folds from the first opener to its matching closer. A user's message keeps
  // what they typed; 추론을 본문에 표시 keeps a block as written.
  const whole = finished(result.text);
  const kept = messages[index]!.role === 'user' || (stage === 'display' && keepsThoughts);
  const body = kept ? whole : stage === 'display' ? foldThoughts(whole) : splitThoughts(whole).text;
  return { text: body, drawn: result.drawn, boxes: result.boxes.map((box) => ({ ...box, html: finished(box.html) })), stopped };
}

// Named in app/ui/story (Story.tsx, Story.shadow.css), which writes the fold's summary. On lines of their own, so
// markdown reads the block's text and what follows it.
const foldThoughts = (text: string) => thoughtRuns(text).map((run) => (run.phase === 'text' ? run.text : `\n\n<details data-thoughts><summary></summary>\n\n${run.text}\n\n</details>\n\n`)).join('');

// Recorded by the canonical input/output pass, including before/after writes. A Lua result changes only a row's
// display stage; seeking these deltas preserves its original state without one full variable map per message.
class VariableTimeline {
  private readonly frames: [string, string, string | undefined][][] = [];
  private readonly values: Map<string, string>;
  private cursor = 0;
  constructor(start: [string, string][]) { this.values = new Map(start); }
  begin() { this.frames.push([]); }
  write(name: string, value: string, previous: string | undefined) { if (value !== previous) this.frames.at(-1)!.push([name, value, previous]); }
  at(index: number): ReadonlyMap<string, string> {
    while (this.cursor <= index) {
      for (const [name, value] of this.frames[this.cursor++]!) this.values.set(name, value);
    }
    while (this.cursor > index + 1) {
      const frame = this.frames[--this.cursor]!;
      for (let at = frame.length - 1; at >= 0; at--) {
        const [name, , previous] = frame[at]!;
        if (previous === undefined) this.values.delete(name);
        else this.values.set(name, previous);
      }
    }
    return this.values;
  }
}

const LATEST = 5;

// One message whose editDisplay pass is to be run. index: its place as Lua counts, the greeting -1. text: past its
// input or output stage, escaped braces still escaped, so the display's own CBS pass does not read them as tags.
// variables: the names written since the missed message before it, with their values as of this one. translated: the
// pass is over the version's translation (LuaDisplay).
export type Missed = { index: number; version: string; text: string; stamp: string; variables: [string, string][]; translated?: true };

// A pass's name among a chat's passes.
export const passKey = (version: string, translated: boolean | undefined) => (translated ? `${version}/translation` : version);

// log: the writes of one stage, while it is set. changed and stamp follow every write that changes a value, for the
// editDisplay pass: the names since they were last taken, and a number that differs when the state does.
class Logged extends Map<string, string> {
  record: VariableTimeline | null = null;
  log: [string, string][] | null = null;
  changed: Set<string> | null = null;
  stamp = 0;
  override set(name: string, value: string) {
    this.record?.write(name, value, this.get(name));
    this.log?.push([name, value]);
    if (this.changed && this.get(name) !== value) {
      this.changed.add(name);
      const written = `${name}\0${value}\0`;
      for (let at = 0; at < written.length; at++) this.stamp = Math.imul(this.stamp ^ written.charCodeAt(at), 16777619);
    }
    return super.set(name, value);
  }
}

export type VariableWriter =
  | { kind: 'prompt' | 'card' | 'chat' | 'pending' }
  // Stored writes retain the version and phase, not whether Lua or a tool made them.
  | { kind: 'script'; version: string; message: string; index: number; phase: 'before' | 'after' }
  | { kind: 'hand'; version: string; message: string; index: number }
  | { kind: 'cbs'; version: string; message: string; index: number; stage: 'input' | 'output' | 'greeting' | 'staged' };
type VariableWrite = { writer: VariableWriter; value: string; truncated: boolean };
export type InspectedVariable = { name: string; nameTruncated: boolean; last: VariableWrite; history: VariableWrite[]; omitted: number };
export type VariableInspection = { variables: InspectedVariable[]; omitted: number; stopped: boolean };

// Bounds apply to the whole reply, not per message. Prefix filtering happens before the bound.
export const VARIABLE_LIMITS = { variables: 256, writes: 1024, value: 2048, name: 256 } as const;

class VariableTrace {
  private writer: VariableWriter = { kind: 'card' };
  private readonly variables = new Map<string, InspectedVariable>();
  private readonly history: { variable: InspectedVariable; write: VariableWrite }[] = [];
  constructor(private readonly prefix: string) {}
  at(writer: VariableWriter) { this.writer = writer; }
  write(name: string, value: string) {
    if (!name.startsWith(this.prefix)) return;
    let variable = this.variables.get(name);
    if (!variable && this.variables.size === VARIABLE_LIMITS.variables) return;
    const write: VariableWrite = { writer: this.writer, value: value.slice(0, VARIABLE_LIMITS.value), truncated: value.length > VARIABLE_LIMITS.value };
    if (!variable) {
      variable = { name: name.slice(0, VARIABLE_LIMITS.name), nameTruncated: name.length > VARIABLE_LIMITS.name, last: write, history: [], omitted: 0 };
      this.variables.set(name, variable);
    }
    variable.last = write;
    this.history.push({ variable, write });
    if (this.history.length > VARIABLE_LIMITS.writes) this.history.shift()!.variable.omitted++;
  }
  result(variables: ReadonlyMap<string, string>, stopped: boolean): VariableInspection {
    for (const { variable, write } of this.history) variable.history.push(write);
    let total = 0;
    for (const name of variables.keys()) if (name.startsWith(this.prefix)) total++;
    return { variables: [...this.variables.values()], omitted: total - this.variables.size, stopped };
  }
}

class Traced extends Logged {
  constructor(private readonly trace: VariableTrace) { super(); }
  override set(name: string, value: string) {
    this.trace.write(name, value);
    return super.set(name, value);
  }
}

export function inspectVariables(scope: ChatScope, prefix = ''): VariableInspection {
  const trace = new VariableTrace(prefix);
  const { variables, stopped } = renderChat('prompt', scope, undefined, undefined, trace);
  return trace.result(variables, stopped !== null);
}
