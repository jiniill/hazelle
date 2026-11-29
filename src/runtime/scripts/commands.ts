import type { Event, ToolEvent } from '../../engine/script-api';
import { live } from '../../model/library';
import type { ReadModels } from '../store/read-model';
import { onLast } from './effects';
import type { ScriptExecution } from './execution';
import type { ScriptInteractions } from './interactions';
import type { Paid } from './reach';
import type { ScriptSchedule } from './schedule';
import { atOf, scopeFor, unitFor } from './selection';
import { replyMessage } from '../chat/chat-log';
import { withTurn, type Turn } from '../chat/talk';
import { noteStep } from '../diagnostics/auto-diagnosis';
import type { ObjectStore } from '../store/store';
import type { Tools } from '../tools/facade';
import { toolsOf } from '../tools/store';

export class ScriptCommands {
  // Presses queued behind an earlier run and not begun, by chat and button.
  private readonly waiting = new Map<string, Promise<boolean>>();
  // By chat and plugin, the illustrating under way. again: it was told once more meanwhile.
  private readonly ahead = new Map<string, { ended: Promise<void>; again: boolean }>();

  constructor(
    private readonly session: { store: ObjectStore; read: ReadModels },
    private readonly tools: Pick<Tools, 'items' | 'actions'>,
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

  // A //@action item pressed on message: its writes stay with that message, whichever version it shows.
  action(chat: string, module: string, item: string, message: string): Promise<void> {
    const unit = unitFor(this.session.store, chat, module);
    if (!unit || !this.tools.actions(module).some((each) => each.id === item)) return Promise.resolve();
    return this.schedule.lane(chat, unit, async () => {
      const scope = scopeFor(this.session, chat);
      const at = atOf(scope, message);
      if (at) await this.execution.dispatch(chat, { tool: unit, event: { kind: 'action', item, message: at } }, scope, { version: at.version, stays: true }, this.closing);
    });
  }

  // The chat's 삽화 handed to the plugin that holds it (runtime/tasks/illustrate), in the plugin's line, so after its
  // reply handler. Its writes stay with the message. gone: the plugin, the message or that version of it is no longer
  // there; failed: the handler threw or was stopped.
  illustrate(chat: string, module: string, of: { message: string; version: string }, ask: Omit<Hazelle.Illustrate, 'message'>, run: { paid: Paid; progress(text: string): void; signal: AbortSignal }): Promise<'done' | 'failed' | 'gone'> {
    const unit = unitFor(this.session.store, chat, module);
    if (!unit) return Promise.resolve('gone');
    const { store } = this.session;
    // One that would hold it too is told once who does, as with the memory slot.
    for (const other of toolsOf(store, store.get('chat', chat)!.value)) {
      if (other.module !== module && other.tool.manifest.uses.includes('illustrate') && store.get('module', other.module)?.value.takesIllustrate) this.interactions.tell(chat, 'illustrate-held', { kind: 'illustrate-held', by: unit.tool.manifest.displayName }, { kind: 'module', id: other.module });
    }
    let ended: 'done' | 'failed' | 'gone' = 'gone';
    return this.schedule.lane(chat, unit, async () => {
      await this.ahead.get(`${chat}:${module}`)?.ended;
      const scope = scopeFor(this.session, chat);
      const at = atOf(scope, of.message);
      if (at?.version !== of.version) return;
      ended = 'done';
      await this.execution.dispatch(chat, { tool: unit, event: { kind: 'illustrate', ask: { message: at, ...ask } }, progress: run.progress, paid: run.paid, failed: () => { ended = 'failed'; } }, scope, { version: at.version, stays: true }, AbortSignal.any([this.closing, run.signal]));
    }).then(() => ended);
  }

  // The plugin that holds the chat's 삽화 told ahead of a reply still being written (runtime/tasks/illustrate), beside
  // the turn and off the plugin's line, so that only its illustrate waits for it. One runs at a time for a plugin in a
  // chat; told again meanwhile, it runs once more with what told then answers, null once that reply is no longer written.
  illustrating(chat: string, module: string, told: () => (Omit<Hazelle.Illustrating, 'message'> & { turn: Turn }) | null) {
    const key = `${chat}:${module}`;
    const under = this.ahead.get(key);
    if (under) { under.again = true; return; }
    const run = { again: true, ended: Promise.resolve() };
    this.ahead.set(key, run);
    run.ended = (async () => {
      try {
        while (run.again && !this.closing.aborted) {
          run.again = false;
          const unit = unitFor(this.session.store, chat, module);
          const heard = told();
          if (!unit || !heard) return;
          const { turn, ...ask } = heard;
          const scope = scopeFor(this.session, chat);
          const message = replyMessage(turn.reply);
          const index = withTurn(this.session.store.foldedChat(chat).messages, turn, chat).findIndex(({ id }) => id === message) - (scope.greeting === null ? 0 : 1);
          const began = performance.now();
          let outcome = 'done';
          await this.execution.dispatch(chat, { tool: unit, event: { kind: 'illustrating', ask: { message: { index, id: message, version: turn.reply.id }, ...ask } }, paid: { spend: false, unpaid: () => { outcome = 'costs'; } }, failed: () => { outcome = 'failed'; } }, scope, null, this.closing);
          noteStep(`illustrate-ahead:${outcome}`, performance.now() - began);
        }
      } finally {
        this.ahead.delete(key);
      }
    })().catch((error: unknown) => this.interactions.report(chat, error, { kind: 'module', id: module }));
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

  private toTools(chat: string, event: Extract<ToolEvent, { kind: 'change' | 'branch' }>) {
    const stored = live(this.session.store.get('chat', chat));
    if (!stored || this.closing.aborted) return;
    for (const unit of toolsOf(this.session.store, stored.value)) {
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
