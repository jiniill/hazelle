import { useEffect, useMemo, useRef, useState } from 'react';
import type { CacheDiagnosis, CachePrescription, CacheRecurrence, Forecast, WireMessage } from '../../model/cache';
import { cacheRecurrence, diagnoseCache, needsDiagnosis, replyCalls } from '../../runtime/diagnostics/cache-diagnosis';
import { priceCachePrescriptions } from '../../runtime/diagnostics/cache-prescriptions';
import type { Chat } from '../../model/chat';
import type { Memory } from '../../model/memory';
import type { Route } from '../../runtime/models/assignment';
import { breakCost, forecast, lastCache, prior } from '../../runtime/diagnostics/cache';
import { autoDiagnose } from '../../runtime/diagnostics/auto-diagnosis';
import { autoChat, cacheCause, cacheFacts } from '../../runtime/diagnostics/diagnostic-state';
import { leaving, leavingCauses } from '../../runtime/tasks/memory-view';
import type { Shown } from '../../runtime/chat/talk';
import type { SentRequest } from '../../runtime/models/request-log';
import { cacheSend, forecastChanges, forecastSend, previewRequest, type Sending, type Unsendable, type Unsaved } from '../../runtime/chat/turn-context';
import { useLab } from '../common/labs';
import { useSession } from '../session';

const SETTLE_MS = 400;

// unseen: the pictures the chat's messages hold that the model, seeing none, is not sent (engine/pipeline Assembled).
export type SendNotes = { cache: CacheNotes; leaving: number | null; unseen: number; sending: Sending | Unsendable | null | undefined; request: () => SentRequest | null };

// next undefined means pending; prescription null means evaluation failed, [] means no qualifying fix.
// until is null without a cache's known end. Keep draft forecast/model/pricing paired; recurrence and replies use stored
// prior receipts. was: the last call's parts the forecast is made against.
export type CacheNotes = { until: number | null; recurrence: CacheRecurrence; replies: ReturnType<typeof replyCalls>; next: { forecast: Forecast; was: WireMessage[] | null; diagnosis: CacheDiagnosis | null | undefined; prescriptions: CachePrescription[] | null | undefined; cost: ReturnType<typeof breakCost>; route: Route } | null | undefined };

// The draft is read again after a store change it can follow settles, so an edit to the prompt, a lorebook or the model
// shows in the forecast while it is open. unsaved: a new chat not saved yet, forecast as its first save will write it.
export function useSendNotes(id: string, unsaved: Unsaved | null, chat: Chat, messages: Shown[], memory: Memory | null, draftKey: string, threads: readonly string[], busy: boolean): SendNotes {
  const session = useSession();
  const guard = useLab('cacheguard');
  const last = useMemo(() => lastCache(messages), [messages]);
  const [next, setNext] = useState<CacheNotes['next']>(undefined);
  const [sending, setSending] = useState<SendNotes['sending']>(undefined);
  const [left, setLeft] = useState<number | null>(null);
  const gap = useRef<{ chat: string; since: number; most: number } | null>(null);

  useEffect(() => {
    if (busy) {
      setNext(undefined);
      setSending(undefined);
      return setLeft(null);
    }
    let text = session.drafts.text(draftKey);
    let stopRun = () => {};
    const run = () => {
      stopRun();
      const controller = new AbortController();
      const timer = window.setTimeout(() => forecastOnce(controller), SETTLE_MS);
      stopRun = () => {
        controller.abort();
        window.clearTimeout(timer);
      };
    };
    const forecastOnce = (controller: AbortController) => {
      // A message sent translated goes out as its translation, which is not made yet, so it stands in as typed. Nothing
      // typed sends 응답 받기.
      void forecastSend(session, id, { ...(text.trim() ? { kind: 'send', text } : { kind: 'answer' }), threads }, controller.signal, 'forecast', unsaved).then((result) => {
        if (controller.signal.aborted) return;
        setSending(result);
        const sending = result && 'turn' in result ? result : null;
        const count = sending && leaving(sending.prompt);
        setLeft(count);
        const work = session.memory.snapshot();
        if (sending && count) {
          if (gap.current?.chat !== id) gap.current = { chat: id, since: Date.now(), most: 0 };
          gap.current.most = Math.max(gap.current.most, count);
          autoDiagnose({ event: 'memory-gap', detail: leavingCauses(sending.prompt, id, work)[0], chat: { id, read: () => autoChat(session, id, sending, work) } });
        } else if (sending && gap.current?.chat === id) {
          const ended = { lasted: Math.round((Date.now() - gap.current.since) / 1000), most: gap.current.most };
          gap.current = null;
          autoDiagnose({ event: 'memory-gap-ended', chat: { id, read: () => autoChat(session, id, sending, work, { gap: ended }) } });
        }
        const account = sending ? session.credentials.pool.peek(sending.turn.route.connection.value)?.id ?? null : null;
        const send = sending && cacheSend(sending, account);
        const before = session.store.scopeState(id) === 'loaded' ? prior(session.store, id, messages, Date.now()) : null;
        const made = send && forecast(before, send);
        if (!made || !sending || !send) return setNext(null);
        const pending = needsDiagnosis(made);
        const next = { forecast: made, was: before?.print.messages ?? null, diagnosis: pending ? undefined : null, prescriptions: pending ? undefined : [], cost: breakCost(sending.turn.route.connection.value, sending.turn.route.model, made, sending.calibration.estimate.centre), route: sending.turn.route };
        setNext(next);
        if (pending) void diagnoseCache(session.store.evaluation, id, sending.turn.scope, made, before ? session.log.entry(id, before.print.call) : null, sending.prompt, send.wire, controller.signal).then(async (diagnosis) => {
          if (controller.signal.aborted) return;
          const cause = cacheCause(made, diagnosis);
          if (cause) autoDiagnose({ event: 'cache-broken', detail: cause, chat: { id, read: () => autoChat(session, id, sending, work, { cache: cacheFacts(made, diagnosis) }) } });
          setNext({ ...next, diagnosis, prescriptions: diagnosis && guard ? undefined : [] });
          if (!diagnosis || !guard) return;
          const prescriptions = await priceCachePrescriptions(session.store, id, sending, diagnosis, made, before, account, controller.signal);
          if (!controller.signal.aborted) setNext({ ...next, diagnosis, prescriptions });
        });
      }, () => {
        if (controller.signal.aborted) return;
        setNext(null);
        setSending(null);
        setLeft(null);
      });
    };
    run();
    const stop = forecastChanges(session.store, id, run);
    const stopDraft = session.drafts.subscribe(() => {
      const next = session.drafts.text(draftKey);
      if (next === text) return;
      text = next;
      run();
    });
    return () => {
      stopDraft();
      stop();
      stopRun();
    };
  }, [id, unsaved, chat, messages, memory, draftKey, threads, busy, guard]);

  const replies = useMemo(() => replyCalls(messages), [messages]);
  const recurrence = useMemo(() => cacheRecurrence(replies), [replies]);
  const cache = useMemo((): CacheNotes => ({ until: last?.until ?? null, recurrence, replies, next }), [last, recurrence, replies, next]);
  const request = useMemo(() => {
    let wire: SentRequest | null | undefined;
    return () => {
      if (wire === undefined) wire = sending && 'turn' in sending ? previewRequest(sending) : null;
      return wire;
    };
  }, [sending]);
  return { cache, leaving: left, unseen: sending && 'turn' in sending ? sending.prompt.unseen : 0, sending, request };
}
