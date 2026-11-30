import { useEffect, useState, type ReactNode } from 'react';
import { refOf, sameModelRef } from '../../connectors/assignment';
import type { Voice } from '../../connectors/types';
import type { SpeechAs, SpeechPart, SpeechPick, SpeechSwitches } from '../../model/speech';
import type { SpeechSetup } from '../../runtime/library/characters';
import { speakingModels, speechRoute, voiceOn, voicesOf, type SpeechFailure, type SpeechRoute } from '../../runtime/tasks/speech';
import { useConnections, useSession, useStore } from '../session';
import { navigate } from '../shell/router';
import { Button, ChipButton, Divider, Empty, Menu, MenuHeading, MenuItem, SettingGroup, SettingRow, Switch, useMenuClose } from '../ui';
import { newOf } from './acts';
import { DetailFold } from './DetailFold';
import { describeSpeechFailure } from './failure';
import { LanguageChoices } from './IntoLanguage';
import { languageLabel } from './languages';
import { appliesTo } from './TaskPrompt';
import { useSearch } from './useSearch';
import { AUTO_SPEECH, FEATURE_NAMES, follows, NO_SPEECH_MODEL, NOT_PICKED, searchOf, SPANS, SPEECH_AS, SPEECH_AS_WORDS, SPEECH_MODEL, SPEECH_PART_NAMES, SPEECH_PARTS, TASK_MODELS, VOICE } from './words';

type Props = {
  speech: SpeechSetup;
  card: { name: string } | null;
  opens: 'up' | 'down';
  onChange: (change: Partial<SpeechSwitches>) => void;
  // Rows that belong with the switch, such as the chat's 캐릭터별 설정.
  children?: ReactNode;
};

// The rows of 음성 the chat's dialog and 설정 › 음성 share.
export function SpeechRows({ speech, card, opens, onChange, children }: Props) {
  const group = (
    <SettingGroup label={FEATURE_NAMES.speech}>
      <SettingRow
        label={AUTO_SPEECH}
        help="응답이 오면 바로 소리 내어 읽어요. 읽을 때마다 음성 모델 사용량이 차감돼요."
        control={<Switch label={AUTO_SPEECH} checked={speech.auto} onChange={(auto) => onChange({ auto })} />}
      />
      <SpeechPickRows pick={speech} heading={appliesTo(card, speech.own)} opens={opens} onChange={onChange} />
      {children}
    </SettingGroup>
  );
  return (
    <DetailFold set={(speech.parts ? 1 : 0) + (speech.as ? 1 : 0)} above={group}>
      <SettingRow label={SPEECH_PARTS} help="대사는 큰따옴표, 속마음은 작은따옴표 안의 글이에요. 고르지 않은 부분은 건너뛰어요." control={<PartsMenu parts={speech.parts} opens={opens} onChange={(parts) => onChange({ parts })} />} />
      <SettingRow
        label={SPEECH_AS}
        help={`${SPEECH_AS_WORDS.original}은 번역이 보여도 원문을 읽어요. 언어를 고르면 읽기 전에 ${TASK_MODELS.translate}로 그 언어로 옮겨요. 읽을 때마다 번역 사용량이 들어요.`}
        control={<AsMenu as={speech.as} opens={opens} onChange={(as) => onChange({ as })} />}
      />
    </DetailFold>
  );
}

