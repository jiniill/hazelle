import { useEffect, useState, type ReactNode } from 'react';
import { refOf, sameModelRef, type ModelRef } from '../../connectors/assignment';
import type { Voice } from '../../connectors/types';
import type { SpeechAs, SpeechPart, SpeechPick, SpeechSwitches, SpeechVoices, VoicePick } from '../../model/speech';
import { setVoices, speechSwitches, type SpeechSetup } from '../../runtime/library/characters';
import { speakingModels, speechRoute, voiceOn, voicesOf, type SpeechFailure, type SpeechRoute } from '../../runtime/tasks/speech';
import { useConnections, useSession, useSettings, useStore } from '../session';
import { navigate } from '../shell/router';
import { useToast } from '../toast';
import { Button, ChipButton, ChoiceSet, Divider, Empty, Menu, MenuHeading, MenuItem, Section, SettingGroup, SettingRow, Switch, useMenuClose } from '../ui';
import { newOf } from './acts';
import { DetailFold } from './DetailFold';
import { describeSpeechFailure } from './failure';
import { LanguageChoices } from './IntoLanguage';
import { languageLabel } from './languages';
import { appliesTo } from './TaskPrompt';
import { useSearch } from './useSearch';
import { AUTO_SPEECH, FEATURE_NAMES, follows, NO_SPEECH_MODEL, NOT_PICKED, SAME_AS_DIALOGUE, SCOPE, searchOf, SPEECH_AS, SPEECH_AS_WORDS, SPEECH_MODEL, SPEECH_PART_NAMES, SPEECH_PARTS, TASK_MODELS, VOICE, VOICE_NAMES } from './words';

type Card = { name: string };
type Opens = 'up' | 'down';

type Props = {
  speech: SpeechSetup;
  card: Card | null;
  opens: Opens;
  onChange: (change: Partial<SpeechSwitches>) => void;
  onVoices: (change: Partial<SpeechVoices>) => void;
  // Rows that belong with the switch, such as the chat's 캐릭터별 설정.
  children?: ReactNode;
};

// The rows of 음성 the chat's dialog and 설정 › 음성 share.
export function SpeechRows({ speech, card, opens, onChange, onVoices, children }: Props) {
  useConnections();
  const route = speechRoute(useStore(), speech.model);
  const group = (
    <SettingGroup label={FEATURE_NAMES.speech}>
      <SettingRow
        label={AUTO_SPEECH}
        help="응답이 오면 바로 소리 내어 읽어요. 읽을 때마다 음성 모델 사용량이 차감돼요."
        control={<Switch label={AUTO_SPEECH} checked={speech.auto} onChange={(auto) => onChange({ auto })} />}
      />
      <SpeechModelRow model={speech.model} heading={appliesTo(card, speech.own)} opens={opens} onChange={(model) => onChange({ model })} />
      {!('kind' in route) && <VoiceRows route={route} speech={speech} card={card} opens={opens} onChange={onVoices} />}
      {children}
    </SettingGroup>
  );
  return (
    <DetailFold set={(speech.parts ? 1 : 0) + (speech.as ? 1 : 0)} above={group}>
      <SettingRow label={SPEECH_PARTS} help="대사는 큰따옴표, 속마음은 작은따옴표 안의 글이에요. 고르지 않은 부분은 건너뛰어요." control={<ChoiceSet label={SPEECH_PARTS} options={PARTS} value={speech.parts ?? PARTS.map(({ value }) => value)} onChange={(parts) => onChange({ parts: parts.length === PARTS.length ? undefined : parts })} />} />
      <SettingRow
        label={SPEECH_AS}
        help={`${SPEECH_AS_WORDS.original}은 번역이 보여도 원문을 읽어요. 언어를 고르면 읽기 전에 ${TASK_MODELS.translate}로 그 언어로 옮겨요. 읽을 때마다 번역 사용량이 들어요.`}
        control={<AsMenu as={speech.as} opens={opens} onChange={(as) => onChange({ as })} />}
      />
    </DetailFold>
  );
}

// The character editor's 음성: the character's own voices, in the 음성 모델 its chats read with. Without one there is
// no voice to pick, and nothing is shown.
export function CharacterVoices({ id, card }: { id: string; card: Card }) {
  const store = useStore();
  const toast = useToast();
  // speechSwitches reads the shared voices and switches.
  useSettings();
  useConnections();
  const speech = speechSwitches(store, id);
  const route = speechRoute(store, speech.model);
  if ('kind' in route) return null;
  return (
    <Section title={FEATURE_NAMES.speech}>
      <SettingGroup label={FEATURE_NAMES.speech}>
        <VoiceRows route={route} speech={speech} card={card} opens="down" onChange={(change) => toast.settled(setVoices(store, id, change))} />
      </SettingGroup>
    </Section>
  );
}

