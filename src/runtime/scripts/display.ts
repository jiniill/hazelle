import { sameJson } from '../../model/fields';
import type { LuaRunner } from './binding';
import type { Display } from '../../engine/display';
import type { DisplayBatch, Displayed, Script } from '../../engine/lua/run';
import type { Snapshot } from '../../engine/lua/state';
import type { ChatScope, Missed } from '../../engine/render';
import { shown, type Chat, type Message, type Writes } from '../../model/chat';
import type { UnfoundAssets } from '../files/assets';
import { EvaluationFailed, EvaluationStopped, EvaluationStuck } from '../evaluation/evaluation';
import { noteStep } from '../diagnostics/auto-diagnosis';

import { luaSnapshot, luaStanding } from './lua/snapshot';
import { scriptsOf } from './selection';
import type { ScriptExecution } from './execution';
import { onLast, type ScriptEffects } from './effects';
import { noOutcome } from './binding';
import type { ToolUnit } from '../../model/tool';
import type { ObjectStore } from '../store/store';
import { displayScope, packsOf, pinned } from '../chat/chat-context';

// tools: those that may answer showing, run over each stretch after the Lua (ScriptExecution.showing).
type Pass = { revision: number; generation: number; scripts: Script[]; tools: ToolUnit[]; chat: Chat; messages: Message[]; scope: ChatScope; snapshot: Snapshot; items: Missed[]; remaining: number; installed: boolean; view: Display; signal?: AbortSignal };
// generation: the number its passes are stamped with, new whenever the basis is or reloadDisplay asks, and never used
// twice, so a stretch begun under an older one lands as a last result and never as a fresh one.
type Basis = { parts: string[]; generation: number };
// How long one stretch of a pass may hold the worker, which the chat's other Lua (a send, a button) waits behind. A
// script that reads the whole chat for every message takes a third of a second each on a long chat (measured
// 2026-10-02), so a pass is cut into stretches of about this long, sized by how the last one went.
const STRETCH_MS = 200;
const STRETCH_MOST = 512;
// How many times running a chat's passes may keep what they wrote with none between that wrote nothing: a listener
// that writes anew on every pass (a counter) would otherwise save, be passed again and save without end.
const KEPT_RUN = 3;


// The open chats' displays with the bot's Lua editDisplay pass laid over them (design §6.8). Pending rows keep their
// last result until a new pass lands; rows with no result wait empty when the bot listens. Completion patches only
// the display stage on that same semantic input revision, never its input/output/CBS history.
export class ScriptDisplay {
  private readonly listeners = new Map<string, Set<(display?: Display) => void | Promise<void>>>();
  private readonly passes = new Map<string, Pass>();
  private readonly running = new Set<string>();
  private readonly bases = new Map<string, Basis>();
  // Each shown chat's character, which its unfound asset names are told under.
  private readonly characters = new Map<string, string | null>();
  private runner: Promise<LuaRunner> | null = null;
  private revisions = 0;
  private generations = 0;
  // Whether each script, by its code, holds an editDisplay listener, as its engine said when a pass asked. Only the
  // engine decides who takes part: a listener may be registered under a computed name, which the source does not show.
  private readonly listens = new Map<string, boolean>();
  // The displays asked for and not answered yet, by chat.
  private readonly asked = new Map<string, number>();
  // What the passes of the rows that show a chat's present state (its last message, its greeting) wrote, by version,
  // until settle keeps it; and how many times running each chat's were kept.
  private readonly wrote = new Map<string, Map<string, Writes>>();
  private readonly kept = new Map<string, number>();

  private readonly stopReload: () => void;

  constructor(
    private readonly store: ObjectStore,
    private readonly open: () => Promise<LuaRunner>,
    private readonly report: (chat: string, result: Displayed | unknown) => void,
    private readonly unfound: UnfoundAssets,
    private readonly tools: Pick<ScriptExecution, 'showers' | 'showing'>,
    private readonly effects: Pick<ScriptEffects, 'subscribeReload' | 'event'>,
  ) {
    this.stopReload = effects.subscribeReload((chat) => this.stale(chat));
  }

