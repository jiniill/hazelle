import type { GapCause } from '../../contracts/auto-diagnosis';
import { memoryBudget, memoryCarried, rawParts, speakersOf, type Carry, type ChatRead, type RecordStatus, type Staleness, type Standing } from '../../engine/memory';
import type { Assembled, MemoryRead } from '../../engine/pipeline';
import type { ChatScope } from '../../engine/render';
import type { Chat } from '../../model/chat';
import type { Memory } from '../../model/memory';
import { asSent, promptBudget, scopeOf } from '../chat/chat-context';
import { chatMemory, memorySetup, shownOf, type MemorySetup } from './memory-read';
import type { Remembering } from './memory';
import type { Session } from '../session';
import { withForecast } from '../chat/turn-context';
import type { ChatTexts } from '../evaluation/evaluation-core';

type Reader = Pick<Session, 'store' | 'read'>;
type Forecaster = Reader & Pick<Session, 'scriptTurns' | 'tokens' | 'additions'>;
type Asker = 'memory' | 'view' | 'carry' | 'resume';
export type ChatSent = Omit<ChatTexts, 'texts'> & { chat: Chat; scope: ChatScope; read: ChatRead; memory: Memory | null };

async function readSent({ store }: Reader, id: string, asker: Asker, chat: Chat, scope: ChatScope, signal?: AbortSignal, forecast?: MemoryRead['forecast']): Promise<ChatSent | { kind: 'tokenizer' }> {
  const built = forecast?.memory?.kind === 'built-in' ? forecast.memory : null;
  const shown = built?.shown ?? shownOf(scope.messages);
  // A resumed answer is checked against the messages alone.
  const memory = asker === 'resume' ? null : built?.memory ?? chatMemory(store, id);
  const budget = memoryBudget(memorySetup(store, chat).budget, forecast ? forecast.budget : promptBudget(store, chat));
  const result = await store.evaluation.read({ asker: asker === 'resume' ? 'memory' : asker, chat: id }, scope, memory && { memory, shown, budget, forecast }, signal);
  if ('kind' in result) return result;
  const { texts, ...counts } = result;
  return { ...counts, chat, scope, memory, read: { shown, roles: scope.messages.map(({ role }) => role), speakers: speakersOf(scope), texts } };
}

export async function chatSent(session: Reader, id: string, asker: Asker, signal?: AbortSignal): Promise<ChatSent | { kind: 'tokenizer' } | null> {
  if (signal?.aborted) return null;
  if (!(await session.store.projections.evaluate(id)) || signal?.aborted) return null;
  const stored = session.store.get('chat', id);
  const model = session.read.chat(id).snapshot();
  if (!stored || !model) return null;
  const messages = asSent(session.store, stored.value, model.messages);
  const scope = scopeOf(session, id, stored.value, messages);
  return readSent(session, id, asker, stored.value, scope, signal);
}

// The panel and a check for new records both need to know what the next answer would send.
export async function readMemory(session: Forecaster, id: string, asker: 'view' | 'memory', signal?: AbortSignal) {
  const plan = await withForecast(session, id, { kind: 'answer' }, signal, null, ({ turn, input }) => {
    const { scope, ...forecast } = input;
    return readSent(session, id, asker, turn.chat, scope, signal, forecast);
  });
  // No model, persona or usable route: the stored memory is still readable.
  return plan ?? chatSent(session, id, asker, signal);
}

// slot reports actual prompt reachability, false for unsendable chats. Edited/pinned stale records remain sent.
// Token budgets are request-clamped; raw counts split waiting text from the recent window.
export type MemoryView = {
  memory: Memory;
  setup: MemorySetup;
  slot: boolean;
  records: ReadonlyMap<string, RecordStatus>;
  stale: ReadonlyMap<string, Staleness>;
  tokens: { used: number; budget: number; state: number; stateLimit: number; waiting: number; recent: number };
  crowded: boolean;
};

