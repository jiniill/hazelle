import { FEATURE_ICONS } from '../common/featureIcons';
import { sendsNotes, type translatorOf } from '../../runtime/tasks/translate';
import { PerCharacter, type PromptDoor } from '../common/TaskPrompt';
import { TRANSLATE_SWITCHES, TranslateRows } from '../common/TranslateRows';
import { CHARACTER_EDIT, inFeature, NOTE_UNSENT, opens, scopeTag, TRANSLATOR_NOTE } from '../common/words';
import { useSettings } from '../session';
import { navigate } from '../shell/router';
import { Button, Menu, Section, SettingRow, Stack, ToolButton } from '../ui';
import type { RowTool } from './ChatToolRow';
import type { TranslateSetup } from '../../runtime/library/characters';
import type { TranslationActions } from './useChatTranslation';

type Translator = ReturnType<typeof translatorOf>;
type Props = {
  translate: TranslateSetup;
  translation: Translator;
  card: { name: string } | null;
  note: string | undefined;
  onChange: TranslationActions['setTranslate'];
  onOwnChange: TranslationActions['setOwnTranslate'];
  onEditPrompt: (door: PromptDoor) => void;
  onEditCharacter: (() => void) | undefined;
};

const translateOn = (translate: Props['translate']) => [translate.replies && TRANSLATE_SWITCHES.replies, translate.input && TRANSLATE_SWITCHES.input, translate.reverse && TRANSLATE_SWITCHES.reverse].filter(Boolean).join(', ');

export const translateTool = (props: Props): RowTool => ({ key: 'translate', label: '번역', icon: FEATURE_ICONS.translate, live: translateOn(props.translate) !== '', node: <ChatTranslate {...props} />, open: <TranslateForm {...props} /> });

function ChatTranslate(props: Props) {
  const on = translateOn(props.translate);
  return (
    <Menu
      kind="dialog"
      size="form"
      place="above-start"
      label="번역"
      trigger={(opener) => <ToolButton icon={FEATURE_ICONS.translate} label="번역" phone="icon" detail={on ? `${on} 켜짐` : undefined} mark={on ? { kind: 'dot' } : undefined} {...opener} />}
    >
      <TranslateForm {...props} />
    </Menu>
  );
}

function TranslateForm({ translate, translation, card, note, onChange, onOwnChange, onEditPrompt, onEditCharacter }: Props) {
  return (
    <Section level={3} title="번역" tag={scopeTag(card && translate.own ? 'character' : 'default')}>
      <Stack gap="related">
        <TranslateRows
          translate={translate}
          translation={translation}
          card={card}
          note={<NoteRow note={note} translation={translation} onEdit={onEditCharacter} />}
          opens="up"
          onChange={onChange}
          onEditPrompt={onEditPrompt}
        >
          <PerCharacter card={card} own={translate.own} onChange={onOwnChange} />
        </TranslateRows>
      </Stack>
    </Section>
  );
}

// Notes are plain text: never use model/chat firstLine, which would strip literal <char> as HTML.
export function notePreview(global: string | undefined, own: string | undefined): string[] {
  const line = (name: string, note: string | undefined) => {
    const first = (note ?? '').split('\n').map((each) => each.trim()).find(Boolean);
    return first ? [`${name} · ${first}`] : [];
  };
  return [...line('전역', global), ...line('캐릭터', own)];
}

function NoteRow({ note, translation, onEdit }: { note: string | undefined; translation: Translator; onEdit: (() => void) | undefined }) {
  const preview = notePreview(useSettings().translatorNote, note);
  const unsent = preview.length > 0 && translation.ok && !sendsNotes(translation.prompt);
  return (
    <SettingRow
      label={TRANSLATOR_NOTE}
      help={{ text: '전역 노트는 모든 번역에 들어가고, 캐릭터 노트는 이 캐릭터를 번역할 때만 들어가요.', open: { label: opens(inFeature('translate')), onClick: () => navigate({ kind: 'feature', feature: 'translate' }) } }}
      description={preview.length ? undefined : '없음'}
      preview={preview}
      error={unsent ? NOTE_UNSENT : undefined}
      control={
        onEdit && (
          <Button variant="ghost" size="sm" onClick={onEdit}>
            {CHARACTER_EDIT}
          </Button>
        )
      }
    />
  );
}
