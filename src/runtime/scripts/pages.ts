import type { ChatScope } from '../../engine/render';
import type { ToolReach } from '../../engine/script-api';
import { grouped } from '../../model/fields';
import { live, type PackOwner } from '../../model/library';
import { allWritten } from '../api';
import { cardAssets } from '../library/characters';
import { packsOf } from '../chat/chat-context';
import { editedCharacter, rewritesScripts } from '../tools/hands/card';
import { cardLoreNamed, writeCardLore } from '../library/lore';
import { savedAssets } from '../tools/store';
import { listedChat } from '../tools/hands/account';
import type { ChatSummary } from '../../model/chat';
import { writePortraits } from '../tasks/likeness';
import { noteStep } from '../diagnostics/auto-diagnosis';
import type { ScriptOutcome } from './lua/event';
import type { ReadModels } from '../store/read-model';
import { onLast, type ScriptEffects } from './effects';
import type { ScriptInteractions } from './interactions';
import type { ScriptReach } from './reach';
import type { ScriptSchedule } from './schedule';
import { scopeFor, unitFor } from './selection';
import type { ObjectStore } from '../store/store';

// send: the screen's own send, null once sent or why not. rendered: a message version as the screen's display gives it
// now (at null: the greeting). place: where the screen is drawn in the window (Hazelle.Frame place). composer: where
// its composer is (Hazelle.Frame composer).
export type ScreenAt = { id: string; version: string } | null;
export type ChatScreen = {
  send(text: string): Promise<'busy' | 'failed' | null>;
  rendered(at: ScreenAt): Hazelle.Rendered | null;
  place(row?: string | null, node?: Hazelle.LayerNode): Hazelle.LayerBox | null;
  composer(): Hazelle.LayerBox | null;
};

export class ScriptPages {
  // The open chat screens, by chat (useChat).
  private readonly screens = new Map<string, ChatScreen>();
  // Who is told that a chat's screen drew its rows anew, or left (the tool host, for the frames that read them and the
  // rooms kept under them).
  private told: (chat: string, left: boolean) => void = () => {};
  // Every character's chats of a list as it was read: a plugin asks for each character's in turn.
  private readonly listed = new WeakMap<object, Map<string | null, ChatSummary[]>>();

  constructor(
    private readonly session: { store: ObjectStore; read: ReadModels },
    private readonly interactions: ScriptInteractions,
    private readonly schedule: ScriptSchedule,
    private readonly reach: ScriptReach,
    private readonly effects: ScriptEffects,
    private readonly closing: AbortSignal,
  ) {}

  pageContext(chat: string, module: string, signal?: AbortSignal): { scope: ChatScope; host: ToolReach } | null {
    return this.closing.aborted || !unitFor(this.session.store, chat, module) ? null : this.readContext(chat, signal);
  }

  // Of any chat the account has, the tool's or not: what a read of a chat past the one open stands on (Hazelle.Api read).
  readContext(chat: string, signal?: AbortSignal): { scope: ChatScope; host: ToolReach } {
    const scope = scopeFor(this.session, chat);
    // Taken as answering a press: what raised a page's call, or a frame's outside an event, cannot be told.
    return { scope, host: this.reach.host(chat, scope, signal, true) };
  }

  // A character's chats, or with null those with no character (Hazelle.Api chats). By id: an order no change of a
  // chat's own moves.
  chatsOf(character: string | null): Hazelle.ListedChat[] {
    const all = this.session.read.chats.snapshot();
    let listed = this.listed.get(all);
    if (!listed) {
      listed = grouped(all.toSorted((a, b) => (a.id < b.id ? -1 : 1)), ({ chat }) => chat.character);
      this.listed.set(all, listed);
    }
    return (listed.get(character) ?? []).map((summary) => listedChat(this.session.store, summary));
  }

  screen(chat: string, screen: ChatScreen): () => void {
    this.screens.set(chat, screen);
    return () => {
      if (this.screens.get(chat) !== screen) return;
      this.screens.delete(chat);
      this.told(chat, true);
    };
  }

  redrawn(chat: string) {
    this.told(chat, false);
  }

  onRedrawn(tell: (chat: string, left: boolean) => void) {
    this.told = tell;
  }

  rendered(chat: string, at: ScreenAt): Hazelle.Rendered | null {
    return this.screens.get(chat)?.rendered(at) ?? null;
  }

  place(chat: string, row?: string | null, node?: Hazelle.LayerNode): Hazelle.LayerBox | null {
    return this.screens.get(chat)?.place(row, node) ?? null;
  }

  composer(chat: string): Hazelle.LayerBox | null {
    return this.screens.get(chat)?.composer() ?? null;
  }

