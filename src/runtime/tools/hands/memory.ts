import { conversationBlocks } from '../../../engine/pipeline';
import type { ChatScope } from '../../../engine/render';
import type { Chat, Receipt } from '../../../model/chat';
import type { Chapter, Change, Fact, Line, Memory, MemoryRecord, Source, Thread, Written } from '../../../model/memory';
import type { ObjectStore } from '../../store/store';
import { memorySetup } from '../../tasks/memory-read';
import type { Ledger } from '../ledger';

const UNSHOWN = 'the memory panel names the model alone';
export const receiptLedger = {
  modelName: true,
  connection: 'a connection id',
  account: 'the serving account',
  calibration: UNSHOWN, id: UNSHOWN, tries: UNSHOWN, source: UNSHOWN, model: UNSHOWN, entry: UNSHOWN, state: UNSHOWN, cut: UNSHOWN, error: UNSHOWN, finishReason: UNSHOWN,
  usage: UNSHOWN, cost: UNSHOWN, replyId: UNSHOWN, firstTextMs: UNSHOWN, totalMs: UNSHOWN, cache: UNSHOWN, forecast: UNSHOWN, discount: UNSHOWN, pdf: UNSHOWN, preread: UNSHOWN,
  agents: UNSHOWN, continues: UNSHOWN, tools: UNSHOWN, toolsRefused: UNSHOWN, webSearch: UNSHOWN,
} satisfies Ledger<Receipt>;
export const sourceLedger = { message: true, version: true } satisfies Ledger<Source>;
export const lineLedger = { speaker: true, text: true } satisfies Ledger<Line>;
const writtenLedger = {
  id: true, sources: true, when: true, where: true, who: true, what: true, lines: true, outcome: true, receipt: true, from: true, at: true, edited: true, pinned: true, forgotten: true,
  print: 'a stamp of the source text; the panel tells only that it went stale',
} satisfies Ledger<Written>;
export const recordLedger = { ...writtenLedger, recalled: true, state: true, opens: true, closes: true } satisfies Ledger<MemoryRecord>;
export const chapterLedger = { ...writtenLedger, records: true } satisfies Ledger<Chapter>;
export const chapterRecordLedger = { id: true, at: 'the stamp a chapter goes stale by' } satisfies Ledger<Chapter['records'][number]>;
export const changeLedger = { about: true, field: true, value: true } satisfies Ledger<Change>;
export const factLedger = { about: true, field: true, value: true, record: true } satisfies Ledger<Fact>;
export const threadLedger = { id: 'the key the panel edits it by; a thread is named by its text', text: true, opened: true } satisfies Ledger<Thread>;
export const memoryLedger = { records: true, chapters: true, state: true, threads: true } satisfies Ledger<Memory>;
export const settingsLedger = { on: true, budget: true, window: true, batch: true, own: true } satisfies Ledger<ReturnType<typeof memorySetup>>;

// A record or a chapter as 장기 기억 shows it.
const writtenOf = ({ id, sources, when, where, who, what, lines, outcome, pinned, forgotten, edited, at, receipt, from }: Written) => ({
  id, messages: sources.map(({ message }) => message), when, where, who, what, lines: lines.map(({ speaker, text }) => ({ speaker, text })), outcome, pinned: pinned === true, forgotten: forgotten === true,
  versions: sources.map(({ version }) => version), edited: edited === true, at, model: receipt?.modelName ?? null, from: from ?? null,
});

export const memoryOf = ({ records, chapters, state, threads }: Memory): Hazelle.Memory => ({
  records: records.map((record) => ({ ...writtenOf(record), recalled: record.recalled === true, changes: record.state.map(({ about, field, value }) => ({ about, field, value })), opens: record.opens, closes: record.closes })),
  chapters: chapters.map((chapter) => ({ ...writtenOf(chapter), records: chapter.records.map(({ id }) => id) })),
  facts: state.map(({ about, field, value, record }) => ({ about, field, value, record })),
  threads: threads.map(({ text }) => text),
  openThreads: threads.map(({ text, opened }) => ({ text, record: opened })),
});

export function memorySettingsOf(store: Pick<ObjectStore, 'get'>, chat: Chat): Hazelle.Setup['memory'] {
  const { on, budget, window, batch, own } = memorySetup(store, chat);
  return { on, budget, window, batch, own };
}

export const turnOf = (scope: ChatScope, memory: boolean, turning: Hazelle.Turning): Hazelle.Turn => ({ ...turning, memory, memoryBlock: conversationBlocks(scope).some((block) => block.kind === 'slot' && block.slot === 'memory') });
