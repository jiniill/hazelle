import type { ChatScope } from '../../engine/render';
import type { Event, ToolEvent } from '../../engine/script-api';
import { live } from '../../model/library';
import type { ToolUnit } from '../../model/tool';
import type { ReadModels } from '../store/read-model';
import { onLast } from './effects';
import type { ScriptExecution } from './execution';
import type { ScriptInteractions } from './interactions';
import type { Paid } from './reach';
import type { Sketching } from '../tasks/illustrate';
import type { ScriptSchedule } from './schedule';
import { atOf, scopeFor, unitFor } from './selection';
import type { Attached } from '../../model/illustration';
import { replyMessage } from '../chat/chat-log';
import { pictureChange, replyAt, writingOf } from '../tools/hands/events';
import { withTurn, writingText, type Talk, type Turn } from '../chat/talk';
import { noteStep } from '../diagnostics/auto-diagnosis';
import type { ObjectStore } from '../store/store';
import type { Tools } from '../tools/facade';
import { toolsOf } from '../tools/store';
import { LIMITS } from '../../tool-api/limits';

export class ScriptCommands {
  // Presses queued behind an earlier run and not begun, by chat and button.
  private readonly waiting = new Map<string, Promise<boolean>>();
  // The handlers under way beside a turn, by what they hear, chat and plugin. again: it was told once more meanwhile.
  private readonly beside = new Map<string, { ended: Promise<void>; again: boolean }>();
  // By chat, the reply being written as writing last told of it.
  private readonly written = new Map<string, { version: string; length: number }>();

  constructor(
    private readonly session: { store: ObjectStore; read: ReadModels },
    private readonly tools: Pick<Tools, 'items' | 'actions' | 'hears' | 'warm'>,
    private readonly schedule: ScriptSchedule,
    private readonly execution: ScriptExecution,
    private readonly interactions: Pick<ScriptInteractions, 'tell' | 'report'>,
    private readonly closing: AbortSignal,
  ) {}

  // A //@menu item: its writes stay with the last message, whichever version it shows.
  menu(chat: string, module: string, item: string): Promise<void> {
    const unit = unitFor(this.session.store, chat, module);
    if (!unit || !this.tools.items(module).some((each) => each.id === item)) return Promise.resolve();
    return this.schedule.lane(chat, unit, async () => {
      const scope = scopeFor(this.session, chat);
      await this.execution.dispatch(chat, { tool: unit, event: { kind: 'menu', item } }, scope, onLast(scope), this.closing);
    });
  }

  // A //@action item pressed on message: it reads the story as it stood at the version shown, and writes on it.
  action(chat: string, module: string, item: string, message: string): Promise<void> {
    const unit = unitFor(this.session.store, chat, module);
    if (!unit || !this.tools.actions(module).some((each) => each.id === item)) return Promise.resolve();
    return this.schedule.lane(chat, unit, async () => {
      const scope = scopeFor(this.session, chat, message);
      const at = atOf(scope, message);
      if (at) await this.execution.dispatch(chat, { tool: unit, event: { kind: 'action', item, message: at } }, scope, { version: at.version }, this.closing);
    });
  }

  // The chat's 삽화 handed to the plugin that holds it (runtime/tasks/illustrate), in the plugin's line, so after its
  // reply handler. It reads the story as it stood at the version, and writes on it. gone: the plugin, the message or
  // that version of it is no longer there; failed: the handler threw or was stopped.
  illustrate(chat: string, module: string, of: { message: string; version: string }, ask: Omit<Hazelle.Illustrate, 'message' | 'paid'>, run: { paid: Paid; progress(text: string): void; sketching: Sketching; signal: AbortSignal }): Promise<'done' | 'failed' | 'gone'> {
    const unit = unitFor(this.session.store, chat, module);
    if (!unit) return Promise.resolve('gone');
    const { store } = this.session;
    // One that would hold it too is told once who does, as with the memory slot.
    for (const other of toolsOf(store, store.get('chat', chat)!.value)) {
      if (other.module !== module && other.tool.manifest.uses.includes('illustrate') && store.get('module', other.module)?.value.takesIllustrate) this.interactions.tell(chat, 'illustrate-held', { kind: 'illustrate-held', by: unit.tool.manifest.displayName }, { kind: 'module', id: other.module });
    }
    let ended: 'done' | 'failed' | 'gone' = 'gone';
    return this.schedule.lane(chat, unit, async () => {
      await this.beside.get(`illustrating:${chat}:${module}`)?.ended;
      const scope = scopeFor(this.session, chat, of.message);
      const at = atOf(scope, of.message);
      if (at?.version !== of.version) return;
      ended = 'done';
      await this.execution.dispatch(chat, { tool: unit, event: { kind: 'illustrate', ask: { message: at, ...ask, paid: run.paid.spend } }, progress: run.progress, paid: run.paid, sketching: run.sketching, failed: () => { ended = 'failed'; } }, scope, { version: at.version }, AbortSignal.any([this.closing, run.signal])).finally(run.sketching.end);
    }).then(() => ended);
  }

