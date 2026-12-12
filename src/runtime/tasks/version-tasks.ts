import type { RanAway } from '../../engine/pipeline';
import type { Chat, Message, Receipt } from '../../model/chat';
import { live } from '../../model/library';
import type { ApiFailure } from '../api';
import type { RouteFailure } from '../models/assignment';
import { KeyedSnapshot } from '../store/snapshot';
import type { ObjectStore } from '../store/store';

export type VersionFailure =
  | RouteFailure
  | { kind: 'prompt-missing' }
  | { kind: 'profile-missing'; own: boolean }
  | { kind: 'tokenizer' }
  | RanAway
  | { kind: 'failed'; receipt: Receipt }
  | { kind: 'gone' }
  | { kind: 'unsaved'; failure: ApiFailure };

export type VersionTarget = { chat: string; message: string; version: string; value: Chat; before: Message[]; reply: Message; signal: AbortSignal };
export type VersionResult<F> = F | { kind: 'stopped' } | null;
type Write<F> = { chat: string; message: string; failure: F | null };
export type VersionWrites<F> = ReadonlyMap<string, Write<F>>;

// Each writer can work on several versions at once. A null failure marks a running version, a failure stays until retry.
export class VersionTasks<F extends VersionFailure | { kind: 'invalid' }> {
  private readonly closing = new AbortController();
  private readonly state = new KeyedSnapshot<Write<F | VersionFailure>>();

  readonly subscribe = this.state.subscribe;
  readonly snapshot = this.state.snapshot;
  readonly close = () => this.closing.abort();

  async start(store: ObjectStore, chat: string, message: string, version: string, run: (target: VersionTarget) => Promise<VersionResult<F>>) {
    const { signal } = this.closing;
    if (signal.aborted || this.snapshot().get(version)?.failure === null) return;
    this.state.put(version, { chat, message, failure: null });
    let failure: F | VersionFailure | null = null;
    try {
      const result = await store.withChat<VersionResult<F | VersionFailure>>(chat, async () => {
        const stored = live(store.get('chat', chat));
        const { messages } = store.foldedChat(chat);
        const index = messages.findIndex(({ id }) => id === message);
        const selected = messages[index]?.versions.findIndex(({ id }) => id === version) ?? -1;
        if (!stored || selected === -1) return { ok: true, data: { kind: 'gone' } };
        // The user may have switched versions. Select the requested one only in this writer's history.
        const reply = { ...messages[index]!, selected };
        const data = await run({ chat, message, version, value: stored.value, before: messages.slice(0, index), reply, signal });
        return { ok: true, data };
      }, signal);
      if (!result.ok) failure = { kind: 'unsaved', failure: result };
      else if (result.data?.kind !== 'stopped') failure = result.data;
    } finally {
      this.state.put(version, failure && !signal.aborted ? { chat, message, failure } : null);
    }
  }
}
