import { refOf } from '../../connectors/assignment';
import { parseRemark, type RemarkInvalid } from '../../engine/mascot';
import { shown, type Chat, type Message, type Receipt } from '../../model/chat';
import type { Stored } from '../../model/kinds';
import { MASCOT, type Remark } from '../../model/mascot';
import { accountTaskModel } from '../models/assignment';
import { pinned, scopeOf } from '../chat/chat-context';
import { evaluatingTask } from '../evaluation/evaluation';
import { taskWriter } from '../models/profiles';
import { mascotPrompt } from '../library/prompts';
import type { Session } from '../session';
import type { ObjectStore } from '../store/store';
import { pageAnswer } from '../models/streams';
import { chatPlace, receiptRow } from '../models/usage';
import { VersionTasks, type VersionFailure, type VersionResult, type VersionTarget, type VersionWrites } from './version-tasks';

// 마스코트 대사 (design §6.11): one 보조 call per reply version writes the mascot's line and face. The only writer of
// `remark` objects but a backup's restore and a chat's copies.

// invalid: the model answered, but with no line the format reads.
export type MascotFailure = VersionFailure | { kind: 'invalid'; receipt: Receipt; reason: RemarkInvalid };
export type Commenting = VersionWrites<MascotFailure>;
type Deps = Pick<Session, 'tokens' | 'store' | 'credentials' | 'log'>;

// How many of the mascot's earlier lines its sheet shows, so it does not repeat itself.
const SAID = 3;

// The lines of the versions shown before the reply, oldest first.
function saidBefore(remarks: readonly Stored<'remark'>[], before: readonly Message[]): string[] {
  const byVersion = new Map(remarks.map(({ value }) => [value.version, value.line]));
  return before.flatMap((message) => byVersion.get(shown(message).id) ?? []).slice(-SAID);
}

// Who writes a chat's line: 마스코트's own model, else the chat's 보조 모델, else its 대화 모델.
export const mascotWriterOf = (store: Pick<ObjectStore, 'get'>, chat: Chat) => taskWriter(store, chat, accountTaskModel(store, 'mascot'));

export class Commentator {
  private readonly tasks = new VersionTasks<MascotFailure>();

  constructor(private readonly deps: Deps) {}

  readonly subscribe = this.tasks.subscribe;
  readonly snapshot = this.tasks.snapshot;
  readonly close = this.tasks.close;

  comment(chat: string, message: string, version: string) {
    void this.tasks.start(this.deps.store, chat, message, version, (target) => this.run(target));
  }

  private async run({ chat, message, version, value, before, reply, signal }: VersionTarget): Promise<VersionResult<MascotFailure>> {
    const { store } = this.deps;
    const prompt = mascotPrompt(store);
    if (prompt.kind === 'missing') return { kind: 'prompt-missing' };
    const writer = mascotWriterOf(store, value);
    if ('kind' in writer) return writer;
    const { route } = writer;
    const said = saidBefore(store.children('remark', chat), before);
    const scope = scopeOf({ store }, chat, value, [...before, reply]);
    const input = { scope, take: pinned({ store }, value), prompt: prompt.prompt.value, index: before.length, mascot: MASCOT, said, seed: crypto.randomUUID() };
    const assembled = await evaluatingTask(store.evaluation.mascot({ asker: 'mascot', chat }, input, signal));
    if ('kind' in assembled) return assembled;
    const answer = await pageAnswer(this.deps, writer, 'mascot', chat, assembled.messages, signal);
    if ('kind' in answer) return answer;
    const { receipt } = answer;
    const parsed = parseRemark(answer.text, MASCOT);
    if (!parsed.ok) return { kind: 'invalid', receipt, reason: parsed.reason };
    const remark: Remark = { message, version, mascot: MASCOT, expression: parsed.expression, line: parsed.line, receipt, model: refOf(route.connection.id, route.model), at: Date.now() };
    // One line per version (model/mascot Remark): the new one replaces any written before it.
    const older = store.children('remark', chat).filter(({ value }) => value.version === version);
    const saved = await store.batch([
      ...older.map(({ id }) => ({ type: 'remove' as const, id })),
      { type: 'create', kind: 'remark', id: crypto.randomUUID(), parent: chat, value: remark },
      receiptRow('mascot', receipt, remark.at, chatPlace(store, chat)),
    ]);
    return saved.ok ? null : { kind: 'unsaved', failure: saved };
  }
}