  // The plugin that holds the chat's 삽화 told ahead of a reply still being written (runtime/tasks/illustrate), beside
  // the turn and off the plugin's line, so that only its illustrate waits for it. One runs at a time for a plugin in a
  // chat; told again meanwhile, it runs once more with what told then answers, null once that reply is no longer written.
  illustrating(chat: string, module: string, told: () => (Omit<Hazelle.Illustrating, 'message'> & { turn: Turn }) | null, sketching: Sketching) {
    this.tellBeside('illustrating', chat, module, async (unit) => {
      const heard = told();
      if (!heard) return false;
      const { turn, ...ask } = heard;
      const began = performance.now();
      let outcome = 'done';
      const { scope, at } = this.writingAt(chat, turn);
      await this.execution.dispatch(chat, { tool: unit, event: { kind: 'illustrating', ask: { message: at, ...ask } }, paid: { spend: false, unpaid: () => { outcome = 'costs'; } }, sketching, failed: () => { outcome = 'failed'; } }, scope, null, this.closing).finally(sketching.end);
      noteStep(`illustrate-ahead:${outcome}`, performance.now() - began);
      return true;
    });
  }

  // Called on each change of the turns: each plugin of a chat that listens for writing is told of the reply being
  // written there once it has grown, beside the turn and off the plugin's line, LIMITS.writingEveryMs apart at the least.
  follow(talk: Pick<Talk, 'writing' | 'snapshot'>) {
    const writing = talk.writing();
    for (const chat of this.written.keys()) if (!writing.has(chat)) this.written.delete(chat);
    for (const chat of writing) {
      const turn = talk.snapshot(chat)!;
      const before = this.written.get(chat);
      if (before?.version === turn.reply.id && before.length === turn.text.length) continue;
      this.written.set(chat, { version: turn.reply.id, length: turn.text.length });
      const stored = live(this.session.store.get('chat', chat));
      if (!stored || turn.text === '') continue;
      for (const { module } of toolsOf(this.session.store, stored.value)) {
        if (!this.tools.hears(module, 'writing')) continue;
        this.tellBeside('writing', chat, module, async (unit) => {
          const now = talk.writing().has(chat) ? talk.snapshot(chat) : null;
          if (!now) return false;
          const { scope, at } = this.writingAt(chat, now);
          await Promise.all([
            this.execution.dispatch(chat, { tool: unit, event: { kind: 'writing', writing: writingOf(now, at, writingText(now)) } }, scope, null, this.closing),
            new Promise((resolve) => setTimeout(resolve, LIMITS.writingEveryMs.value)),
          ]);
          return true;
        });
      }
    }
  }

  // One handler at a time for a plugin in a chat: told again meanwhile, it runs once more, until once answers false.
  private tellBeside(kind: 'illustrating' | 'writing', chat: string, module: string, once: (unit: ToolUnit) => Promise<boolean>) {
    const key = `${kind}:${chat}:${module}`;
    const under = this.beside.get(key);
    if (under) { under.again = true; return; }
    const run = { again: true, ended: Promise.resolve() };
    this.beside.set(key, run);
    run.ended = (async () => {
      try {
        while (run.again && !this.closing.aborted) {
          run.again = false;
          const unit = unitFor(this.session.store, chat, module);
          if (!unit || !(await once(unit))) return;
        }
      } finally {
        this.beside.delete(key);
      }
    })().catch((error: unknown) => this.interactions.report(chat, error, { kind: 'module', id: module }));
  }

