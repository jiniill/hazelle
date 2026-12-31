import { GitBranch } from 'lucide-react';
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ACTS } from '../common/acts';
import { day } from '../common/time';
import { carriedOn, deletedChat, FORGET_ORIGIN, LINEAGE, SEE_ORIGINAL, CHAT_LOADING, CHAT_SHOW_FAILED } from '../common/words';
import { useChatSummary, useSession } from '../session';
import { navigate } from '../shell/router';
import { Callout, Divider, Empty, Progress, ReplyStatus, Text, TimePinContext, Viewport } from '../ui';
import { useChatEdits } from './ChatEdits';
import { ChatMessage } from './ChatMessage';
import { ChatState } from './ChatState';
import { messageRow } from './messageRow';
import type { OpenChat } from './useChat';

// A turn can end without a reply. Only the receipt cue confirms arrival, once even with automatic continuation.
const ReplyAnnouncement = memo(function ReplyAnnouncement({ chat, writing }: { chat: string; writing: string | null }) {
  const { cues } = useSession();
  const [received, setReceived] = useState(false);
  useEffect(() => cues.subscribe((moment, id) => {
    if (id === chat && moment === 'reply-received') setReceived(true);
  }), [cues, chat]);
  useEffect(() => { if (writing) setReceived(false); }, [writing]);
  return <ReplyStatus>{writing ? '응답을 쓰고 있어요.' : received ? '응답이 도착했어요.' : ''}</ReplyStatus>;
});

export function ChatLog({ chat }: { chat: OpenChat }) {
  const { item, messages, card, notUsed, personaNote, editing, timePin, modelMenu, actions } = chat;
  // Rows keep event identities while their handlers read the latest screen state, never a skipped render's closure.
  const latestActions = useRef(actions);
  useLayoutEffect(() => { latestActions.current = actions; });
  const rowActions = useMemo(() => Object.fromEntries(Object.keys(actions).map((key) => [key, (...args: unknown[]) =>
    Reflect.apply(latestActions.current[key as keyof typeof actions], undefined, args),
  ])) as typeof actions, []);
  const edits = useChatEdits();
  // The origin's name as it is now; the one kept at branch time only once the origin is gone.
  const originChat = useChatSummary(item?.chat.origin?.id ?? null);
  const origin = item?.chat.origin;
  const from = origin && (originChat !== null ? `'${originChat.title}'` : deletedChat(origin.name));
  const originActions = origin && [
    ...(originChat !== null ? [{ label: SEE_ORIGINAL, onClick: () => navigate({ kind: 'chat', id: origin.id }) }] : []),
    { label: LINEAGE, onClick: actions.lineage },
    { label: FORGET_ORIGIN, onClick: () => edits.forgetOrigin(item.id) },
  ];
  // A chat carried on has no split: its mark opens the story, its memory standing for what came before.
  const carried = origin?.left !== undefined && <Divider icon={ACTS.carry.icon} label={carriedOn(from!, origin.left)} actions={originActions} />;
  if (chat.displayPending) return chat.displayError === undefined ? <Progress late steps={[{ label: CHAT_LOADING }]} /> : (
    <Callout tone="warn" action={{ label: ACTS.retry.label, onClick: chat.retryDisplay }}>{CHAT_SHOW_FAILED}</Callout>
  );
  return <>
    <ReplyAnnouncement chat={chat.chatId} writing={chat.newReply} />
    {notUsed && <Text variant="note" align="center">{notUsed}</Text>}
    {personaNote && <Text variant="note" align="center">{personaNote}</Text>}
    {messages.length === 0 && carried}
    {messages.length === 0 ? <Empty variant="story">
      {card ? '첫인사가 없는 캐릭터예요.' : '캐릭터 없이 모델과 바로 대화하는 채팅이에요.'}
    </Empty> : <TimePinContext value={timePin}><Viewport keys={chat.keys} variant="story" keep={editing ? [editing.id] : []} seek={chat.scroll.seek}
      // Story bodies are shadow roots, whose controls a row's light-DOM query cannot see: Tab stays the browser's.
      traverse={false}>{(index) => {
      const message = messages[index]!;
      const label = day(message.at);
      const divider = index === 0 || day(messages[index - 1]!.at) !== label;
      return <Fragment>
        {index === 0 && carried}
        {divider && <Divider label={label} />}
        <ChatMessage
          key={message.id}
          row={messageRow(chat, index)}
          modelMenu={modelMenu}
          actions={rowActions}
        />
        {/* Deleting the message the split comes after takes its divider with it, until 되돌리기. */}
        {origin?.after === message.id && <Divider icon={GitBranch} label={`${from}에서 분기됨`} actions={originActions} />}
      </Fragment>;
    }}</Viewport></TimePinContext>}
    {chat.states.length > 0 && <ChatState chat={chat} pinned={false} />}
  </>;
}
