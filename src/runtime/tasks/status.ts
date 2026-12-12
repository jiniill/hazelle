import { parseStatus } from '../../engine/status';
import { shown, statusChanges, type Chat, type Receipt } from '../../model/chat';
import { live } from '../../model/library';
import { statusAfter, type StatusDefinition } from '../../model/status';
import { scopeOf, statusOf } from '../chat/chat-context';
import { appendStatus, type Written } from '../chat/chat-log';
import { evaluatingTask } from '../evaluation/evaluation';
import { statusPrompt } from '../library/prompts';
import { accountTaskModel } from '../models/assignment';
import { taskWriter } from '../models/profiles';
import { pageAnswer } from '../models/streams';
import type { Session } from '../session';
import type { ObjectStore } from '../store/store';
import { VersionTasks, type VersionFailure, type VersionResult, type VersionTarget, type VersionWrites } from './version-tasks';

// 상태 (design §6.1): who writes a chat's state changes. The conversation model's own block is cut from its reply
// (cutStatus); the definitions written after the reply get one call of their own a version (StatusWriter). These
// two, a hand's edit and a chat's copies are the only writers of `status` entries.

type Reader = Pick<ObjectStore, 'get' | 'children' | 'scopeState'>;

// The chat's definitions the conversation model writes at its reply's end.
function askedWith(store: Reader, chat: string): StatusDefinition[] {
  const stored = live(store.get('chat', chat));
  return stored ? statusOf(store, stored.value).filter(({ writer }) => writer === 'with') : [];
}

// Whether the chat's replies end with a block that is cut: one being written is then shown without it.
export const cutsStatus = (store: Reader, chat: string) => askedWith(store, chat).length > 0;

// The reply as it is handed on to the bot's scripts and the save: its block cut from its text and read against the
// state its model was told. A chat that asks for none keeps its text whole, since a bot may draw a block of its own.
// A reply that did not end whole has its block cut and writes nothing; one that ended with no block to read is kept
// as missed, never guessed. A continuation carries what the version it continues wrote, which its model was told.
export function cutStatus(store: Reader & Pick<ObjectStore, 'foldedChat'>, chat: string, reply: Written): Written {
  const asked = askedWith(store, chat);
  if (!asked.length) return reply;
  const of = asked.map(({ id }) => id);
  const messages = store.foldedChat(chat).messages;
  const at = reply.message === null ? -1 : messages.findIndex(({ id }) => id === reply.message);
  const continued = reply.receipt.continues && at !== -1 ? messages[at]!.versions.find(({ id }) => id === reply.replaces) : undefined;
  const carried = (continued?.status ?? []).flatMap(({ changes }) => changes).filter(({ definition }) => of.includes(definition));
  const told = statusAfter(asked, [...statusChanges(store.get('chat', chat)!.value, at === -1 ? messages : messages.slice(0, at)), ...carried]);
  const read = parseStatus(reply.text, asked, told, () => crypto.randomUUID());
  if (reply.receipt.state !== 'done') return { ...reply, text: read.text };
  return { ...reply, text: read.text, status: { of, changes: [...carried, ...read.changes], receipt: null, at: reply.at, ...(read.unread.length > 0 && { unread: read.unread }), ...(!read.found && { missed: true as const }) } };
}

// invalid: the model answered with no block to read. The version is then kept as missed with the call's receipt.
export type StatusFailure = VersionFailure | { kind: 'invalid'; receipt: Receipt };
export type StatusWriting = VersionWrites<StatusFailure>;
type Deps = Pick<Session, 'tokens' | 'store' | 'credentials' | 'log' | 'costs'>;

// Who writes a chat's state after a reply: 상태's own model, else the chat's 보조 모델, else its 대화 모델.
export const statusWriterOf = (store: Pick<ObjectStore, 'get'>, chat: Chat) => taskWriter(store, chat, accountTaskModel(store, 'status'));

export class StatusWriter {
  private readonly tasks = new VersionTasks<StatusFailure>();

  constructor(private readonly deps: Deps) {}

  readonly subscribe = this.tasks.subscribe;
  readonly snapshot = this.tasks.snapshot;
  readonly close = this.tasks.close;

  // After a reply: the definitions written after it, and nothing in a chat that declares none. again (상태 다시 쓰기,
  // the user's press): every definition, the ones the reply's own model wrote too, with the reply's text left as it is.
  write(chat: string, message: string, version: string, again = false) {
    const { store } = this.deps;
    const stored = live(store.get('chat', chat));
    if (!stored || !asked(statusOf(store, stored.value), again).length) return;
    void this.tasks.start(store, chat, message, version, (target) => this.run(target, again));
  }

  private async run({ chat, version, value, before, reply, signal }: VersionTarget, again: boolean): Promise<VersionResult<StatusFailure>> {
    const { store } = this.deps;
    const definitions = statusOf(store, value);
    const writes = asked(definitions, again);
    if (!writes.length) return null;
    const of = writes.map(({ id }) => id);
    const prompt = statusPrompt(store);
    if (prompt.kind === 'missing') return { kind: 'prompt-missing' };
    const writer = statusWriterOf(store, value);
    if ('kind' in writer) return writer;
    // What the reply's other writer left for the definitions not asked here stands; what is asked again is told as it
    // was before the reply.
    const standing = (shown(reply).status ?? []).flatMap(({ changes }) => changes).filter(({ definition }) => !of.includes(definition));
    const told = statusAfter(definitions, [...statusChanges(value, before), ...standing]);
    const input = { scope: scopeOf({ store }, chat, value, [...before, reply]), prompt: prompt.prompt.value, index: before.length, state: told, asked: of, seed: crypto.randomUUID() };
    const assembled = await evaluatingTask(store.evaluation.status({ asker: again ? 'rewrite' : 'status', chat }, input, signal));
    if ('kind' in assembled) return assembled;
    const answer = await pageAnswer(this.deps, writer, 'status', chat, assembled.messages, signal);
    if ('kind' in answer) return answer;
    const { receipt } = answer;
    const read = parseStatus(answer.text, writes, told, () => crypto.randomUUID());
    const saved = await appendStatus(store, chat, version, { of, changes: read.changes, receipt, at: Date.now(), ...(read.unread.length > 0 && { unread: read.unread }), ...(!read.found && { missed: true as const }) });
    if (!saved.ok) return { kind: 'unsaved', failure: saved };
    this.deps.costs.settle(chat, receipt);
    return read.found ? null : { kind: 'invalid', receipt };
  }
}

const asked = (definitions: readonly StatusDefinition[], again: boolean) => (again ? [...definitions] : definitions.filter(({ writer }) => writer === 'after'));
