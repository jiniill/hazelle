import { FEATURE_ICONS } from '../common/featureIcons';
import { IllustrateRows } from '../common/IllustrateRows';
import { PerCharacter } from '../common/TaskPrompt';
import { ToolFields } from '../common/ToolSetting';
import { EVERY_CHAT, FEATURE_NAMES, ILLUSTRATE_NOTE, ILLUSTRATE_NOTE_UNSENT, TOOL, heldBy, opens, scopeTag } from '../common/words';
import { useCaptured } from '../session';
import { Button, Divider, Menu, Row, Section, SettingGroup, Stack, Text, TextField, ToolButton, useMenuClose } from '../ui';
import type { RowTool } from './ChatToolRow';
import type { IllustrateSetup } from '../../runtime/library/characters';
import type { PromptDoor } from '../common/TaskPrompt';
import { sendsIllustrateNote, type sceneWriterOf } from '../../runtime/tasks/illustrate';
import { illustrationPrompt } from '../../runtime/library/prompts';
import type { ChatSettingsActions } from '../common/useChatSettings';
import type { IllustrationActions } from './useChatIllustrations';
import { useChatNote } from './useChatNote';

type Props = {
  id: string | null;
  illustrate: IllustrateSetup;
  note: string | undefined;
  sceneWriter: ReturnType<typeof sceneWriterOf>;
  card: { name: string } | null;
  onChange: IllustrationActions['setIllustrate'];
  onOwnChange: IllustrationActions['setOwnIllustrate'];
  onSaveNote: ChatSettingsActions['setIllustrateNote'];
  onEditPrompt: (door: PromptDoor) => void;
  onTool: (module: string) => void;
};

export function illustrateTool(props: Props): RowTool {
  const { illustrate, sceneWriter, note } = props;
  const hide = 'held' in sceneWriter && sceneWriter.held.tool.manifest.illustrate?.hide.includes('note');
  const live = illustrate.auto || Boolean(note && !hide);
  const label = FEATURE_NAMES.illustrate;
  const icon = FEATURE_ICONS.illustrate;
  const open = <IllustrateForm {...props} />;
  const node = (
    <Menu
      kind="dialog"
      size="form"
      place="above-start"
      label={label}
      trigger={(opener) => <ToolButton icon={icon} label={label} phone="icon" detail={illustrate.auto ? '자동 삽화 켜짐' : undefined} mark={live ? { kind: 'dot' } : undefined} {...opener} />}
    >
      {open}
    </Menu>
  );
  return { key: 'illustrate', label, icon, live, node, open };
}

function IllustrateForm({ id, illustrate, note, sceneWriter, card, onChange, onOwnChange, onSaveNote, onEditPrompt, onTool }: Props) {
  const holder = 'held' in sceneWriter ? sceneWriter.held : null;
  const manifest = holder?.tool.manifest;
  const hide = manifest?.illustrate?.hide;
  const fields = manifest?.settings.filter((field) => field.illustrate) ?? [];
  const close = useMenuClose();
  const page = holder && manifest?.page && <Button variant="secondary" size="sm" onClick={() => { close(); onTool(holder.module); }}>{opens(TOOL)}</Button>;
  return (
    <Stack gap="group">
      {holder && manifest && (fields.length ? (
        <Section level={3} title={manifest.displayName} help={EVERY_CHAT} tag={{ label: '삽화 담당' }} action={page}>
          <SettingGroup label={manifest.displayName}>
            <ToolFields module={holder.module} fields={fields} settings={holder.tool.settings} />
          </SettingGroup>
        </Section>
      ) : (
        <Row kind="spread">
          <Text variant="note">{`${heldBy('illustrate', manifest.displayName)}.`}</Text>
          {page}
        </Row>
      ))}
      <Section level={3} title={FEATURE_NAMES.illustrate} tag={scopeTag(card && illustrate.own ? 'character' : 'default')}>
        <Stack gap="related">
          <IllustrateRows illustrate={illustrate} sceneWriter={sceneWriter} hide={hide} card={card} opens="up" onChange={onChange} onEditPrompt={onEditPrompt}>
            <PerCharacter card={card} own={illustrate.own} onChange={onOwnChange} />
          </IllustrateRows>
          {!hide?.includes('note') && (
            <>
              <Divider variant="menu" />
              <NoteEditor id={id} note={note} prompt={illustrate.prompt} held={holder !== null} onSave={onSaveNote} />
            </>
          )}
        </Stack>
      </Section>
    </Stack>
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
