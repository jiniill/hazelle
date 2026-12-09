import { factKey, isChapter, type RecordStatus, type Staleness } from '../../engine/memory';
import type { Chapter, Fact, Memory, MemoryRecord, Source, Thread, Written } from '../../model/memory';
import type { LogEntry } from '../../runtime/models/request-log';
import type { MemoryFailure } from '../../runtime/tasks/memory';
import type { MemoryView } from '../../runtime/tasks/memory-view';
import type { GapCause } from '../../contracts/auto-diagnosis';
import { CARRIED, CHAPTER, MEMORY_BUDGET, MEMORY_GAP, MEMORY_WORKING } from '../common/words';

export const STALE = '원문 바뀜';

// Why messages leave a request, as leavingCauses names it: the composer's note shows the first cause's words and every
// cause's sentence; the memory panel says the over one beside its records.
export const LEAVING: Record<GapCause, { words: string; why: string }> = {
  working: { words: MEMORY_WORKING, why: '장기 기억을 정리하는 중이에요.' },
  failed: { words: '기억 정리 실패', why: '장기 기억 정리가 실패해서 멈췄어요. 눌러서 다시 시도할 수 있어요.' },
  tool: { words: '플러그인 응답 전', why: '장기 기억을 맡은 플러그인이 아직 응답하지 않아서 보내기 전에는 정확한 수를 알 수 없어요.' },
  off: { words: '장기 기억 꺼짐', why: '컨텍스트 한도에 맞추느라 오래된 메시지가 빠지는데, 장기 기억이 꺼져 있어요.' },
  'no-slot': { words: '프롬프트에 기억 없음', why: "프롬프트에 '장기 기억' 블록이 없거나 토글로 꺼져 있어서 기억을 보내지 않아요." },
  stale: { words: STALE, why: '원문 메시지가 수정되거나 삭제된 기록은 다시 만들 때까지 보내지 않아요.' },
  over: { words: '기록 한도 넘음', why: '모델이나 설정의 한도를 넘어서 오래된 기록부터 빠져요.' },
  forgotten: { words: '기록 삭제됨', why: '삭제한 기록의 메시지는 요청에도 기억에도 없어요.' },
  unrecorded: { words: '기록에서 빠짐', why: '이미 정리된 구간 사이에 넣은 메시지는 장기 기억에 들어가지 않아요.' },
  'no-room': { words: '컨텍스트 부족', why: '컨텍스트 한도에 맞추느라 오래된 메시지가 빠지는데, 아직 장기 기억에 없어요.' },
  unknown: { words: MEMORY_GAP, why: '오래된 메시지가 요청에서 빠지는데, 장기 기억에도 없어요.' },
};

// What the panel says of the records a request leaves out for the budget, those under a chapter left out among them;
// null when nothing is left out, when the pinned ones take the whole budget (said apart) or when no memory is sent.
// Raising 기록 is offered only while the setting, not the model's room, is what binds.
export function overNote(memory: Memory, view: Pick<MemoryView, 'records' | 'slot' | 'crowded' | 'tokens' | 'setup'>): string | null {
  const count = memory.records.filter(({ id }) => view.records.get(id) === 'over').length;
  if (!count || !view.slot || view.crowded) return null;
  const raise = view.tokens.budget < view.setup.budget ? '' : ` 설정의 '${MEMORY_BUDGET}'에서 한도를 늘릴 수 있어요.`;
  return `기록 ${count}개를 보내지 않아요. ${LEAVING.over.why}${raise}`;
}

// The failure the panel says as the job's own: under the chat's verdict a refusal is the verdict's, which its notice says once.
export const ownFailure = (failure: MemoryFailure | undefined, stuck: boolean) => (stuck && failure?.kind === 'unsaved' && failure.refused ? undefined : failure);

// The call a failed memory job made, while the request log still holds its answer to show; null otherwise.
export function answeredCall(failure: MemoryFailure, entries: readonly LogEntry[]): string | null {
  const call = 'receipt' in failure ? failure.receipt?.id : undefined;
  return entries.some(({ receipt, response }) => receipt.id === call && response !== null) ? call! : null;
}

const STATUS_WORDS: Record<RecordStatus, string> = { sent: '보냄', stale: STALE, over: '한도 넘음', forgotten: '삭제됨', chaptered: `${CHAPTER}로 보냄`, 'recall-over': '기록으로 보냄' };

export const statusWord = (status: RecordStatus | undefined, stale: Staleness | undefined) =>
  status === 'sent' && stale ? [stale === 'rendered' ? '원문 불일치' : STATUS_WORDS.stale] : status === undefined || status === 'sent' ? [] : [status === 'stale' && stale === 'records' ? '기록 바뀜' : STATUS_WORDS[status]];

// The words on a record or a chapter: what kind it is and how it stands in a request.
export function recordTags(item: MemoryRecord | Chapter, view: Pick<MemoryView, 'records' | 'stale'> | null): string[] {
  const status = view?.records.get(item.id);
  const chapter = isChapter(item);
  return [...(chapter ? [CHAPTER] : []), ...(!chapter && item.carried ? [CARRIED] : []), ...(item.pinned ? ['고정'] : []), ...(!chapter && item.recalled && status === 'sent' ? ['원문 전송'] : []), ...statusWord(status, view?.stale.get(item.id))];
}