  // The story as a turn writing its reply holds it, through that reply, the turn's writes among it, and where the reply
  // will stand.
  private writingAt(chat: string, turn: Turn): { scope: ChatScope; at: Hazelle.At } {
    const story = withTurn(this.session.store.foldedChat(chat).messages, turn, chat);
    const scope = scopeFor(this.session, chat, replyMessage(turn.reply), story);
    return { scope, at: replyAt(story, turn.reply, scope.greeting !== null) };
  }

  // The chat's screen came up (app/chat useChat): told to the tools that listen for it, once they have loaded, so a
  // chat whose tools do not listen builds no scope for them.
  opened(chat: string) {
    void this.tools.warm(chat).then(() => this.toTools(chat, { kind: 'opened' }, (module) => this.tools.hears(module, 'opened') === true));
  }

  // A //@input item pressed in the composer, its writes staying with the last message as a menu item's do. The text it
  // answers, which replaces the draft; null when it answers none or stop, the user's 멈추기, drops the run.
  input(chat: string, module: string, item: string, text: string, stop: AbortSignal): Promise<string | null> {
    const unit = unitFor(this.session.store, chat, module);
    if (!unit?.tool.manifest.inputs?.some((each) => each.id === item)) return Promise.resolve(null);
    let answer: string | null = null;
    return this.schedule.lane(chat, unit, async () => {
      const scope = scopeFor(this.session, chat);
      const { outcome } = await this.execution.dispatch(chat, { tool: unit, event: { kind: 'input', item, text } }, scope, onLast(scope), AbortSignal.any([this.closing, stop]));
      if (typeof outcome.value === 'string' && !stop.aborted) answer = outcome.value;
    }).then(() => answer);
  }

  // Where message stands in the chat now; null once it is gone. For runtime/chat/message-acts, which reads a deleted message
  // before its deletion.
  at(chat: string, message: string): Hazelle.At | null {
    return live(this.session.store.get('chat', chat)) && atOf(scopeFor(this.session, chat), message);
  }

  // The user's own change to a message, once saved (runtime/chat/message-acts). What the tools write answering it is the
  // user's act, not a version's: it stays with the last message, so 다시 생성 does not undo it.
  changed(chat: string, change: Hazelle.Change) {
    this.toTools(chat, { kind: 'change', change });
  }

  // chat: the new branch, once saved, with the ids its copies took.
  branched(chat: string, from: Hazelle.Branched) {
    this.toTools(chat, { kind: 'branch', from });
  }

  // The user deleted, or brought back, a tool's picture: told to that tool alone, as no other reads it.
  pictured(chat: string, picture: Attached, removed: boolean) {
    const at = this.at(chat, picture.message);
    if (at) this.toTools(chat, { kind: 'change', change: pictureChange(at, picture, removed) }, (module) => module === picture.tool.module);
  }

  private toTools(chat: string, event: Extract<ToolEvent, { kind: 'opened' | 'change' | 'branch' }>, told: (module: string) => boolean = () => true) {
    const stored = live(this.session.store.get('chat', chat));
    if (!stored || this.closing.aborted) return;
    for (const unit of toolsOf(this.session.store, stored.value)) {
      if (!told(unit.module)) continue;
      void this.schedule.lane(chat, unit, async () => {
        const scope = scopeFor(this.session, chat);
        await this.execution.dispatch(chat, { tool: unit, event }, scope, onLast(scope), this.closing);
      });
    }
  }

  // A press on a bot's button, whose writes stay with the last message whichever version it shows. waits: an earlier
  // run holds the chat (an onOutput's model call can take a minute). The same button pressed again before its waiting
  // press begins joins it: a toggle pressed twice would otherwise land as no change. answered false: no script answered.
  press(chat: string, button: { trigger: string; id: string } | { data: string } | { form: string; fields: Record<string, string | string[]> }): { waits: boolean; answered: Promise<boolean> } {
    const key = `${chat}\n${JSON.stringify(button)}`;
    const joined = this.waiting.get(key);
    if (joined) return { waits: true, answered: joined };
    const event: Event = 'trigger' in button ? { kind: 'call', name: button.trigger, id: button.id } : 'form' in button ? { kind: 'form', name: button.form, fields: button.fields } : { kind: 'button', data: button.data };
    const waits = this.schedule.busy(chat);
    const begun = () => { if (this.waiting.get(key) === answered) this.waiting.delete(key); };
    const answered: Promise<boolean> = this.execution.now(chat, event, onLast, begun).then((handled) => handled ?? false).finally(begun);
    if (waits) this.waiting.set(key, answered);
    return { waits, answered };
  }
}
