import type { ChatScope } from '../../engine/render';
import { pressed, type Event, type Host, type ModelMessage, type ScriptUnit, type ToolEvent, type ToolReach } from '../../engine/script-api';
import type { Chat } from '../../model/chat';
import type { Writes } from '../../model/chat';
import { live, type PackOwner } from '../../model/library';
import type { ToolUnit } from '../../model/tool';
import type { EventName } from '../../tool-api/protocol';
import { LIMITS } from '../../tool-api/limits';
import { packsOf, scopeOf } from '../chat/chat-context';
import { replyMessage, type Written } from '../chat/chat-log';
import { replied } from '../tools/hands/events';
import type { ToolWait } from '../chat/turn-steps';
import type { ScriptOutcome } from './lua/event';
import type { ReadModels } from '../store/read-model';
import { noOutcome, ToolLate, ToolStopped, until, type Binding, type LuaRunner } from './binding';
import type { Anchor, ScriptEffects } from './effects';
import type { ScriptJournal } from './journal';
import type { Paid, ScriptReach } from './reach';
import type { Sketching } from '../tasks/illustrate';
import type { ScriptSchedule } from './schedule';
import { atOf, scopeFor, triggersOf, upTo } from './selection';
import type { ObjectStore } from '../store/store';
import type { Tools } from '../tools/facade';
import { toolsOf } from '../tools/store';

// progress, paid, sketching: who waits on the tool's run (ScriptReach.host). failed: told a run that did not end on its
// own, the user's or the app's stop among them, which the outcome alone does not say.
type Units = { lua: ScriptUnit[]; event: Event } | { tool: ToolUnit; event: ToolEvent; progress?: ToolReach['progress']; paid?: Paid; sketching?: Sketching; failed?: () => void };

const ownerOf = (units: Units): PackOwner | null => 'tool' in units ? { kind: 'module', id: units.tool.module } : null;
// What an event hands a tool to rewrite, in the shape of its answer; an event that hands nothing is answered an addition.
const handed = (event: ToolEvent) => 'text' in event ? event.text : event.kind === 'requesting' || event.kind === 'calling' || event.kind === 'translating' ? event.messages : event.kind === 'showing' ? event.shown.map(({ text }) => text) : event.kind === 'wiring' ? event.body : undefined;

// A tool's answer where nothing can stop the wait (showing, calling) is waited for LIMITS.deadlineMs; one that misses it
// is cut off and the stage goes on. The stages of a turn (sending, prompt, requesting, replying) have none, as Risu's
// hooks have none.

// A step of the tools' chain (ScriptExecution.chained). scope: the chat as the step sees it, after the writes of the tools
// before it. answer: what a tool (unit) answered makes of the value, an Error when it cannot. quiet: nothing it does is saved.
// turn: a step the turn waits on as on its pre agents, with no deadline: ended by 멈추기, which passes the value on as
// it came, told each tool's name as it starts and null once past them all, and free to ask for a card.
type Chained<T> = { event(value: T): ToolEvent; scope(writes: Writes): ChatScope; answer(answered: unknown, value: T, unit: ToolUnit): T | Error; quiet?: true; signal?: AbortSignal; turn?: { signal: AbortSignal; running: ToolWait } };

export class ScriptExecution {
  constructor(
    private readonly session: { store: ObjectStore; read: ReadModels },
    private readonly bindings: { lua: () => Promise<LuaRunner>; tools: Binding<ToolUnit, ToolEvent, ToolReach> & Pick<Tools, 'hears' | 'functions'> },
    private readonly schedule: ScriptSchedule,
    private readonly reach: ScriptReach,
    private readonly effects: ScriptEffects,
    private readonly journal: ScriptJournal,
    private readonly closing: AbortSignal,
  ) {}

  // The chat's tools that may answer showing (ScriptDisplay).
  showers(chat: Chat): ToolUnit[] {
    return this.listening(chat, 'showing');
  }

