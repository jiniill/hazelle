import { AlignLeft, FileText, Layers } from 'lucide-react';
import { useState } from 'react';
import { refOf } from '../../connectors/assignment';
import { entryName } from '../../connectors/types';
import type { Stored } from '../../model/kinds';
import { routeLimits } from '../../runtime/chat/chat-context';
import { setDefaultModel, type Route } from '../../runtime/models/assignment';
import { modelProfile } from '../../runtime/models/profiles';
import type { Overview } from '../../runtime/tasks/overview';
import { useCaptured, useConnections, useSettings, useStore } from '../session';
import { navigate } from '../shell/router';
import { useToast } from '../toast';
import { Button, ChipButton, Dialog, SettingGroup, SettingRow, Stack, Text } from '../ui';
import { conversationName, PromptDialog } from './ChatPromptPicker';
import { describeRoleFailure } from './failure';
import { RolePicker, ROLE_ROWS, starredModels } from './RolePicker';
import { ScopeTag } from './ScopeTag';
import { NUMBER } from './settingWords';
import { count } from './typedNumber';
import type { ChatSettingsActions } from './useChatSettings';
import { useProfileEditor } from './useProfileEditor';
import { chatValue, CHAT_DETAIL, CLOSE, CONNECT_MAIN, DEFAULT_MODELS_FAILED, follows, MODEL_PINNED, MODEL_ROLES, MODEL_SETTINGS, NOT_USED, SCOPE, TALK_PROMPT, UNSET } from './words';

export type ChatTarget = { chat: Stored<'chat'>['value']; id: string | null; name: string; actions: Pick<ChatSettingsActions, 'pickModel' | 'setPrompt' | 'keepPromptOut' | 'setFeature' | 'setAgent'> };

export function replyOverrides(behind: Overview | null) {
  if (!behind) return {};
  const { roles: { main }, talk: { prompt, out } } = behind;
  const local = main.from?.layer === 'chat' || (main.from?.layer === 'prompt' && prompt.own);
  return {
    model: local ? chatValue('kind' in main.runs ? describeRoleFailure('main', main.runs) : entryName(main.runs.model)) : undefined,
    prompt: prompt.own || out ? chatValue(conversationName(prompt, out)) : undefined,
  };
}

export function ReplySettings({ overview, current, behind = null, quick = false }: { overview: Overview; behind?: Overview | null; current: ChatTarget | null; quick?: boolean }) {
  const store = useStore();
  const toast = useToast();
  const connections = useConnections();
  const { models } = useSettings();
  const [open, setOpen] = useState<'prompt' | 'length' | null>(null);
  const { runs, from } = overview.roles.main;
  const { prompt, out } = overview.talk;
  const reply = useCaptured((store) => {
    if ('kind' in runs) return null;
    return { route: runs, profile: modelProfile(store, runs.model), length: routeLimits(store, runs).reply };
  }, [runs]);
  const model = reply?.route.model;
  const pinned = from?.layer === 'prompt';
  const own = current ? current.chat.models.main : models.main;
  const inherited = prompt.kind === 'prompt' && prompt.prompt.value.models.main ? TALK_PROMPT : SCOPE.default;
  const overrides = replyOverrides(behind);
  const promptScope = pinned && model ? `${MODEL_PINNED} · ${entryName(model)}` : current && !out ? (prompt.own ? SCOPE.chat : SCOPE.default) : undefined;
  const close = () => setOpen(null);
  const link = () => navigate({ kind: 'add-connection' });
  const edit = (id: string | null) => navigate(id ? { kind: 'prompt', id, pane: null } : { kind: 'prompts', place: null, sort: 'conversation' });
  const profile = reply?.profile;
  const limit = NUMBER.maxOutput.label;
  const length = reply?.length == null ? UNSET : `${count(reply.length)} 토큰`;
  return (
    <>
      <SettingGroup inline label={CHAT_DETAIL.reply}>
        {starredModels(connections, 'main').length === 0 ? (
          <SettingRow icon={Layers} label={MODEL_ROLES.main} description={overrides.model} control={<Button variant="primary" size="sm" onClick={() => connections.length ? navigate({ kind: 'connections' }) : link()}>{CONNECT_MAIN}</Button>} />
        ) : (
          <RolePicker
            role="main" icon={Layers} own={own} connections={connections}
            follow={current ? follows(inherited) : null}
            resolved={model && (current || !pinned) ? entryName(model) : undefined}
            description={current ? (own ? SCOPE.chat : pinned ? MODEL_PINNED : SCOPE.default) : overrides.model}
            help={current ? undefined : ROLE_ROWS.main.help}
            error={'kind' in runs ? describeRoleFailure('main', runs) : undefined}
            onPick={(ref) => current ? current.actions.pickModel(ref) : ref && toast.settled(setDefaultModel(store, 'main', ref), DEFAULT_MODELS_FAILED)}
          />
        )}
        {reply && profile && (
          <SettingRow
            icon={AlignLeft}
            label={limit}
            action={<ScopeTag scope="default" />}
            description={pinned && model ? entryName(model) : undefined}
            control={profile.kind === 'profile'
              ? <ChipButton variant="value" title={limit} label={length} popup="dialog" expanded={open === 'length'} ref={null} onClick={() => setOpen('length')} />
              : <Button variant="link" size="sm" onClick={() => navigate({ kind: 'model', ...refOf(reply.route.connection.id, reply.route.model) })}>{MODEL_SETTINGS} 선택</Button>}
          />
        )}
        {!quick && (
          <SettingRow
            icon={FileText}
            label={TALK_PROMPT}
            description={[promptScope, overrides.prompt].filter(Boolean).join(' · ')}
            control={out && current?.chat.character ? <Text variant="note">{NOT_USED}</Text> : <ChipButton variant="value" title={TALK_PROMPT} label={conversationName(prompt, out)} popup="dialog" expanded={open === 'prompt'} ref={null} onClick={() => setOpen('prompt')} />}
          />
        )}
      </SettingGroup>
      {open === 'prompt' && (current
        ? <PromptDialog prompt={prompt} plain={current.chat.character === null} out={out} onChoose={current.actions.setPrompt} onKeepOut={current.actions.keepPromptOut} onEdit={edit} onClose={close} />
        : <PromptDialog prompt={prompt} shared onEdit={edit} onClose={close} />)}
      {open === 'length' && reply && profile?.kind === 'profile' && <LengthDialog key={profile.profile.id} stored={profile.profile} route={reply.route} onClose={close} />}
    </>
  );
}

function LengthDialog({ stored, route, onClose }: { stored: Stored<'profile'>; route: Route; onClose: () => void }) {
  const { numberRow, users, name } = useProfileEditor(stored);
  const affected = users.map(({ model, connection }) => `${entryName(model)} · ${connection.value.label}`);
  return (
    <Dialog title={MODEL_SETTINGS} onClose={onClose} actions={<Button variant="primary" onClick={onClose}>{CLOSE}</Button>}>
      <Stack gap="related">
        <Text>{`'${name}' 설정은 모델 ${users.length}개를 쓰는 모든 채팅에 적용돼요.`}</Text>
        <Text variant="note">{affected.join(', ')}</Text>
        <SettingGroup label={MODEL_SETTINGS}>
          {numberRow('maxOutput')}
          {numberRow('temperature')}
        </SettingGroup>
        <Button variant="link" size="sm" onClick={() => { onClose(); navigate({ kind: 'model', ...refOf(route.connection.id, route.model) }); }}>{entryName(route.model)} 설정 열기</Button>
      </Stack>
    </Dialog>
  );
}