  subscribe(chat: string, listener: (display?: Display) => void | Promise<void>) {
    const listeners = this.listeners.get(chat) ?? new Set();
    this.listeners.set(chat, listeners.add(listener));
    return () => {
      listeners.delete(listener);
      if (listeners.size) return;
      this.listeners.delete(chat);
      this.release(chat);
    };
  }

  close() {
    this.stopReload();
    for (const chat of this.listeners.keys()) this.release(chat);
    this.listeners.clear();
  }

  // A display asked for and not answered yet may be another screen's, taking the chat over as its page is mounted
  // again (it asks before it listens): what it stands on is not this leave's to drop. It releases the chat itself
  // when it lands with nobody listening.
  private release(chat: string) {
    if (this.asked.has(chat)) return;
    const pass = this.passes.get(chat);
    if (pass) void this.runner?.then((runner) => runner.forgetDisplay(chat, pass.revision));
    this.passes.delete(chat);
    this.bases.delete(chat);
    this.wrote.delete(chat);
    this.kept.delete(chat);
    this.characters.delete(chat);
    this.store.evaluation.forget({ asker: 'screen', chat });
  }

  async display(id: string, chat: Chat, messages: Message[], screen: ChatScope['screen'], signal?: AbortSignal): Promise<Display> {
    this.asked.set(id, (this.asked.get(id) ?? 0) + 1);
    try {
      return await this.pass(id, chat, messages, screen, signal);
    } finally {
      const left = this.asked.get(id)! - 1;
      if (left) this.asked.set(id, left);
      else {
        this.asked.delete(id);
        if (!this.listeners.has(id)) this.release(id);
      }
    }
  }

  private async pass(id: string, chat: Chat, messages: Message[], screen: ChatScope['screen'], signal?: AbortSignal): Promise<Display> {
    const revision = ++this.revisions;
    this.characters.set(id, chat.character);
    const reader = { store: this.store };
    const scope = { ...displayScope(reader, id, chat, messages), screen };
    const take = pinned(reader, chat);
    const all = scriptsOf(packsOf(this.store, chat));
    const scripts = all.filter(({ code }) => this.listens.get(code) !== false);
    const tools = this.tools.showers(chat);
    if (!scripts.length && !tools.length) {
      const previous = this.passes.get(id);
      if (previous) void this.runner?.then((runner) => runner.forgetDisplay(id, previous.revision));
      this.passes.delete(id);
      return this.told(id, (await this.store.evaluation.display({ asker: 'screen', chat: id }, scope, take, signal)).display);
    }
    // Until an engine has answered, its script is passed all the same, and the source is only a guess at what to show
    // meanwhile: one that names the hook waits empty as a listening one does, any other shows its text as it is.
    const waits = scripts.some(({ code }) => this.listens.get(code) ?? code.includes('editDisplay'));
    const standing = luaStanding(scope);
    const { character, persona } = standing;
    // Of all the bot's scripts, not only those passed: an engine's answer takes its script out of the passes and must
    // not make the others' results stale.
    const generation = this.generation(id, [String(all.length), ...all.map(({ code }) => code), String(tools.length), ...tools.map(({ module, tool }) => `${module}:${tool.file.id}`), ...standing.globals.flat(), character.name, character.description, character.firstMessage, persona.name, persona.description, standing.note]);
    const { display, work } = await this.store.evaluation.display({ asker: 'screen', chat: id }, scope, take, signal, { waits, generation, revision });
    if (!this.listeners.has(id) || signal?.aborted) return this.told(id, display);
    const wrote = this.wrote.get(id);
    if (wrote) for (const item of work?.items ?? []) if (!item.translated) wrote.delete(item.version);
    this.settle(id, chat, messages, scope);
    if (work) {
      this.passes.set(id, { revision, generation, scripts, tools, chat, messages, scope, snapshot: luaSnapshot(scope, standing, work.staged, work.start), items: work.items, remaining: work.items.length, installed: false, view: display, signal });
      this.drain(id);
    } else this.passes.delete(id);
    return this.told(id, display);
  }