function AsMenu({ as, opens, onChange }: { as: SpeechAs | undefined; opens: 'up' | 'down'; onChange: (as: SpeechAs | undefined) => void }) {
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

const PARTS = Object.keys(SPEECH_PART_NAMES) as SpeechPart[];

// Every part read is no pick at all, and the last one read stays.
function PartsMenu({ parts, opens, onChange }: { parts: SpeechPart[] | undefined; opens: 'up' | 'down'; onChange: (parts: SpeechPart[] | undefined) => void }) {
  const read = parts ?? PARTS;
  const toggle = (part: SpeechPart) => {
    const next = PARTS.filter((each) => (each === part) !== read.includes(each));
    onChange(next.length === PARTS.length ? undefined : next);
  };
  return (
    <Menu
      place={opens === 'up' ? 'above-end' : 'below-end'}
      label={SPEECH_PARTS}
      trigger={(opener) => <ChipButton variant="field" opens={opens} label={parts ? parts.map((part) => SPEECH_PART_NAMES[part]).join(' · ') : SPANS.all} title={SPEECH_PARTS} {...opener} />}
    >
      {PARTS.map((part) => (
        <MenuItem key={part} label={SPEECH_PART_NAMES[part]} checked={read.includes(part)} multiple disabled={read.length === 1 && read[0] === part} onClick={() => toggle(part)} />
      ))}
    </Menu>
  );
}

// heading: what the pick applies to, over each menu's choices.
type PickProps = { pick: SpeechPick; heading: string; opens: 'up' | 'down'; onChange: (change: SpeechPick) => void };

// 음성 모델 and 목소리, the rows of a group: a chat's switches and 음성 만들기 each pick their own.
export function SpeechPickRows(props: PickProps) {
  const routes = speakingModels(useConnections());
  const route = speechRoute(useStore(), props.pick.model);
  return (
    <>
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
      {!('kind' in route) && <VoiceRow route={route} {...props} />}
    </>
  );
}

// A voice is a connection's, so a model on another connection leaves none picked.
function SpeechModelMenu({ routes, pick, heading, opens, onChange }: PickProps & { routes: SpeechRoute[] }) {
  const own = pick.model;
  const choice = speechRoute(useStore(), own);
  const choose = (route: SpeechRoute | null) => {
    const connection = (route ?? routes[0]!).connection.id;
    onChange({ model: route ? refOf(route.connection.id, route.model) : undefined, ...(pick.voice && pick.voice.connection !== connection && { voice: undefined }) });
  };
  return (
    <Menu
      place={opens === 'up' ? 'above-end' : 'below-end'}
      label={SPEECH_MODEL}
      trigger={(opener) => <ChipButton variant="field" opens={opens} label={'kind' in choice ? '연결된 모델에 없음' : choice.model.name} title={SPEECH_MODEL} tone={'kind' in choice ? 'warn' : 'plain'} {...opener} />}
    >
      <MenuHeading>{heading}</MenuHeading>
      <MenuItem label={follows(`첫 번째 ${SPEECH_MODEL}`)} description={routes[0]!.model.name} checked={!own} onClick={() => choose(null)} />
      {routes.flatMap((route, at) => {
        const item = <MenuItem key={`${route.connection.id}/${route.model.id}`} label={route.model.name} checked={!!own && sameModelRef(refOf(route.connection.id, route.model), own)} onClick={() => choose(route)} />;
        return routes[at - 1]?.connection.id === route.connection.id ? [item] : [<MenuHeading key={`heading/${route.connection.id}`}>{route.connection.value.label}</MenuHeading>, item];
      })}
    </Menu>
  );
}

function VoiceRow({ route, pick, heading, opens, onChange }: PickProps & { route: SpeechRoute }) {
  const voice = voiceOn(route, pick.voice);
  return (
    <SettingRow
      label={VOICE}
      error={voice ? undefined : '목소리를 선택해 주세요.'}
      control={
        <Menu
          place={opens === 'up' ? 'above-end' : 'below-end'}
          label={VOICE}
          trigger={(opener) => <ChipButton variant="field" opens={opens} label={voice?.name ?? NOT_PICKED} title={VOICE} tone={voice ? 'plain' : 'warn'} {...opener} />}
        >
          <MenuHeading>{heading}</MenuHeading>
          <Voices route={route} current={voice?.id ?? null} onPick={({ id, name }) => onChange({ voice: { connection: route.connection.id, id, name } })} />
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