  // A tool's message as the user's (Hazelle.Chat.send): through the screen's send, never a turn of its own, so
  // translation, the bot's scripts, tools and memory run as when it is typed (as 오토파일럿's do).
  async send(chat: string, text: string, from: PackOwner, signal: AbortSignal): Promise<Hazelle.SendAnswer> {
    if (!this.screens.has(chat)) return { ok: false, reason: 'closed' };
    if (!(await this.interactions.allowed(chat, from, false, signal))) return { ok: false, reason: 'not-allowed' };
    const screen = this.screens.get(chat);
    if (!screen || signal.aborted) return { ok: false, reason: 'closed' };
    const refused = await screen.send(text);
    return refused ? { ok: false, reason: refused } : { ok: true };
  }

  // A tool's rewrite of the chat's character's card, or of the 등장인물 cast names (Hazelle.Chat.editCard), under that
  // character's card answer, which its bot's scripts share (design §6.8), and for one of its scripts its script answer too.
  async editCard(chat: string, edit: Hazelle.CardEdit, cast: string | null, from: PackOwner, signal: AbortSignal): Promise<Hazelle.CardAnswer> {
    const { store } = this.session;
    const { lore = [], assets = [], ...fields } = edit;
    const character = this.castOrCharacter(chat, cast);
    if (character === null) return { ok: false, reason: 'no-character' };
    for (const { name } of lore) {
      if (lore.filter((entry) => entry.name === name).length > 1 || cardLoreNamed(store, character, name).length > 1) throw new Error(`More than one lore entry is named ${name}`);
    }
    const held = live(store.get('character', character));
    if (!held) return { ok: false, reason: 'failed' };
    editedCharacter(held.value, fields); // throws on an edit no card takes, before the user is asked
    const joining = await savedAssets(store, from.id, assets);
    if (!(await this.interactions.mayRewrite(chat, character, from, false, signal))) return { ok: false, reason: 'not-allowed' };
    if (rewritesScripts(edit) && !(await this.interactions.mayRewriteScripts(chat, character, from, false, signal))) return { ok: false, reason: 'not-allowed' };
    if (!live(store.get('character', character)) || signal.aborted) return { ok: false, reason: 'failed' };
    const own = cardAssets(store, character);
    const fresh = joining.filter((asset) => !own.some(({ value }) => value.name === asset.name && value.file.id === asset.file.id));
    const saved = await allWritten([
      ...(Object.keys(fields).length ? [store.update('character', character, (current) => editedCharacter(current, fields))] : []),
      ...lore.map((entry) => writeCardLore(store, character, entry)),
      ...(fresh.length ? [store.batch(fresh.map((value) => ({ type: 'create', kind: 'asset', id: crypto.randomUUID(), parent: character, value })))] : []),
    ]);
    return saved.ok ? { ok: true } : { ok: false, reason: 'failed' };
  }

  // The chat's character, or the 등장인물 the id names; throws for an id the chat has none by.
  private castOrCharacter(chat: string, cast: string | null): string | null {
    const stored = live(this.session.store.get('chat', chat))?.value;
    if (cast !== null && !stored?.cast?.includes(cast)) throw new Error(`This chat has no 등장인물 by the id ${cast}`);
    return cast ?? stored?.character ?? null;
  }

  // A tool's portraits of the chat's character, or of the 등장인물 it names (Hazelle.Chat.editPortraits), under that
  // character's own card answer: they are the character's, in every chat with it. Or of a module on in the chat that
  // the tool made, under its grant to make modules.
  async editPortraits(chat: string, portraits: Hazelle.PortraitEdit[], owner: string | null, from: PackOwner, signal: AbortSignal): Promise<Hazelle.PortraitsAnswer> {
    const { store } = this.session;
    const stored = live(store.get('chat', chat))?.value;
    const made = owner !== null && stored && packsOf(store, stored).some(({ id, module }) => module && id === owner && store.get('module', id)!.value.madeBy === from.id);
    const character = made ? null : this.castOrCharacter(chat, owner);
    if (!made && character === null) return { ok: false, reason: 'no-character' };
    const allowed = made ? await this.interactions.granted(chat, from.id, 'modules', false, signal) : await this.interactions.mayRewrite(chat, character!, from, false, signal);
    if (!allowed) return { ok: false, reason: 'not-allowed' };
    if (!live(made ? store.get('module', owner) : store.get('character', character!)) || signal.aborted) return { ok: false, reason: 'failed' };
    const saved = await writePortraits(store, made ? owner : character!, portraits);
    if (saved.ok) return { ok: true, kept: saved.data };
    const reason = saved.error === 'too-many' || saved.error === 'too-large' ? saved.error : 'failed';
    noteStep(`script-portraits:${reason === 'failed' ? 'unsaved' : reason}`);
    return { ok: false, reason };
  }

  pageWrite(chat: string, module: string, outcome: ScriptOutcome): Promise<void> {
    return this.schedule.queued(chat, async () => {
      const context = this.pageContext(chat, module);
      if (!context) return;
      await this.effects.event(chat, context.scope, outcome, onLast(context.scope), { kind: 'module', id: module });
    });
  }
}