  // editDisplay's tools, after the bot's Lua, over one stretch of a display pass; nothing they do is saved.
  // scope: the display's, read through the last message of the stretch.
  async showing(chat: string, units: ToolUnit[], whole: ChatScope, items: { version: string; text: string; translated: boolean }[]): Promise<string[]> {
    const greeting = whole.greeting === null ? 0 : 1;
    const places = new Map(whole.messages.map((message, at) => [message.id, at]));
    const shown = items.map(({ version, text, translated }): Hazelle.Shown => {
      const at = places.get(version)!;
      return { at: at < greeting ? null : { index: at - greeting, id: whole.messages[at]!.message, version }, text, translated };
    });
    const scope = { ...whole, messages: upTo(whole.messages, items.at(-1)!.version) };
    const { value } = await this.chained(chat, units, items.map(({ text }) => text), {
      event: (texts) => ({ kind: 'showing', shown: shown.map((each, at) => ({ ...each, text: texts[at]! })) }),
      scope: () => scope,
      answer: (answered, texts) => (answered as string[]).length === texts.length ? answered as string[] : new Error(`showing answered ${(answered as string[]).length} texts for ${texts.length} messages`),
      quiet: true,
    });
    return value;
  }

  // Each tool in pack order, after the bot's Lua, handed what the one before it left; one that misses the step's
  // deadline, or is stopped, is cut off and the value passes on as it came.
  async chained<T>(chat: string, units: ToolUnit[], first: T, step: Chained<T>): Promise<{ value: T; writes: Writes }> {
    let value = first;
    let writes: Writes = [];
    const { turn } = step;
    for (const unit of units) {
      if (this.closing.aborted || turn?.signal.aborted || step.signal?.aborted) break;
      const deadline = new AbortController();
      const stop = AbortSignal.any([this.closing, turn?.signal ?? deadline.signal, ...(step.signal ? [step.signal] : [])]);
      const timer = turn ? undefined : setTimeout(() => deadline.abort(new ToolLate()), LIMITS.deadlineMs.value);
      const ended = turn ? undefined : () => clearTimeout(timer);
      const name = unit.tool.manifest.displayName;
      turn?.running(name);
      try {
        const run = { tool: unit, event: step.event(value), progress: turn && ((text: string) => turn.running(name, text)) };
        const outcome = step.quiet ? await this.run(chat, run, step.scope(writes), stop, true).finally(ended) : (await this.dispatch(chat, run, step.scope(writes), null, stop, ended)).outcome;
        if (stop.aborted) continue;
        writes = [...writes, ...outcome.writes];
        const next = outcome.value === undefined ? value : step.answer(outcome.value, value, unit);
        if (next instanceof Error) this.journal.report(chat, next, { kind: 'module', id: unit.module });
        else value = next;
      } finally { clearTimeout(timer); }
    }
    turn?.running(null);
    return { value, writes };
  }

  // A tool whose frame has not loaded yet may listen.
  // A bot's script's model call, through the chat's tools' calling first, as Risu's replacers meet a Lua LLM call
  // (requestChatData); a tool's own call meets none, as Risu's runLLMModel meets none. Run where the script waits, on
  // no queue: its event holds the chat's.
  private calling(chat: string, scope: ChatScope, model: Host['model']): Host['model'] {
    return async (role, messages, from, signal) => {
      const stored = live(this.session.store.get('chat', chat));
      const units = stored ? this.listening(stored.value, 'calling') : [];
      const sent = await this.chained(chat, units, messages, { event: (value) => ({ kind: 'calling', role, messages: value }), scope: () => scope, answer: (answered) => answered as ModelMessage[], quiet: true });
      return model(role, sent.value, from, signal);
    };
  }

  // Each plugin of the chat with tools for its model, a frame tool's being the ones its frame holds now.
  callable(chat: Chat) {
    return toolsOf(this.session.store, chat).flatMap((unit) => {
      const functions = this.bindings.tools.functions(unit.module);
      return functions.length ? [{ unit, functions }] : [];
    });
  }

  listening(chat: Chat, event: EventName): ToolUnit[] {
    return toolsOf(this.session.store, chat).filter(({ module }) => this.bindings.tools.hears(module, event) !== false);
  }

