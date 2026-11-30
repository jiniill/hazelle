import { useState } from 'react';
import type { SpeechRole } from '../../model/speech';
import { setRoles } from '../../runtime/library/characters';
import { decideModel } from '../../runtime/models/assignment';
import { voiceOn, type SpeechRoute } from '../../runtime/tasks/speech';
import { useConnections, useSettings, useStore } from '../session';
import { navigate } from '../shell/router';
import { useToast } from '../toast';
import { Avatar, Button, Callout, Dialog, Empty, IconButton, List, ListItem, Section, SettingRow, TextField } from '../ui';
import { ACTS, addOf } from './acts';
import { describeSpeechFailure, rolesRefused, ROLES_REFUSED } from './failure';
import { howMany } from './pack';
import { VoiceChoice } from './VoiceMenu';
import { inSettings, MODEL_ROLES, NAME, NOT_PICKED, opens, SAVE, SPEECH_PART_NAMES, SPEECH_ROLES, THINGS, VOICE, VOICE_ELSEWHERE } from './words';

const CAST_HELP = `${SPEECH_PART_NAMES.dialogue}와 ${SPEECH_PART_NAMES.thought}마다 ${MODEL_ROLES.decide}이 누가 말하는지 구분해 그 ${VOICE}로 읽어요. ${SPEECH_ROLES}에 없는 사람은 캐릭터의 ${VOICE}로 읽어요. 읽을 때마다 ${MODEL_ROLES.decide}을 한 번 써요.`;
const castCount = (roles: readonly SpeechRole[]) => howMany(roles.length, THINGS.character.unit);

// What stops a reading by 배역 before it starts, said where 배역 stand: no 판단 모델, or the one assigned gone.
function useUnjudged(): string | null {
  // decideModel reads the account's roles and connections.
  useSettings();
  useConnections();
  const judge = decideModel(useStore());
  return 'kind' in judge ? describeSpeechFailure({ kind: 'no-decide-model', failure: judge }) : null;
}

// The character editor's 배역 (design §6.19), under its 음성: who the card plays and the voice each reads in. A new one
// goes last; the order is the user's and is not changed here.
export function SpeechCast({ id, route, roles }: { id: string; route: SpeechRoute; roles: readonly SpeechRole[] }) {
  const store = useStore();
  const toast = useToast();
  const unjudged = useUnjudged();
  // The member whose dialog is open, or 'new' for 추가.
  const [editing, setEditing] = useState<number | 'new' | null>(null);

  async function save(next: readonly SpeechRole[]) {
    const saved = await setRoles(store, id, next);
    if (!saved.ok) {
      const refused = rolesRefused(saved);
      if (refused) toast.error(refused);
      else toast.failed(saved);
    }
    return saved.ok;
  }

  async function remove(at: number) {
    const gone = roles[at]!;
    if (await save(roles.toSpliced(at, 1))) toast.undoable(`'${gone.name}' ${SPEECH_ROLES}을 삭제했어요.`, () => setRoles(store, id, (store.get('character', id)?.value.voices?.roles ?? []).toSpliced(at, 0, gone)));
  }

  const add = () => setEditing('new');
  return (
    <Section
      title={SPEECH_ROLES}
      note={castCount(roles)}
      help={CAST_HELP}
      action={
        <Button variant="ghost" icon={ACTS.create.icon} onClick={add}>
          {ACTS.create.label}
        </Button>
      }
    >
      {unjudged && roles.length > 0 && <Callout tone="warn" action={{ label: opens(inSettings('models')), onClick: () => navigate({ kind: 'models' }) }}>{unjudged}</Callout>}
      {roles.length > 0 ? (
        <List label={SPEECH_ROLES} box>
          {roles.map((role, at) => (
            <ListItem
              key={role.name}
              leading={<Avatar face={role.name} size="sm" />}
              title={role.name}
              note={role.voice.name}
              error={voiceOn(route, role.voice) ? undefined : VOICE_ELSEWHERE}
              onClick={() => setEditing(at)}
              control={<IconButton icon={ACTS.remove.icon} size="sm" label={`${role.name} ${ACTS.remove.label}`} onClick={() => void remove(at)} />}
            />
          ))}
        </List>
      ) : (
        <Empty
          variant="section"
          action={
            <Button variant="secondary" icon={ACTS.create.icon} onClick={add}>
              {addOf(SPEECH_ROLES)}
            </Button>
          }
        >
          {`${SPEECH_ROLES}이 없어요.`}
        </Empty>
      )}
      {editing !== null && (
        <RoleDialog
          route={route}
          role={editing === 'new' ? undefined : roles[editing]}
          taken={roles.filter((_, at) => at !== editing).map(({ name }) => name)}
          onSave={(role) => save(editing === 'new' ? [...roles, role] : roles.with(editing, role))}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  );
}

// role: the member changed, absent for a new one. taken: the other members' names.
type DialogProps = { route: SpeechRoute; role: SpeechRole | undefined; taken: readonly string[]; onSave: (role: SpeechRole) => Promise<boolean>; onClose: () => void };

export function RoleDialog({ route, role, taken, onSave, onClose }: DialogProps) {
  const [name, setName] = useState(role?.name ?? '');
  const [voice, setVoice] = useState(role?.voice);
  const twice = taken.includes(name.trim());
  const ready = name.trim() && voice && !twice ? { name, voice } : null;
  const elsewhere = voice !== undefined && !voiceOn(route, voice);
  return (
    <Dialog
      title={role?.name ?? addOf(SPEECH_ROLES)}
      onClose={onClose}
      onSubmit={() => ready && void onSave(ready).then((saved) => saved && onClose())}
      actionsLayout="full"
      actions={
        <Button type="submit" disabled={!ready}>
          {role ? SAVE : ACTS.create.label}
        </Button>
      }
    >
      <TextField label={NAME} value={name} onChange={setName} error={twice ? ROLES_REFUSED['named-twice'] : undefined} focus={!role} />
      <SettingRow
        label={VOICE}
        error={elsewhere ? VOICE_ELSEWHERE : undefined}
        control={<VoiceChoice label={VOICE} route={route} heading={`${name.trim() || `이 ${SPEECH_ROLES}`}의 ${SPEECH_PART_NAMES.dialogue}와 ${SPEECH_PART_NAMES.thought}을 읽어요.`} opens="down" shown={voice?.name ?? NOT_PICKED} warn={elsewhere} picked={voice} onPick={setVoice} />}
      />
    </Dialog>
  );
}

// The chat's 음성 form: a character's 배역 counted, and edited in its editor (onOpen).
export function CastRow({ roles, onOpen }: { roles: readonly SpeechRole[]; onOpen: () => void }) {
  const unjudged = useUnjudged();
  return (
    <SettingRow
      label={SPEECH_ROLES}
      help={CAST_HELP}
      error={unjudged ?? undefined}
      control={
        <Button variant="ghost" size="sm" place onClick={onOpen}>
          {castCount(roles)}
        </Button>
      }
    />
  );
}
