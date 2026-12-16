import type { ChatMessage } from '../../connectors/types';
import type { Assembled, MemoryFill, PromptInput } from '../../engine/pipeline';
import { toolWire } from '../../engine/script-api';
import type { ChatScope } from '../../engine/render';
import type { Writes } from '../../model/chat';
import { live } from '../../model/library';
import type { ToolUnit } from '../../model/tool';
import type { ApiFailure } from '../api';
import { packsOf, scopeOf } from '../chat/chat-context';
import { appendScripted, appendUserMessage, replyMessage, type Written } from '../chat/chat-log';
import { replyKind, turning } from '../tools/hands/events';
import { memoryOwner } from '../tasks/memory-read';
import type { ReadModels } from '../store/read-model';
import { noOutcome } from './binding';
import type { Anchor } from './effects';
import type { ScriptExecution } from './execution';
import type { ScriptInteractions } from './interactions';
import { requestAnswer, requestEvent, sentBack, sentOf, toolRequest } from './request';
import { ScriptTranslations } from './translations';
import type { ScriptSchedule } from './schedule';
import { scriptsOf, triggersOf } from './selection';
import { startStages } from './start';
import type { ObjectStore } from '../store/store';
import type { Tool, ToolArgs } from '../models/tool-loop';
import type { Wiring } from '../models/generate';
import { heldChange } from '../../connectors/preparation';
import { toolsOf } from '../tools/store';
import { turnOf } from '../tools/hands/memory';
import type { Blocked, TurnContext } from '../chat/turn-context';
import type { ToolWait } from '../chat/turn-steps';

export type Halted = { kind: 'halted' };
// turn: as it goes on. Its said is null once the user's message was saved here; a failure after that is kept
// (runtime/chat/turn TurnFailure).
export type Started = { turn: TurnContext } | Halted | ((Blocked | { kind: 'gone' } | { kind: 'unsent'; failure: ApiFailure }) & { kept?: true });

// A tool's last prompt answer in this session: its slot text, and its memory with the id it stands through.
type Answered = { tool: string; memory: { text: string; through: string | null } | null };

// The bot's scripts in the life of a chat (design §6.8).
export class ScriptTurns {
  readonly translations: ScriptTranslations;
  private readonly lastPrompt = new Map<string, Map<string, Answered>>();

  constructor(
    private readonly session: { store: ObjectStore; read: ReadModels },
    private readonly interactions: ScriptInteractions,
    private readonly schedule: ScriptSchedule,
    private readonly execution: ScriptExecution,
    private readonly closing: AbortSignal,
  ) {
    this.translations = new ScriptTranslations(session.store, execution, closing);
  }

  prune() {
    const { store } = this.session;
    for (const [chat, last] of this.lastPrompt) {
      const stored = live(store.get('chat', chat));
      if (!stored || store.scopeState(chat) === 'unloaded') { this.lastPrompt.delete(chat); continue; }
      const active = new Set(toolsOf(store, stored.value).map(({ module, tool }) => `${module}:${tool.file.id}`));
      for (const key of last.keys()) if (!active.has(key)) last.delete(key);
      if (!last.size) this.lastPrompt.delete(chat);
    }
  }

  close() {
    this.lastPrompt.clear();
  }