  replyTools(chat: string, reply: Written) {
    const stored = live(this.session.store.get('chat', chat));
    if (!stored || this.closing.aborted) return;
    const units = toolsOf(this.session.store, stored.value);
    if (!units.length) return;
    const scope = scopeFor(this.session, chat, replyMessage(reply));
    const at = atOf(scope, replyMessage(reply));
    // The saved reply's snapshot and anchor travel with this job, even if another version is shown before it runs.
    if (at) for (const unit of units) void this.schedule.lane(chat, unit, () => this.dispatch(chat, { tool: unit, event: { kind: 'reply', reply: replied(reply, { ...at, version: reply.id }) } }, scope, { version: reply.id }, this.closing));
  }

  now(chat: string, event: Event, anchor: (scope: ChatScope) => Anchor | null, begun?: () => void): Promise<boolean | null> {
    const stored = this.session.store.get('chat', chat);
    const scripts = stored ? triggersOf(packsOf(this.session.store, stored.value)) : [];
    if (!stored || scripts.length === 0) return Promise.resolve(null);
    return this.schedule.queued(chat, async () => {
      begun?.();
      const scope = scopeOf(this.session, chat, stored.value, this.session.read.chat(chat).snapshot()?.messages ?? []);
      const { outcome } = await this.dispatch(chat, { lua: scripts, event }, scope, anchor(scope));
      return outcome.handled;
    });
  }

  // deadline: the run is under a tool deadline, ended by this once the run ends.
  async dispatch(chat: string, units: Units, scope: ChatScope, anchor: Anchor | null, signal?: AbortSignal, deadline?: () => void) {
    const outcome = await this.run(chat, units, scope, signal, deadline !== undefined).finally(deadline);
    return this.effects.event(chat, scope, outcome, anchor, ownerOf(units), units.event.kind === 'reply' ? units.event.reply.version : undefined);
  }

  // A run that cannot be made (a worker that would not start, a script that held it) leaves the chat as it was.
  private async run(chat: string, units: Units, scope: ChatScope, signal?: AbortSignal, deadline = false): Promise<ScriptOutcome> {
    const began = performance.now();
    const at = Date.now();
    const { event } = units;
    const nothing = { ...noOutcome(), value: event.kind === 'edit' ? event.value : undefined };
    if (this.closing.aborted || signal?.aborted) return nothing;
    const from = ownerOf(units);
    try {
      const host = this.reach.host(chat, scope, signal, pressed(event), { deadline, ...('tool' in units && { progress: units.progress, paid: units.paid, sketching: units.sketching }) });
      const running = 'lua' in units
        ? this.bindings.lua().then((runner) => runner.run(chat, units.lua, scope, event, { ...host, model: this.calling(chat, scope, host.model) }, 'event'))
        : this.bindings.tools.run(chat, units.tool, scope, units.event, host, signal);
      const outcome = await until(running, signal);
      this.journal.report(chat, outcome, from);
      if ('tool' in units && outcome.errors.length) units.failed?.();
      // A showing runs once per stretch shown; kept here, it would push the turns' entries out of the log's bound.
      if ('tool' in units && (event.kind !== 'showing' || outcome.errors.length || outcome.missing.length)) this.journal.keepLog(chat, [{ stage: event.kind, pack: from, script: units.tool.tool.manifest.displayName, at, duration: performance.now() - began, logs: [], writes: outcome.writes, errors: outcome.errors, missing: outcome.missing, stopped: outcome.stop, changed: outcome.value !== undefined && JSON.stringify(outcome.value) !== JSON.stringify(handed(units.event)), handled: outcome.handled, truncated: false }]);
      return outcome;
    } catch (error) {
      if ('tool' in units) units.failed?.();
      this.journal.report(chat, error, from);
      this.journal.keepLog(chat, [{ stage: event.kind === 'edit' ? event.stage : event.kind, pack: from, script: '', at, duration: performance.now() - began, logs: [], writes: [], errors: [{ from, script: '', message: String(error) }], missing: [], stopped: error instanceof ToolStopped, changed: false, handled: false, truncated: false }]);
      return nothing;
    }
  }
}