  // Risu keeps what editDisplay writes at once, in the chat's one bag, and bots set their state up there (a greeting's
  // picker that the same message's CBS then reads). Here a write stands on a message, so only the rows that show the
  // present state keep theirs, where a press's stand: on the last message, the last message's before the greeting's.
  // Not before the store holds what the pass read: a reply still being written is no message yet, and a press saved
  // since has the last word.
  private settle(id: string, chat: Chat, messages: Message[], scope: ChatScope) {
    const held = this.wrote.get(id);
    if (!held) return;
    const present = new Set([scope.messages.at(-1)?.id, scope.greeting === null ? undefined : scope.messages[0]?.id]);
    for (const version of held.keys()) if (!present.has(version)) held.delete(version);
    if (!held.size) return;
    const writes = [...present].flatMap((version) => held.get(version!) ?? []);
    if (!writes.length) {
      this.wrote.delete(id);
      this.kept.delete(id);
      return;
    }
    if (!this.stored(id, chat, messages)) return;
    this.wrote.delete(id);
    const run = (this.kept.get(id) ?? 0) + 1;
    this.kept.set(id, run);
    noteStep(run > KEPT_RUN ? 'display-writes:held' : 'display-writes:kept', writes.length);
    if (run > KEPT_RUN) return;
    void this.effects.event(id, scope, { ...noOutcome(), writes }, onLast(scope), null);
  }

  // Whether the store's chat is the one read, as far as its state goes: the same versions shown, with the same writes.
  private stored(id: string, chat: Chat, messages: Message[]): boolean {
    if (this.store.scopeState(id) !== 'loaded') return false;
    const now = this.store.foldedChat(id).messages;
    const state = (message: Message) => {
      const { id, before, after, byHand } = shown(message);
      return [id, before, after, byHand, message.after];
    };
    return sameJson(this.store.get('chat', id)?.value.variables, chat.variables) && now.length === messages.length && now.every((message, at) => sameJson(state(message), state(messages[at]!)));
  }

  private told(chat: string, shown: Display): Display {
    if (shown.stopped) this.report(chat, shown.stopped);
    const character = this.characters.get(chat);
    if (character) this.unfound.add(character, shown.unfound);
    return shown;
  }

  // reloadDisplay: every pass of the chat is made again, its last result shown until then.
  stale(chat: string) {
    const basis = this.bases.get(chat);
    if (basis) basis.generation = ++this.generations;
    void this.tell(chat);
  }

  private generation(chat: string, parts: string[]): number {
    const had = this.bases.get(chat);
    if (had && had.parts.length === parts.length && had.parts.every((part, at) => part === parts[at])) return had.generation;
    const basis = { parts, generation: ++this.generations };
    this.bases.set(chat, basis);
    return basis.generation;
  }

