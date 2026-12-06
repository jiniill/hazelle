import type { Chat, Receipt } from '../../../model/chat';
import type { Attached } from '../../../model/illustration';
import { continued, replyMessage, type Written } from '../../chat/chat-log';
import { withTurn, type Turn } from '../../chat/talk';
import type { TurnContext } from '../../chat/turn-context';
import type { ObjectStore } from '../../store/store';
import type { Ledger } from '../ledger';

// What a turn's reply is (Hazelle.ReplyKind), read off where it is saved: a continuation keeps the seed of the version
// it continues (chat-log continued).
export const replyKind = (reply: Pick<Written, 'id' | 'message' | 'replaces' | 'seed'>): Hazelle.ReplyKind =>
  reply.message === null ? 'new' : continued(reply) !== null ? 'continue' : reply.replaces === null ? 'regenerate' : 'retry';

const turnKind = (reply: Turn['reply']) => replyKind({ ...reply, seed: reply.continues?.seed });

// Where a message of a story will stand, as Chat.messages counts it.
const placed = (story: { id: string }[], message: string, version: string, greeting: boolean): Hazelle.At =>
  ({ index: story.findIndex(({ id }) => id === message) - (greeting ? 1 : 0), id: message, version });

// Where a turn's reply will stand once saved, in the story as the turn holds it (talk withTurn).
export const replyAt = (story: { id: string }[], reply: Turn['reply'], greeting: boolean) => placed(story, replyMessage(reply), reply.id, greeting);

export const turnLedger = {
  chat: 'the chat the event is told in', said: 'the message sent, which Chat.messages reads', reply: true, text: true, reasoning: true, whole: 'how the screen paces it',
  batch: 'how the provider is asked', retrying: 'a mark of the screen', stopping: 'a mark of the screen', preparing: 'what the screen says it waits on', reading: 'the screen\'s timing', status: true,
} satisfies Ledger<Turn>;

export const turnReplyLedger = {
  id: true, message: true, replaces: true, follows: 'where a new message joins, which reply tells', continues: true, before: 'the bot\'s writes, read through the chat', by: true,
} satisfies Ledger<Turn['reply']>;

// The turn an event of a turn is told in (Hazelle.Turning), and where the user's message it sends will stand.
export function turning(store: ObjectStore, chat: string, { said, reply, scope }: Pick<TurnContext, 'said' | 'reply' | 'scope'>): { turn: Hazelle.Turning; said: Hazelle.At | null } {
  const story = withTurn(store.foldedChat(chat).messages, { chat, said, reply, text: '', reasoning: '' }, chat);
  const greeting = scope.greeting !== null;
  return { turn: { kind: turnKind(reply), by: reply.by, reply: replyAt(story, reply, greeting) }, said: said && placed(story, said.id, said.id, greeting) };
}

// The reply being written, as Events.writing tells it.
export const writingOf = (turn: Turn, at: Hazelle.At, text: string): Hazelle.Writing => ({ message: at, text, reasoning: turn.reasoning, kind: turnKind(turn.reply) });

const CUT = { length: 'length', 'no-terminal': 'broken', stopped: 'stopped', refused: 'refused', repeated: 'repeated' } as const satisfies Record<NonNullable<Receipt['cut']>, NonNullable<Hazelle.Replied['cut']>>;

export const writtenLedger = {
  id: true, message: true, replaces: true, seed: true, receipt: true, follows: 'where a new message joins, which at tells', at: 'Message time reads it', text: 'Chat.messages reads it',
  before: 'the bot\'s writes, read through the chat', reasoning: 'a part of the message, read with it', status: 'what the reply wrote of 상태창, which is not handed',
} satisfies Ledger<Written>;

// A reply saved, as Events.reply tells it.
export const replied = (reply: Written, at: Hazelle.At): Hazelle.Replied => ({ ...at, kind: replyKind(reply), cut: reply.receipt.cut === null ? null : CUT[reply.receipt.cut] });

export const originLedger = {
  id: true, after: true, name: 'the title it was copied under, which the chat shows', shared: 'a count the cache keeps',
} satisfies Ledger<NonNullable<Chat['origin']>>;

// What a branch or a copy tells its chat's tools (Events.branch).
export const branchedOf = (origin: NonNullable<Chat['origin']>, messages: Record<string, string>, versions: Record<string, string>): Hazelle.Branched =>
  ({ from: origin.id, messages, versions, kind: origin.after === null ? 'copy' : 'branch', after: origin.after });

export const pictureLedger = {
  message: true, version: true, tool: true, slot: true, file: 'a stored file', type: 'read with the picture', size: 'read with the picture', at: 'a stored stamp', line: 'where it is placed, kept for edits',
  paragraph: 'where its tool placed it', width: 'read with the picture', height: 'read with the picture', caption: 'its tool wrote it',
} satisfies Ledger<Attached>;

// A tool's picture the user deleted or brought back, told to that tool alone (Events.change).
export const pictureChange = (at: Hazelle.At, picture: Attached, removed: boolean): Hazelle.Change => ({ ...at, version: picture.version, kind: 'picture', picture: { slot: picture.slot ?? '', removed } });
