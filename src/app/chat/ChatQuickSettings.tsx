import { useState } from 'react';
import { shown } from '../../model/chat';
import { overviewOf } from '../../runtime/tasks/overview';
import { ACTS } from '../common/acts';
import { aliased } from '../common/alias';
import { ChatTaskEditor } from '../common/ChatTaskEditor';
import { ReplySettings } from '../common/ReplySettings';
import { QUICK_FEATURES, taskState } from '../common/taskState';
import { CHAT_FEATURES, CHAT_SETTINGS, FEATURE_NAMES, FULL_SETTINGS, NO_CHARACTER } from '../common/words';
import { useCaptured, useTranslatingVersion } from '../session';
import { navigate } from '../shell/router';
import { Button, List, ListItem, Row, SidePanel, Stack } from '../ui';
import { canTranslateText } from './messageRow';
import type { OpenChat } from './useChat';

export function ChatQuickSettings({ chat }: { chat: OpenChat }) {
  const { actions, id, place, shelf } = chat;
  const [picked, setPicked] = useState<(typeof QUICK_FEATURES)[number] | null>(null);
  const overview = useCaptured((store) => overviewOf(store, place), [place]);
  const name = shelf ? aliased(shelf.character.card.name, shelf.character.alias) : NO_CHARACTER;
  const current = { chat: place, id, name, actions };
  function full() {
    actions.closePanel();
    navigate({ kind: 'features', here: true });
  }
  return (
    <SidePanel title={CHAT_SETTINGS} sheet onClose={actions.closePanel} footer={<Button variant="secondary" icon={ACTS.settings.icon} onClick={full}>{FULL_SETTINGS}</Button>}>
      <Stack gap="related">
        <ReplySettings current={current} overview={overview} quick />
        <List label={CHAT_FEATURES}>
          {QUICK_FEATURES.map((feature) => {
            const state = taskState(overview, feature);
            const expanded = picked === feature;
            return (
              <ListItem
                key={feature}
                title={FEATURE_NAMES[feature]}
                note={state.label}
                error={state.issue?.why}
                expanded={expanded}
                onClick={() => setPicked(expanded ? null : feature)}
                detail={expanded && (
                  <Stack gap="related">
                    <ChatTaskEditor current={current} overview={overview} feature={feature} quick />
                    {feature === 'translate' && chat.translate.replies && chat.translation.ok && <LastReply chat={chat} />}
                  </Stack>
                )}
              />
            );
          })}
        </List>
      </Stack>
    </SidePanel>
  );
}

// Enabling translation applies to future replies. Translating a reply already on screen takes a separate press.
function LastReply({ chat }: { chat: OpenChat }) {
  const message = chat.messages.at(-1);
  const version = message && shown(message);
  const translating = useTranslatingVersion(version?.id ?? '');
  if (!chat.id || !message || message.role !== 'assistant' || message.live || !version || version.translation || version.receipt?.state === 'failed') return null;
  if (!canTranslateText(chat, chat.messages.length - 1)) return null;
  return (
    <Row kind="actions">
      <Button variant="secondary" size="sm" disabled={translating.awaited || translating.text !== null} onClick={() => void chat.actions.translate(message)}>마지막 응답 번역</Button>
    </Row>
  );
}
