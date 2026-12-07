import { useMemo, useState } from 'react';
import { shown, statusChanges, type Chat, type Message } from '../../model/chat';
import { stateShownWith, statusAfter, statusViews, type StateShow, type StateShown, type StatusChange, type StatusDefinition, type StatusOf, type StatusView } from '../../model/status';
import { statusOf } from '../../runtime/chat/chat-context';
import { setStatusByHand } from '../../runtime/chat/chat-log';
import { showState } from '../../runtime/library/characters';
import type { StatusFailure, StatusWriting } from '../../runtime/tasks/status';
import { describeStatusFailure } from '../common/failure';
import { useCaptured, useSession, useStatusWriting, useStored } from '../session';
import { useToast } from '../toast';
import { useToldFailures } from './useToldFailures';

// What the latest reply did to a definition's state: written, being written, or left as it was (why, when a call
// failed). null where there is nothing to say: no reply yet, or the latest message is the user's.
export type StateMark = { kind: 'writing' } | { kind: 'missed'; failure: StatusFailure | null } | null;

// One definition as the chat shows it: its state now, and as it stood before the latest reply (the same while there
// is no latest reply, so nothing reads as just moved). views are its 상태창's, apps the ones on the 휴대폰.
// begun: what the chat started from (Chat.status), which a field's course starts after.
export type ChatStateOf = { definition: StatusDefinition; views: StatusView[]; apps: StatusView[]; now: StatusOf; before: StatusOf; mark: StateMark; begun: readonly StatusChange[] };

const UNSET: StateShown = {};

// Told once per version: a failed write stays marked on the panel.
const told = new Set<string>();

// A greeting is a reply no model wrote: it has no state of its own to miss.
const replyOf = (last: Message | undefined) => (last?.role === 'assistant' && shown(last).receipt ? last : undefined);

// Each definition over the versions shown. busy: a reply is under way, so nothing is marked yet.
export function chatStates(chat: Pick<Chat, 'status'>, definitions: readonly StatusDefinition[], messages: readonly Message[], writing: StatusWriting, busy: boolean): ChatStateOf[] {
  if (!definitions.length) return [];
  const last = messages.at(-1);
  const reply = replyOf(last);
  const now = statusAfter(definitions, statusChanges(chat, messages));
  const before = reply ? statusAfter(definitions, statusChanges(chat, messages.slice(0, -1))) : now;
  const begun = chat.status ?? [];
  const job = last && writing.get(shown(last).id);
  return definitions.map((definition) => {
    const write = reply && (shown(reply).status ?? []).findLast(({ of }) => of.includes(definition.id));
    const mark: StateMark = !reply || busy ? null : job && !job.failure ? { kind: 'writing' } : !write || write.missed ? { kind: 'missed', failure: job?.failure ?? null } : null;
    const views = statusViews(definition);
    return { definition, views: views.filter(({ app }) => !app), apps: views.filter(({ app }) => app), now: now[definition.id]!, before: before[definition.id]!, mark, begun };
  });
}

// 상태 (design §6.1) for the open chat: every definition its prompt and packs declare, over the versions shown.
// id null is a chat not saved yet, which has its starting state and nothing to write to.
export function useChatState(chatId: string, id: string | null, chat: Chat, messages: readonly Message[], busy: boolean) {
  const { store, statusWriter } = useSession();
  const toast = useToast();
  const writing = useStatusWriting();
  const definitions = useCaptured((captured) => statusOf(captured, chat), [chat]);
  const last = messages.at(-1);
  const reply = replyOf(last);
  // How the 상태창 stand is the character's. A chat with no character has nowhere to keep it: there it holds while
  // the chat is open.
  const character = useStored('character', chat.character)?.value;
  const [loose, setLoose] = useState<StateShown>({});
  const stateShown = chat.character === null ? loose : (character?.stateShown ?? UNSET);

  useToldFailures(writing, chatId, { told, failures: (entry) => [entry.failure], key: (_: StatusFailure, entry) => `${entry.chat}:${entry.message}`, describe: describeStatusFailure });

  const states = useMemo(() => chatStates(chat, definitions, messages, writing, busy), [chat, definitions, messages, writing, busy]);

  return {
    states,
    stateShown,
    actions: {
      // Folded, pinned, or shown in another view.
      showState: (change: StateShow) => {
        if (chat.character === null) setLoose((current) => stateShownWith(current, change));
        else void toast.settled(showState(store, chat.character, change));
      },
      // 상태 다시 쓰기: the latest reply's state asked again, its text left as it is.
      rewriteState: () => {
        if (id && reply) statusWriter.write(id, reply.id, shown(reply).id, true);
      },
      // A value edited by hand is a change of the latest message's shown version, over its writer's.
      editState: (change: StatusChange) => {
        if (id && last) void toast.settled(setStatusByHand(store, id, shown(last).id, change));
      },
    },
  };
}
