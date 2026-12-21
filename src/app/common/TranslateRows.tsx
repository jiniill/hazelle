import type { ReactNode } from 'react';
import type { TranslateSwitches } from '../../model/chat';
import type { TranslateSetup } from '../../runtime/library/characters';
import type { translatorOf } from '../../runtime/tasks/translate';
import { SettingGroup, SettingRow, Switch } from '../ui';
import { DetailFold } from './DetailFold';
import { describeTranslateFailure } from './failure';
import { IntoLanguage, LanguageMenu } from './IntoLanguage';
import { appliesTo, TaskModelRow, TaskPromptMenu, type PromptDoor } from './TaskPrompt';
import { taskRuns } from './taskRuns';
import { TASK_MODELS } from './words';

type Props = {
  translate: TranslateSetup;
  quick?: boolean;
  translation: ReturnType<typeof translatorOf>;
  card: { name: string } | null;
  // The chat's 번역가의 노트 row. 설정 › 채팅's 번역 page edits the 전역 note under these rows instead.
  note?: ReactNode;
  opens: 'up' | 'down';
  onChange: (change: Partial<TranslateSwitches>) => void;
  onEditPrompt: (door: PromptDoor) => void;
  // Rows that belong with the switches, such as the chat's 캐릭터별 설정.
  children?: ReactNode;
};

// The switches by their names. The chat's 번역 button lists the first three when on (chat/ChatTranslate).
export const TRANSLATE_SWITCHES = { replies: '응답 번역', input: '내 메시지 번역', reverse: '반전 모드', ofSource: '화면 정규식 적용 전 번역' } satisfies Partial<Record<keyof TranslateSwitches, string>>;

// Shared by chat dialog and global settings; fold uncommon settings and count explicit values.
export function TranslateRows({ translate, quick = false, translation, card, note, opens, onChange, onEditPrompt, children }: Props) {
  const set = [translate.original, translate.reverse, translate.ofSource, translate.prompt !== undefined].filter(Boolean).length;
  const group = (
    <SettingGroup label="번역" inline={quick}>
      <SettingRow
        label={TRANSLATE_SWITCHES.replies}
        sentence={!quick && <IntoLanguage before="응답을" after="번역해서 보기" label="응답 번역 언어" value={translate.replyLanguage} opens={opens} onPick={(replyLanguage) => onChange({ replyLanguage })} />}
        control={<>
          {quick && <LanguageMenu label="응답 번역 언어" value={translate.replyLanguage} opens={opens} onPick={(replyLanguage) => onChange({ replyLanguage })} />}
          <Switch label={TRANSLATE_SWITCHES.replies} checked={translate.replies} onChange={(replies) => onChange({ replies })} />
        </>}
      />
      <SettingRow
        label={TRANSLATE_SWITCHES.input}
        sentence={!quick && <IntoLanguage before="내 메시지를" after="번역해서 보내기" label="내 메시지 번역 언어" value={translate.inputLanguage} opens={opens} onPick={(inputLanguage) => onChange({ inputLanguage })} />}
        description={translate.reverse ? `${TRANSLATE_SWITCHES.reverse}에서는 원문으로 보내요` : undefined}
        control={<>
          {quick && <LanguageMenu label="내 메시지 번역 언어" value={translate.inputLanguage} opens={opens} onPick={(inputLanguage) => onChange({ inputLanguage })} />}
          <Switch label={TRANSLATE_SWITCHES.input} checked={translate.input} disabled={translate.reverse} onChange={(input) => onChange({ input })} />
        </>}
      />
      {!quick && <TaskModelRow
        label={TASK_MODELS.translate}
        own={translate.model}
        runs={taskRuns(translation.ok ? translation : translation.failure, describeTranslateFailure)}
        onPick={(ref) => onChange({ model: ref ?? undefined })}
      />}
      {children}
    </SettingGroup>
  );
  if (quick) return group;
  return (
    <DetailFold set={set} above={group}>
      <SettingRow
        label="원문 함께 보기"
        help={{ text: '번역된 문단마다 아래에 원문을 작게 함께 표시해요.', demo: { name: 'translateOriginal' } }}
        control={<Switch label="원문 함께 보기" checked={translate.original} onChange={(original) => onChange({ original })} />}
      />
      <SettingRow
        label={TRANSLATE_SWITCHES.reverse}
        help={{ text: '모델에게도 화면에 보이는 내용 그대로 보내요.', demo: { name: 'reverse', ways: { on: translate.reverse } } }}
        control={<Switch label={TRANSLATE_SWITCHES.reverse} checked={translate.reverse} onChange={(reverse) => onChange({ reverse })} />}
      />
      <SettingRow
        label={TRANSLATE_SWITCHES.ofSource}
        help={{ text: '원문을 먼저 번역한 뒤 화면 정규식을 적용해요. 번역하면서 단어가 바뀌면 정규식이 맞지 않을 수 있고, 상태창으로 지정한 내용도 함께 번역돼요.' }}
        control={<Switch label={TRANSLATE_SWITCHES.ofSource} checked={translate.ofSource} onChange={(ofSource) => onChange({ ofSource })} />}
      />
      {note}
      <SettingRow
        label="번역 프롬프트"
        control={<TaskPromptMenu task="translate" chosen={translate.prompt} heading={appliesTo(card, translate.own)} opens={opens} onPick={(prompt) => onChange({ prompt })} onEdit={onEditPrompt} />}
      />
    </DetailFold>
  );
}