  // One stretch at a time per chat, of the latest pass landed, which the screen shows (ChatScreenRead asks for one at a
  // time): its newest messages, which are the ones on screen. A stretch of a pass replaced meanwhile is not shown, but
  // its results are held (Evaluator) and shown by the passes after it, so a reply being written shows them as it grows.
  // The installed queue owns remaining work; a completion never redisplays the history to rediscover it.
  private drain(chat: string) {
    if (this.running.has(chat)) return;
    this.running.add(chat);
    void (async () => {
      let size = 8;
      let rebuilt = false;
      for (;;) {
        const pass = this.passes.get(chat);
        if (!pass || !pass.remaining || pass.signal?.aborted || !this.listeners.has(chat)) break;
        const from = Math.max(0, pass.remaining - size);
        const items = pass.items.slice(from, pass.remaining);
        const began = performance.now();
        let batch: DisplayBatch;
        try {
          if (pass.scripts.every(({ code }) => this.listens.get(code) === false)) batch = { texts: items.map((item) => item.text), writes: [], listening: pass.scripts.map(() => false), errors: [], missing: [], from, remaining: from };
          else {
            const runner = await (this.runner ??= this.open());
            if (!pass.installed) {
              await runner.installDisplay(chat, pass.revision, pass.scripts, pass.snapshot, pass.items.slice(0, pass.remaining));
              pass.installed = true;
            }
            batch = await runner.display(chat, pass.revision, size);
          }
          this.report(chat, batch);
          batch.listening.forEach((listening, at) => this.listens.set(pass.scripts[at]!.code, listening));
          if (this.passes.get(chat) === pass) {
            const { messages, greeting } = pass.scope;
            const present = new Set([messages.at(-1)?.id, greeting === null ? undefined : messages[0]?.id]);
            const wrote = this.wrote.get(chat) ?? new Map<string, Writes>();
            batch.writes.forEach((writes, at) => {
              // What a translation's pass writes is its own display's to read, never the chat's to keep.
              const { version, translated } = items[at]!;
              if (present.has(version) && !translated) this.wrote.set(chat, wrote.set(version, writes));
            });
            this.settle(chat, pass.chat, pass.messages, pass.scope);
          }
          if (pass.tools.length) {
            const lua = batch;
            batch = { ...lua, texts: await this.tools.showing(chat, pass.tools, pass.scope, pass.items.slice(lua.from, lua.from + lua.texts.length).map((item, at) => ({ version: item.version, text: lua.texts[at]!, translated: item.translated === true }))) };
          }
        } catch (error) {
          // A pass that cannot be made shows the texts as they were, rather than nothing.
          this.report(chat, error);
          pass.installed = false;
          batch = { texts: items.map((item) => item.text), writes: [], listening: [], errors: [], missing: [], from, remaining: from };
        }
        size = Math.min(STRETCH_MOST, Math.max(1, Math.round((STRETCH_MS * items.length) / Math.max(1, performance.now() - began))));
        pass.remaining = batch.remaining;
        const rows = pass.items.slice(batch.from, batch.from + batch.texts.length).map((item, at) => ({ version: item.version, text: item.text, stamp: item.stamp, shown: batch.texts[at]!, wrote: batch.writes[at] ?? [], ...(item.translated && { translated: true as const }) }));
        const current = () => !pass.signal?.aborted && this.passes.get(chat) === pass && this.listeners.has(chat);
        try {
          const patch = await this.store.evaluation.patch({ asker: 'screen', chat }, pass.revision, pass.generation, rows);
          if (!current()) continue;
          if (!patch) throw new EvaluationFailed('The worker lost the current display');
          const texts = pass.view.texts.slice();
          const drawn = pass.view.drawn.slice();
          const boxes = pass.view.boxes.slice();
          const translated = pass.view.translated.slice();
          for (const row of patch.rows) {
            if (row.translated) translated[row.index] = { text: row.text, boxes: row.boxes };
            else { texts[row.index] = row.text; drawn[row.index] = row.drawn; boxes[row.index] = row.boxes; }
          }
          pass.view = { ...pass.view, texts, translated, drawn, boxes, css: patch.css, pass: patch.pass, unfound: patch.unfound, sized: patch.sized, stopped: patch.stopped };
          await this.tell(chat, this.told(chat, pass.view));
        } catch (error) {
          if (!current()) continue;
          // A stuck patch whose chat was judged is said by the composer; a chat not saved yet cannot be judged from here.
          if (error instanceof EvaluationStopped || (error instanceof EvaluationStuck && this.store.projections.verdict(chat) !== null)) continue;
          // A worker lost before or during this patch leaves the current rows waiting forever.
          // Rebuild once from the screen's latest inputs, keeping stuck jobs under their own verdict.
          if (rebuilt || !(error instanceof EvaluationFailed) || error instanceof EvaluationStuck) {
            this.report(chat, error);
            break;
          }
          rebuilt = true;
          pass.remaining = 0;
          await this.tell(chat);
        }
        if (!pass.remaining) {
          pass.items = [];
          if (pass.scripts.every(({ code }) => this.listens.get(code) === false)) void this.runner?.then((runner) => runner.forgetDisplay(chat, pass.revision));
        }
      }
    })().finally(() => this.running.delete(chat));
  }

  private async tell(chat: string, display?: Display) {
    await Promise.all([...this.listeners.get(chat) ?? []].map((listener) => listener(display)));
  }
}