export const recordTitle = (item: MemoryRecord | Chapter) => item.what.trim() || (isChapter(item) ? `내용 없는 ${CHAPTER}` : '내용 없는 기록');

export const recordScene = (item: Written) => [item.when, item.where].filter(Boolean).join(' · ');

// The 기록 list in chat order: a chapter in its first record's place, its records only on its page.
export function memoryRows(memory: Memory): (MemoryRecord | Chapter)[] {
  const holder = new Map(memory.chapters.flatMap((chapter) => chapter.records.map(({ id }) => [id, chapter] as const)));
  return memory.records.flatMap((record): (MemoryRecord | Chapter)[] => {
    const chapter = holder.get(record.id);
    return !chapter ? [record] : chapter.records[0]!.id === record.id ? [chapter] : [];
  });
}

export class MessagePositions {
  private messages: readonly { id: string }[] | undefined;
  private places: ReadonlyMap<string, number> = new Map();

  read(messages: readonly { id: string }[]): ReadonlyMap<string, number> {
    if (messages === this.messages) return this.places;
    this.messages = messages;
    // Streamed text and version changes do not move a source; only message identity and order invalidate the index.
    if (messages.length !== this.places.size || messages.some(({ id }, at) => this.places.get(id) !== at)) {
      this.places = new Map(messages.map(({ id }, at) => [id, at]));
    }
    return this.places;
  }
}

// A record's messages as the chat shows them now, counted from 1: the ones still there, to jump to, and how many are
// gone, which a deletion leaves until the user decides.
export function spanOf(sources: readonly Source[], positions: ReadonlyMap<string, number>): { words: string; there: string[] } {
  const there: string[] = [];
  let from = Infinity;
  let to = -Infinity;
  for (const { message } of sources) {
    const at = positions.get(message);
    if (at === undefined) continue;
    there.push(message);
    from = Math.min(from, at + 1);
    to = Math.max(to, at + 1);
  }
  const gone = sources.length - there.length;
  if (there.length === 0) return { words: `삭제된 메시지 ${gone}개`, there };
  const span = messagesAt(from, to);
  return { words: gone ? `${span} · 삭제된 메시지 ${gone}개` : span, there };
}

// A record or chapter 이어가기 brought has no message here (engine memoryCarried).
export const brought = (item: Written) => item.sources.length === 0;

const messagesAt = (from: number, to: number) => (from === to ? `${from}번째 메시지` : `${from}~${to}번째 메시지`);

// Where an item's story stands: its messages here, or for one brought, the chat it came from and its messages there
// (a chapter of such records says only that it was brought).
export function placeOf(item: MemoryRecord | Chapter, positions: ReadonlyMap<string, number>): { words: string; there: string[] } {
  if (!brought(item)) return spanOf(item.sources, positions);
  const from = isChapter(item) ? undefined : item.carried;
  return { words: from ? [from.name, ...(from.span ? [messagesAt(...from.span)] : [])].join(' · ') : CARRIED, there: [] };
}

// How many messages the chat holds after an item's last one; null when none of its messages are here.
export function messagesSince(item: Written, positions: ReadonlyMap<string, number>): number | null {
  const at = item.sources.flatMap(({ message }) => positions.get(message) ?? []);
  return at.length ? positions.size - 1 - Math.max(...at) : null;
}

// 상태 by whom it concerns, in the order each was first told of.
export function factGroups(state: readonly Fact[]): { about: string; facts: Fact[] }[] {
  const groups = new Map<string, Fact[]>();
  for (const fact of state) (groups.get(fact.about) ?? groups.set(fact.about, []).get(fact.about)!).push(fact);
  return [...groups].map(([about, facts]) => ({ about, facts }));
}

// What the latest record changed of 상태 (design §6.2, the document), null with no record. was, by factKey: the value a
// fact held before that record, for the facts that still stand as it wrote them. One the user has written since is
// theirs, and one no record had set before is new: neither is told anything.
export function lastChanges({ records, state }: Pick<Memory, 'records' | 'state'>): { record: MemoryRecord; was: ReadonlyMap<string, string> } | null {
  const at = records.findLastIndex(({ forgotten }) => !forgotten);
  const record = records[at];
  if (!record) return null;
  const before = (key: string) => {
    for (const earlier of records.slice(0, at).reverse()) {
      const change = earlier.state.findLast((each) => factKey(each) === key);
      if (change) return change.value;
    }
    return null;
  };
  const was = new Map<string, string>();
  for (const fact of state) {
    if (fact.record !== record.id) continue;
    const old = before(factKey(fact));
    if (old !== null && old !== fact.value) was.set(factKey(fact), old);
  }
  return { record, was };
}

// 안 풀린 일 in the order they opened: one whose record stayed in another chat first (model/memory Thread), the user's
// own last.
export function openThreads({ records, threads }: Pick<Memory, 'records' | 'threads'>): Thread[] {
  const places = new Map(records.map((record, at) => [record.id, at]));
  const rank = ({ opened }: Thread) => (opened === null ? records.length : (places.get(opened) ?? -1));
  return threads.toSorted((a, b) => rank(a) - rank(b));
}