function AsMenu({ as, opens, onChange }: { as: SpeechAs | undefined; opens: Opens; onChange: (as: SpeechAs | undefined) => void }) {
  const label = !as ? SPEECH_AS_WORDS.shown : as.kind === 'original' ? SPEECH_AS_WORDS.original : languageLabel(as.language);
  return (
    <Menu kind="dialog" place={opens === 'up' ? 'above-end' : 'below-end'} label={SPEECH_AS} trigger={(opener) => <ChipButton variant="field" opens={opens} label={label} title={SPEECH_AS} {...opener} />}>
      <MenuItem label={SPEECH_AS_WORDS.shown} checked={!as} onClick={() => onChange(undefined)} />
      <MenuItem label={SPEECH_AS_WORDS.original} checked={as?.kind === 'original'} onClick={() => onChange({ kind: 'original' })} />
      <Divider variant="menu" />
      <LanguageChoices value={as?.kind === 'language' ? as.language : null} onPick={(language) => onChange({ kind: 'language', language })} />
    </Menu>
  );
}

// Every part read is no pick at all.
const PARTS = (Object.entries(SPEECH_PART_NAMES) as [SpeechPart, string][]).map(([value, label]) => ({ value, label }));

// heading: what the pick applies to, over each menu's choices.
type PickProps = { pick: SpeechPick; heading: string; opens: Opens; onChange: (change: SpeechPick) => void };

// 음성 만들기's 음성 모델 and its one 목소리.
export function SpeechPickRows({ pick, heading, opens, onChange }: PickProps) {
  useConnections();
  const route = speechRoute(useStore(), pick.model);
  return (
    <>
      <SpeechModelRow model={pick.model} heading={heading} opens={opens} onChange={(model) => onChange({ model })} />
      {!('kind' in route) && <VoiceRow role="voice" route={route} heading={heading} opens={opens} picked={pick.voice} reads={pick.voice} first={null} onPick={(voice) => onChange({ voice })} />}
    </>
  );
}

type ModelProps = { model: ModelRef | undefined; heading: string; opens: Opens; onChange: (model: ModelRef | undefined) => void };

function SpeechModelRow(props: ModelProps) {
  const routes = speakingModels(useConnections());
  return (
    <SettingRow
      label={SPEECH_MODEL}
      error={routes.length ? undefined : NO_SPEECH_MODEL}
      control={
        routes.length ? (
          <SpeechModelMenu routes={routes} {...props} />
        ) : (
          <Button variant="ghost" size="sm" onClick={() => navigate({ kind: 'add-connection' })}>
            {newOf('연결')}
          </Button>
        )
      }
    />
  );
}

// Another connection's model clears no voice: voices are picked in several places, the shared ones and each
// character's, and one not on the model's connection says so in its row.
function SpeechModelMenu({ routes, model, heading, opens, onChange }: ModelProps & { routes: SpeechRoute[] }) {
  const choice = speechRoute(useStore(), model);
  return (
    <Menu
      place={opens === 'up' ? 'above-end' : 'below-end'}
      label={SPEECH_MODEL}
      trigger={(opener) => <ChipButton variant="field" opens={opens} label={'kind' in choice ? '연결된 모델에 없음' : choice.model.name} title={SPEECH_MODEL} tone={'kind' in choice ? 'warn' : 'plain'} {...opener} />}
    >
      <MenuHeading>{heading}</MenuHeading>
      <MenuItem label={follows(`첫 번째 ${SPEECH_MODEL}`)} description={routes[0]!.model.name} checked={!model} onClick={() => onChange(undefined)} />
      {routes.flatMap((route, at) => {
        const item = <MenuItem key={`${route.connection.id}/${route.model.id}`} label={route.model.name} checked={!!model && sameModelRef(refOf(route.connection.id, route.model), model)} onClick={() => onChange(refOf(route.connection.id, route.model))} />;
        return routes[at - 1]?.connection.id === route.connection.id ? [item] : [<MenuHeading key={`heading/${route.connection.id}`}>{route.connection.value.label}</MenuHeading>, item];
      })}
    </Menu>
  );
}

// What each reads as when nothing is picked anywhere: no voice, which stops a reading, or the 목소리.
const UNSET: Record<keyof SpeechVoices, string> = { voice: NOT_PICKED, narrator: SAME_AS_DIALOGUE };

