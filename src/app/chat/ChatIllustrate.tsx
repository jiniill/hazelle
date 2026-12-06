import { FEATURE_ICONS } from '../common/featureIcons';
import { IllustrateRows } from '../common/IllustrateRows';
import { PerCharacter } from '../common/TaskPrompt';
import { ILLUSTRATE_NOTE, ILLUSTRATE_NOTE_UNSENT, heldBy, scopeTag } from '../common/words';
import { useCaptured } from '../session';
import { Divider, Menu, Section, Stack, Text, TextField, ToolButton } from '../ui';
import type { RowTool } from './ChatToolRow';
import type { IllustrateSetup } from '../../runtime/library/characters';
import type { PromptDoor } from '../common/TaskPrompt';
import { sendsIllustrateNote, type sceneWriterOf } from '../../runtime/tasks/illustrate';
import { illustrationPrompt } from '../../runtime/library/prompts';
import type { ChatSettingsActions } from './useChatSettings';
import type { IllustrationActions } from './useChatIllustrations';
import { useChatNote } from './useChatNote';

type Props = {
  id: string | null;
  illustrate: IllustrateSetup;
  note: string | undefined;
  // null while a plugin holds the chat's 삽화.
  sceneWriter: ReturnType<typeof sceneWriterOf> | null;
  card: { name: string } | null;
  // The plugin the chat's 삽화 is handed to, by name.
  holder: string | null;
  onChange: IllustrationActions['setIllustrate'];
  onOwnChange: IllustrationActions['setOwnIllustrate'];
  onSaveNote: ChatSettingsActions['setIllustrateNote'];
  onEditPrompt: (door: PromptDoor) => void;
};

export const illustrateTool = (props: Props): RowTool => ({ key: 'illustrate', label: '삽화', icon: FEATURE_ICONS.illustrate, live: props.illustrate.auto || Boolean(props.note), node: <ChatIllustrate {...props} />, open: <IllustrateForm {...props} /> });

function ChatIllustrate(props: Props) {
  const { illustrate, note } = props;
  return (
    <Menu
      kind="dialog"
      size="form"
      place="above-start"
      label="삽화"
      trigger={(opener) => <ToolButton icon={FEATURE_ICONS.illustrate} label="삽화" phone="icon" detail={illustrate.auto ? '자동 삽화 켜짐' : undefined} mark={illustrate.auto || note ? { kind: 'dot' } : undefined} {...opener} />}
    >
      <IllustrateForm {...props} />
    </Menu>
  );
}

function IllustrateForm({ id, illustrate, note, sceneWriter, card, holder, onChange, onOwnChange, onSaveNote, onEditPrompt }: Props) {
  return (
    <Section level={3} title="삽화" tag={scopeTag(card && illustrate.own ? 'character' : 'default')}>
      <Stack gap="related">
        {holder !== null && <Text variant="note">{`${heldBy('illustrate', holder)}.`}</Text>}
        <IllustrateRows illustrate={illustrate} sceneWriter={sceneWriter} card={card} opens="up" onChange={onChange} onEditPrompt={onEditPrompt}>
          <PerCharacter card={card} own={illustrate.own} onChange={onOwnChange} />
        </IllustrateRows>
        <Divider variant="menu" />
        <NoteEditor id={id} note={note} prompt={illustrate.prompt} held={holder !== null} onSave={onSaveNote} />
      </Stack>
    </Section>
  );
}

// held: a plugin holds the chat's 삽화 and reads the note itself, whatever the 삽화 prompt sends.
function NoteEditor({ id, note, prompt, held, onSave }: { id: string | null; note: string | undefined; prompt: string | undefined; held: boolean; onSave: Props['onSaveNote'] }) {
  const chosen = useCaptured((store) => illustrationPrompt(store, prompt), [prompt]);
  const { text, status, change } = useChatNote('illustrate-note', id, note, onSave, null, '');
  const unsent = !held && text.trim() !== '' && chosen.kind === 'prompt' && !sendsIllustrateNote(chosen.prompt.value);
  return (
    <TextField
      label={ILLUSTRATE_NOTE}
      lines={4}
      value={text}
      onChange={change}
      placeholder="예: 아리는 지금 잠옷 차림. 배경은 비 오는 밤."
      help="지금 이 채팅의 삽화에만 적용돼요."
      error={unsent ? ILLUSTRATE_NOTE_UNSENT : undefined}
      action={
        <Text variant="note">
          {status}
        </Text>
      }
    />
  );
}