  // The bot's scripts on the way to a reply (startStages), each saved as it lands. again gathers the turn anew once the
  // chat has changed under it: answer, once the user's message is saved and no longer sent. running: told each tool's
  // name as its sending starts.
  async starting(
    chat: string,
    first: TurnContext,
    again: (answer: boolean) => Promise<TurnContext | Blocked | { kind: 'unsent'; failure: ApiFailure } | null>,
    signal: AbortSignal,
    running: ToolWait,
    saved: () => void,
  ): Promise<Started> {
    const scripts = triggersOf(packsOf(this.session.store, first.chat));
    const units = first.said ? this.execution.listening(first.chat, 'sending') : [];
    if (scripts.length === 0 && units.length === 0) return { turn: first };
    const halted: Halted = { kind: 'halted' };
    // 멈추기 ends the turn without waiting for a run that may itself be waiting, for a model or for the user. The
    // runs go on to where the user's message is saved, since they may already have written to the chat for it, and
    // no further; without triggers a turn stopped this early hands the text back instead.
    const stopped = new Promise<Halted>((resolve) => signal.addEventListener('abort', () => resolve(halted), { once: true }));
    const started = this.schedule.queued(chat, async (): Promise<Started> => {
      let turn = first;
      const regather = async (answer: boolean) => {
        const next = await again(answer);
        const failed = next === null ? ({ kind: 'gone' } as const) : 'kind' in next ? next : null;
        if (next && !('kind' in next)) turn = next;
        return failed && answer ? { ...failed, kept: true as const } : failed;
      };
      const { said } = first;
      const end = await startStages(said?.text ?? null, {
        scope: () => turn.scope,
        run: async (event, scope) => scripts.length ? this.execution.dispatch(chat, { lua: scripts, event }, scope, null) : { outcome: { ...noOutcome(), value: event.kind === 'edit' ? event.value : undefined }, changed: false },
        input: (text, scope) => {
          const { turn: of, said: at } = turning(this.session.store, chat, turn);
          return this.execution.chained(chat, units, text, {
            event: (text) => ({ kind: 'sending', text, turn: { ...of, message: at! } }),
            scope: (writes) => ({ ...scope, pending: [...(scope.pending ?? []), ...writes] }),
            answer: (answered) => answered as string,
            turn: { signal, running },
          });
        },
        changed: regather,
        send: async (text, before) => {
          const sent = await appendUserMessage(this.session.store, chat, { ...said!, text, ...(before.length > 0 && { before }) });
          if (sent.ok) saved();
          return sent.ok ? null : ({ kind: 'unsent', failure: sent } as const);
        },
        aborted: () => signal.aborted,
      });
      if (end.kind === 'stopped') {
        const last = turn.scope.messages.at(-1);
        const saved = end.stage === 'onStart' && last && (await appendScripted(this.session.store, chat, { edits: [], removed: [], added: [], vars: { version: last.id, set: end.writes } }));
        if (saved && !saved.ok) this.interactions.note(chat, { kind: 'unsaved', failure: saved });
        if (end.stage === 'onInput' || end.stage === 'editInput') this.interactions.tell(chat, 'input-stop', { kind: 'input-stop' });
        return halted;
      }
      if (end.kind !== 'started') return end;
      const before = end.writes;
      return { turn: { ...turn, said: null, scope: { ...turn.scope, pending: before }, reply: { ...turn.reply, ...(before.length > 0 && { before }) } } };
    });
    // A message that could not be saved after the turn was stopped has nobody left to hear of it but the chat.
    void started.then((result) => signal.aborted && 'kind' in result && result.kind === 'unsent' && this.interactions.note(chat, { kind: 'unsaved', failure: result.failure }));
    return Promise.race([started, stopped]);
  }

  // editRequest: the bot's Lua, then each tool's requesting. Only the chat's own requests pass here; a script's or a
  // tool's model call, memory and translation do not. running: told each tool's name as it starts.
  async requesting(chat: string, turn: TurnContext, prompt: Pick<Assembled, 'messages' | 'parts'>, signal: AbortSignal, running: ToolWait): Promise<{ messages: ChatMessage[]; writes: Writes }> {
    const scripts = scriptsOf(packsOf(this.session.store, turn.chat));
    const units = this.execution.listening(turn.chat, 'requesting');
    if (scripts.length === 0 && units.length === 0) return { messages: prompt.messages, writes: [] };
    return this.schedule.queued(chat, async () => {
      let sent = sentOf(prompt);
      let writes: Writes = [];
      if (scripts.length) {
        const { outcome } = await this.execution.dispatch(chat, { lua: scripts, event: requestEvent(sent) }, turn.scope, null);
        sent = requestAnswer(outcome, sent);
        writes = outcome.writes;
      }
      const { turn: of } = turning(this.session.store, chat, turn);
      const tooled = await this.execution.chained(chat, units, sent, {
        event: (sent) => ({ kind: 'requesting', messages: toolRequest(sent), turn: of }),
        scope: (more) => ({ ...turn.scope, pending: [...(turn.scope.pending ?? []), ...writes, ...more] }),
        answer: (answered, sent) => sentBack(sent, answered as unknown[], 'message'),
        turn: { signal, running },
      });
      return { messages: tooled.value.map(({ message }) => message), writes: [...writes, ...tooled.writes] };
    });
  }

  // Each tool of the chat that hears wiring and that the user let rewrite request bodies (//@uses body), in pack order,
  // handed the body of each round of the reply as its provider gets it, each the body the one before left; null: none
  // does. Only the chat's own reply requests pass here (Talk); a tool's or a script's model call, a feature's and a
  // batch's later asks do not. An answer that changes a field the app reads the reply by is told to the tool's journal
  // and not sent. Nothing they do is saved. running: told each tool's name as it starts.
  wiring(chat: string, turn: TurnContext, running: ToolWait): Wiring | null {
    const { store } = this.session;
    const units = this.execution.listening(turn.chat, 'wiring').filter(({ module, tool }) => tool.manifest.uses.includes('body') && store.get('module', module)?.value.rewritesBodies === true);
    if (units.length === 0) return null;
    return (body, wire, signal) => this.schedule.queued(chat, async () => {
      const by: string[] = [];
      const { value } = await this.execution.chained(chat, units, body, {
        event: (body) => ({ kind: 'wiring', body, wire }),
        scope: () => turn.scope,
        answer: (answered, body, unit) => {
          const next = answered as typeof body;
          const held = heldChange(body, next);
          if (held !== null) return new Error(`wiring answered a body that changes ${held}, which the app reads the reply by: it was not sent`);
          if (JSON.stringify(next) !== JSON.stringify(body)) by.push(unit.tool.manifest.displayName);
          return next;
        },
        quiet: true,
        turn: { signal, running },
      });
      return { body: value, by };
    });
  }