// 목소리 and 서술 목소리 (design §6.19): a character's own, each menu first following the shared one; with no character the
// shared ones, 서술 목소리 first reading as the 목소리 does.
function VoiceRows({ route, speech, card, opens, onChange }: { route: SpeechRoute; speech: SpeechSetup; card: Card | null; opens: Opens; onChange: (change: Partial<SpeechVoices>) => void }) {
  const { picked, defaults } = speech.voices;
  const heading = card ? appliesTo(card, true) : `${VOICE}를 고르지 않은 캐릭터의 채팅에 적용돼요.`;
  const first = (role: keyof SpeechVoices) => (defaults ? { label: follows(SCOPE.default), description: defaults[role]?.name ?? UNSET[role] } : role === 'narrator' ? { label: SAME_AS_DIALOGUE } : null);
  return (
    <>
      {(['voice', 'narrator'] as const).map((role) => (
        <VoiceRow key={role} role={role} route={route} heading={heading} opens={opens} picked={picked[role]} reads={speech[role]} first={first(role)} onPick={(voice) => onChange({ [role]: voice })} />
      ))}
    </>
  );
}

const VOICE_HELP: Record<keyof SpeechVoices, string | undefined> = { voice: undefined, narrator: '따옴표 밖의 서술을 이 목소리로 읽어요. 대사와 속마음은 목소리로 읽어요.' };

// picked: the pick of the layer shown; reads: what a reading takes, the one picked or the one it follows; first: the
// choice of none at this layer, which follows.
type VoiceProps = {
  role: keyof SpeechVoices;
  route: SpeechRoute;
  heading: string;
  opens: Opens;
  picked: VoicePick | undefined;
  reads: VoicePick | undefined;
  first: { label: string; description?: string } | null;
  onPick: (voice: VoicePick | undefined) => void;
};

function VoiceRow({ role, route, heading, opens, picked, reads, first, onPick }: VoiceProps) {
  const label = VOICE_NAMES[role];
  const error = reads && !voiceOn(route, reads) ? `${SPEECH_MODEL}의 연결에 없는 ${VOICE}예요.` : !reads && role === 'voice' ? '목소리를 선택해 주세요.' : undefined;
  return (
    <SettingRow
      label={label}
      help={VOICE_HELP[role]}
      error={error}
      control={
        <Menu
          place={opens === 'up' ? 'above-end' : 'below-end'}
          label={label}
          trigger={(opener) => <ChipButton variant="field" opens={opens} label={reads?.name ?? UNSET[role]} title={label} tone={error ? 'warn' : 'plain'} {...opener} />}
        >
          <MenuHeading>{heading}</MenuHeading>
          {first && <MenuItem label={first.label} description={first.description} checked={!picked} onClick={() => onPick(undefined)} />}
          <Voices route={route} current={voiceOn(route, picked)?.id ?? null} onPick={({ id, name }) => onPick({ connection: route.connection.id, id, name })} />
        </Menu>
      }
    />
  );
}

// Mounted only while the menu is open, so each opening reads the account's voices again.
function Voices({ route, current, onPick }: { route: SpeechRoute; current: string | null; onPick: (voice: Voice) => void }) {
  const { credentials } = useSession();
  const [voices, setVoices] = useState<Voice[] | SpeechFailure | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    void voicesOf(credentials, route.connection, abort.signal).then((read) => {
      if (!abort.signal.aborted) setVoices(read.ok ? read.voices : read.failure);
    });
    return () => abort.abort();
  }, [credentials, route.connection]);
  if (voices === null) return <Empty variant="menu">목소리를 불러오는 중…</Empty>;
  if (!Array.isArray(voices)) return <Empty variant="menu">{describeSpeechFailure(voices)}</Empty>;
  if (!voices.length) return <Empty variant="menu">이 연결에 목소리가 없어요.</Empty>;
  return <VoiceChoices voices={voices} current={current} onPick={onPick} />;
}

function VoiceChoices({ voices, current, onPick }: { voices: Voice[]; current: string | null; onPick: (voice: Voice) => void }) {
  const close = useMenuClose();
  const search = useSearch(voices, searchOf(VOICE), ({ name, about }) => [name, about ?? ''], {
    onEnter: (voice) => {
      close();
      onPick(voice);
    },
  });
  return (
    <>
      {search.field}
      {search.none && <Empty variant="menu">{search.none}</Empty>}
      {search.found.map((voice) => (
        <MenuItem key={voice.id} label={voice.name} description={voice.about ?? undefined} checked={voice.id === current} onClick={() => onPick(voice)} />
      ))}
    </>
  );
}
