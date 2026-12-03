import { cacheRecurrence as recurrence, cacheShortfall as shortfall, readReach } from '../../engine/cache-history';
import type { Assembled } from '../../engine/pipeline';
import type { ChatScope } from '../../engine/render';
import type { CacheDiagnosis, CacheShortfall, CacheText, Forecast } from '../../model/cache';
import { calls, type Message, type Receipt } from '../../model/chat';
import type { Evaluation } from '../evaluation/evaluation';
import type { LogEntry } from '../models/request-log';
import { tokenProjection } from '../models/token-calibration';

export const needsDiagnosis = (forecast: Forecast) => !!forecast.against?.broken || forecast.parts.some(({ change }) => change !== null) || forecast.removed.length > 0;

export function diagnoseCache(evaluation: Evaluation, chat: string, scope: ChatScope, forecast: Forecast, before: LogEntry | null, prompt: Assembled, wire: CacheText, signal?: AbortSignal, rewritten?: number[], plugins?: string[]): Promise<CacheDiagnosis | null> {
  if (!needsDiagnosis(forecast)) return Promise.resolve(null);
  return evaluation.cacheDiagnosis(chat, scope, { forecast, before: before && { prompt: before.prompt, wire: before.wire }, after: { prompt, wire, ...(rewritten && { rewritten }), ...(plugins && { plugins }) } }, signal).catch(() => null);
}

// The chat's reply calls, newest first, each once, at the earliest version that holds it.
export function replyCalls(messages: Message[]): { at: number; receipt: Receipt }[] {
  const receipts = new Map<string, { at: number; order: number; receipt: Receipt }>();
  for (const message of messages) {
    if (message.role !== 'assistant') continue;
    for (const version of message.versions) {
      for (const receipt of version.receipt ? calls(version.receipt) : []) {
        const old = receipts.get(receipt.id);
        if (!old || version.at < old.at) receipts.set(receipt.id, { at: version.at, order: old?.order ?? receipts.size, receipt });
      }
    }
  }
  return [...receipts.values()].sort((a, b) => b.at - a.at || b.order - a.order).map(({ at, receipt }) => ({ at, receipt }));
}

export const cacheRecurrence = (replies: ReturnType<typeof replyCalls>) => recurrence(replies.map(({ receipt }) => receipt), (receipt) => cacheShortfall(receipt)?.short ?? null);

// The tokens of a reply's forecast read that the provider clearly did not read, in the forecast's own count.
export function cacheMissed(call: Pick<Receipt, 'forecast' | 'usage' | 'calibration'>): number {
  const short = cacheShortfall(call);
  return short?.short ? Math.min(call.forecast!.read, Math.round((short.expected - short.actual) / (short.ratio ?? 1))) : 0;
}

export const cacheShortfall = (receipt: Pick<Receipt, 'forecast' | 'usage' | 'calibration'>) => shortfall(receipt.forecast, receipt.usage?.cachedInputTokens ?? null, receipt.calibration ? tokenProjection(receipt.calibration, receipt.usage).ratio : null);

// Where the provider stopped reading, from the call's wire text this page kept; null without it (a reload) or when the
// read covers the whole send.
export function shortfallPlace(entry: LogEntry | null, short: CacheShortfall) {
  const { wire, prompt } = entry ?? {};
  if (!wire || !prompt) return null;
  const at = readReach(wire.map(({ index }) => prompt.parts[index]!), short);
  return at === null ? null : { from: prompt.parts[wire[at]!.index]!.from, role: prompt.messages[wire[at]!.index]!.role };
}