  // editOutput: the bot's Lua, then each tool's replying in pack order, each handing the next the text it left. The
  // reply is not saved until they end, so a page that reloads meanwhile runs them again on the reply it picks up.
  async ending(chat: string, reply: Written, by: Hazelle.Turning['by'], signal: AbortSignal, running: ToolWait): Promise<Written> {
    const stored = this.session.store.get('chat', chat);
    const scripts = stored ? scriptsOf(packsOf(this.session.store, stored.value)) : [];
    const units = stored ? this.execution.listening(stored.value, 'replying') : [];
    if (!stored || (scripts.length === 0 && units.length === 0) || reply.receipt.state === 'failed') return reply;
    return this.schedule.queued(chat, async () => {
      const messages = this.session.read.chat(chat).snapshot()?.messages ?? [];
      const at = reply.message === null ? -1 : messages.findIndex((message) => message.id === reply.message);
      const scope = scopeOf(this.session, chat, stored.value, at === -1 ? messages : messages.slice(0, at));
      let text = reply.text;
      let before = reply.before ?? [];
      // The reply stands right after the scope, a version made anew or continued at its message's place.
      const index = scope.messages.length - (scope.greeting === null ? 0 : 1);
      if (scripts.length) {
        const { outcome } = await this.execution.dispatch(chat, { lua: scripts, event: { kind: 'edit', stage: 'editOutput', value: text, meta: { index } } }, { ...scope, pending: before }, null);
        before = [...before, ...outcome.writes];
        if (typeof outcome.value === 'string') text = outcome.value;
      }
      const lua = before;
      const tooled = await this.execution.chained(chat, units, text, {
        event: (text) => ({ kind: 'replying', text, turn: { kind: replyKind(reply), by, reply: { index, id: replyMessage(reply), version: reply.id } } }),
        scope: (writes) => ({ ...scope, pending: [...lua, ...writes] }),
        answer: (answered) => answered as string,
        turn: { signal, running },
      });
      text = tooled.value;
      before = [...before, ...tooled.writes];
      return { ...reply, text, ...(before.length > 0 && { before }) };
    });
  }

  // onOutput, once the reply is saved. What it writes is the reply version's.
  async ended(chat: string, reply: Written): Promise<void> {
    if (reply.receipt.state === 'failed') return;
    await this.execution.now(chat, { kind: 'output' }, (): Anchor => ({ version: reply.id }));
    this.execution.replyTools(chat, reply);
  }

  // What a send now would hold from the chat's tools, by their last answers in this session: the forecast's.
  cachedPrompt(chat: string, turn: Pick<TurnContext, 'scope' | 'memory'>): Pick<PromptInput, 'tools' | 'memory'> {
    const stored = live(this.session.store.get('chat', chat));
    if (!stored) return { tools: [], memory: turn.memory };
    const last = (unit: ToolUnit) => this.lastPrompt.get(chat)?.get(`${unit.module}:${unit.tool.file.id}`);
    const tools = toolsOf(this.session.store, stored.value).flatMap((unit) => {
      const text = last(unit)?.tool;
      return text?.trim() ? [{ module: unit.module, name: unit.tool.manifest.displayName, text }] : [];
    });
    const owner = memoryOwner(this.session.store, stored.value);
    const memory = owner?.kind === 'tool' && last(owner.unit)?.memory;
    return { tools, memory: memory ? this.memoryOf(chat, owner.unit, turn.scope, memory) : turn.memory };
  }