export async function memoryView(session: Forecaster, chat: string, signal?: AbortSignal): Promise<MemoryView | null> {
  const sent = await readMemory(session, chat, 'view', signal);
  if (!sent || 'kind' in sent) return null;
  const setup = memorySetup(session.store, sent.chat);
  const held = sent.standing!;
  const { waiting, recent } = rawParts(sent.tokens, held.covered, setup.window);
  return {
    memory: sent.memory!,
    setup,
    slot: sent.slot,
    records: held.status,
    stale: held.stale,
    tokens: { ...held.tokens, waiting, recent },
    crowded: held.crowded,
  };
}

// 이어가기 before it is made (chat-log carryChat). left: how many messages the chat's records stand for, which would
// stay behind; tail: the ones after them, which go word for word when asked. stale: the records and chapters that do
// not read as their messages do now, which carrying would make read as fresh.
export type CarryStart = { left: number; tail: { messages: number; tokens: number }; stale: ReadonlySet<string> };

export async function carryStart(session: Pick<Session, 'store' | 'read'>, chat: string, signal?: AbortSignal): Promise<CarryStart | null> {
  const sent = await chatSent(session, chat, 'carry', signal);
  if (!sent || 'kind' in sent) return null;
  const { covered, status, stale } = sent.standing!;
  const tail = sent.tokens.slice(covered);
  return { left: covered, tail: { messages: tail.length, tokens: tail.reduce((sum, each) => sum + each, 0) }, stale: new Set([...stale.keys(), ...[...status].flatMap(([id, at]) => (at === 'stale' ? [id] : []))]) };
}

// What the chat it makes would send of the memory picked: no message of its own stands under a carried record, so
// its first request sends this whatever comes with it.
export type CarrySends = { tokens: Standing['tokens']; records: ReadonlyMap<string, RecordStatus> };

export async function carrySends(session: Pick<Session, 'store'>, chat: string, picked: Carry, signal?: AbortSignal): Promise<CarrySends | null> {
  const stored = session.store.get('chat', chat);
  if (!stored) return null;
  const budget = memoryBudget(memorySetup(session.store, stored.value).budget, promptBudget(session.store, stored.value));
  const memory = memoryCarried(chatMemory(session.store, chat), picked, '', new Map());
  const texts = await session.store.evaluation.read({ asker: 'carry', chat }, scopeOf(session, chat, stored.value, []), { memory, shown: [], budget }, signal);
  if ('kind' in texts) return null;
  return { tokens: texts.standing!.tokens, records: texts.standing!.status };
}

export const leaving = (prompt: Assembled): number => (prompt.memory?.missing ?? 0) + prompt.dropped;

// Every reason that holds now. The first names the warning, so what ends by itself comes before what waits for the user.
export function leavingCauses({ memory, dropped }: Pick<Assembled, 'memory' | 'dropped'>, chat: string, { running, failed, chapterFailed }: Pick<Remembering, 'running' | 'failed' | 'chapterFailed'>): GapCause[] {
  const missing = memory?.missing ?? 0;
  const recorded = memory?.by === null ? memory : null;
  const causes: GapCause[] = [];
  if (running.has(chat)) causes.push('working');
  if (failed.has(chat) || chapterFailed.has(chat)) causes.push('failed');
  // Before a plugin's first answer on this page the forecast has none of its text, so it cannot say what will be sent.
  if (memory?.by != null && memory.covered === 0 && dropped > 0) causes.push('tool');
  if (!memory && dropped > 0) causes.push('off');
  if (memory && !memory.slot && missing > 0) causes.push('no-slot');
  if (missing > 0 && recorded?.slot) {
    if (recorded.records.stale > 0) causes.push('stale');
    if (recorded.records.over > 0) causes.push('over');
    if (recorded.records.forgotten > 0) causes.push('forgotten');
    if (recorded.unrecorded > 0) causes.push('unrecorded');
  }
  if (memory && memory.by === null && dropped > 0) causes.push('no-room');
  return causes.length ? causes : ['unknown'];
}