  // Each tool's prompt event, in pack order: its slot text after the history, and for the one holding the memory slot,
  // its memory in the slot's own place (design §6.10). The turn waits on each as on a pre agent, with no deadline: 멈추기
  // ends the turn here. running: told each tool's name as it starts.
  async prompting(chat: string, first: TurnContext, again: () => ReturnType<Parameters<ScriptTurns['starting']>[2]>, signal: AbortSignal, running: ToolWait): Promise<Started & { tools: PromptInput['tools'] }> {
    const units = toolsOf(this.session.store, first.chat);
    if (units.length === 0) return { turn: first, tools: [] };
    const heard = new Set(this.execution.listening(first.chat, 'prompt').map(({ module }) => module));
    const owner = memoryOwner(this.session.store, first.chat);
    const holder = owner?.kind === 'tool' ? owner.unit : null;
    return this.schedule.queued(chat, async () => {
      const tools: PromptInput['tools'] = [];
      const writes: Writes = [];
      let turn = first;
      let remembered: Answered['memory'] = null;
      for (const unit of units) {
        if (signal.aborted || this.closing.aborted) break;
        const from = { kind: 'module', id: unit.module } as const;
        const holds = unit.module === holder?.module;
        if (!holds && holder && unit.tool.manifest.uses.includes('memory') && this.session.store.get('module', unit.module)?.value.takesMemory) this.interactions.tell(chat, 'memory-held', { kind: 'memory-held', by: holder.tool.manifest.displayName }, from);
        const stop = AbortSignal.any([signal, this.closing]);
        const name = unit.tool.manifest.displayName;
        if (heard.has(unit.module)) running(name);
        const scope = { ...turn.scope, pending: [...(first.scope.pending ?? []), ...writes] };
        const { outcome, changed } = await this.execution.dispatch(chat, { tool: unit, event: { kind: 'prompt', turn: turnOf(scope, holds, turning(this.session.store, chat, turn).turn) }, progress: (text) => running(name, text) }, scope, null, stop);
        // A turn stopped here sends nothing: what the tool last answered stays the forecast's.
        if (stop.aborted) break;
        writes.push(...outcome.writes);
        if (changed) {
          const next = await again();
          if (!next) return { kind: 'gone' as const, tools };
          if ('kind' in next) return { ...next, tools };
          turn = next;
        }
        const answer = outcome.value as Hazelle.PromptAnswer | undefined;
        const text = (typeof answer === 'object' && answer !== null ? answer.tool : answer) ?? '';
        const memory = holds && typeof answer === 'object' && answer?.memory ? answer.memory : null;
        if (holds) remembered = memory;
        // Found here, after the wait: a prune meanwhile drops a chat's map while it is empty.
        const last = this.lastPrompt.get(chat) ?? new Map<string, Answered>();
        this.lastPrompt.set(chat, last.set(`${unit.module}:${unit.tool.file.id}`, { tool: text, memory }));
        if (text.trim()) tools.push({ module: unit.module, name, text });
      }
      running(null);
      const memory = holder && remembered ? this.memoryOf(chat, holder, turn.scope, remembered, true) : turn.memory;
      return { tools, turn: { ...turn, memory, scope: { ...turn.scope, pending: [...(first.scope.pending ?? []), ...writes] }, reply: { ...turn.reply, before: [...(first.reply.before ?? []), ...writes] } } };
    });
  }

  // The turn's tools for its model, a header's //@tool ones and those a frame holds (Hazelle.Frame functions), each
  // run in the chat's script queue on the turn's chat as the calls before it left it, with no deadline: the turn's
  // stop ends it. Its state writes gather in writes, which the reply is saved with. null: no plugin of the chat has
  // one.
  calling(chat: string, turn: TurnContext, signal: AbortSignal): { tools: Tool[]; writes: Writes } | null {
    const units = this.execution.callable(turn.chat);
    if (units.length === 0) return null;
    const writes: Writes = [];
    const { turn: of } = turning(this.session.store, chat, turn);
    const run = (unit: ToolUnit, name: string) => (args: ToolArgs, _before: string, round: number) => this.schedule.queued(chat, async () => {
      const scope = { ...turn.scope, pending: [...(turn.scope.pending ?? []), ...writes] };
      const { outcome } = await this.execution.dispatch(chat, { tool: unit, event: { kind: 'tool', name, args, turn: { ...of, round } } }, scope, null, AbortSignal.any([signal, this.closing]));
      writes.push(...outcome.writes);
      if (typeof outcome.value === 'string') return outcome.value;
      const [error] = outcome.errors;
      return error ? `The tool failed: ${'message' in error ? error.message : 'it ran too long'}` : outcome.handled ? 'The tool answered nothing.' : 'The tool did not run: its plugin has no tool handler.';
    });
    const tools = units.flatMap(({ unit, functions }, at) => functions.map(({ name, description, parameters }) => ({ def: { name: toolWire(at, name), description, parameters }, run: run(unit, name), module: unit.module })));
    return { tools, writes };
  }

  // The last message a request always sends as it is (design §6.2), and one the chat does not hold, stand for nothing:
  // the text goes, and no message leaves for it.
  private memoryOf(chat: string, unit: ToolUnit, scope: ChatScope, memory: NonNullable<Answered['memory']>, tell = false): MemoryFill {
    const at = memory.through === null ? -1 : scope.messages.findIndex((message) => message.message === memory.through);
    const through = at === scope.messages.length - 1 ? -1 : at;
    if (tell && memory.through !== null && through === -1) this.interactions.tell(chat, 'memory-through', { kind: 'failed', message: 'memory.through names no message before the last' }, { kind: 'module', id: unit.module });
    return { kind: 'tool', name: unit.tool.manifest.displayName, text: memory.text, through };
  }
}
