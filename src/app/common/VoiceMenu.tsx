import { Square } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Voice } from '../../connectors/types';
import type { VoicePick } from '../../model/speech';
import { voiceOn, voicesOf, type SpeechFailure, type SpeechRoute } from '../../runtime/tasks/speech';
import { useSession } from '../session';
import { useToast } from '../toast';
import { ChipButton, Empty, IconButton, Menu, MenuHeading, MenuItem, useMenuClose } from '../ui';
import { ACTS } from './acts';
import { describeSpeechFailure } from './failure';
import { useSearch } from './useSearch';
import { voiceTags } from './voiceLabels';
import { searchOf, STOP, VOICE } from './words';

// A field that opens the route's voices, wherever one is picked. shown: the pick's name, or what stands for none; heading:
// what the pick is for; first: a choice above the voices, such as following another layer's.
type ChoiceProps = { label: string; route: SpeechRoute; heading: string; opens: 'up' | 'down'; shown: string; warn: boolean; picked: VoicePick | undefined; first?: ReactNode; onPick: (voice: VoicePick) => void };

export function VoiceChoice({ label, route, heading, opens, shown, warn, picked, first, onPick }: ChoiceProps) {
  return (
    <Menu place={opens === 'up' ? 'above-end' : 'below-end'} label={label} trigger={(opener) => <ChipButton variant="field" opens={opens} label={shown} title={label} tone={warn ? 'warn' : 'plain'} {...opener} />}>
      <MenuHeading>{heading}</MenuHeading>
      {first}
      <Voices route={route} current={voiceOn(route, picked)?.id ?? null} onPick={({ id, name }) => onPick({ connection: route.connection.id, id, name })} />
    </Menu>
  );
}

type Props = { route: SpeechRoute; current: string | null; onPick: (voice: Voice) => void };

// Mounted only while the menu is open, so each opening reads the account's voices again.
function Voices({ route, current, onPick }: Props) {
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

// The voice whose sample is asked for, sounding once it plays. Closing the menu unmounts the rows, which stops it.
type Previewing = { voice: string; sounding: boolean };

function VoiceChoices({ voices, current, onPick }: Omit<Props, 'route'> & { voices: Voice[] }) {
  const { speaker } = useSession();
  const toast = useToast();
  const close = useMenuClose();
  const [previewing, setPreviewing] = useState<Previewing | null>(null);
  // The rows' one preview: a newer press takes it, and what an older one still settles is not shown.
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const search = useSearch(voices, searchOf(VOICE), (voice) => [voice.name, ...voiceTags(voice)], {
    onEnter: (voice) => {
      close();
      onPick(voice);
    },
  });

  async function preview(voice: string, url: string) {
    abort.current?.abort();
    const taken = (abort.current = new AbortController());
    setPreviewing({ voice, sounding: false });
    const unheard = await speaker.preview(url, taken.signal, () => {
      if (abort.current === taken) setPreviewing({ voice, sounding: true });
    });
    if (abort.current !== taken) return;
    abort.current = null;
    setPreviewing(null);
    if (unheard && unheard.kind !== 'stopped') toast.error(describeSpeechFailure(unheard));
  }

  function stop() {
    abort.current?.abort();
    abort.current = null;
    setPreviewing(null);
  }

  return (
    <>
      {search.field}
      {search.none && <Empty variant="menu">{search.none}</Empty>}
      {search.found.map((voice) => {
        const heard = previewing?.voice === voice.id ? previewing : null;
        const sample = voice.preview;
        return (
          <MenuItem
            key={voice.id}
            label={voice.name}
            tags={voiceTags(voice)}
            sound={heard?.sounding}
            control={
              sample &&
              (heard ? (
                <IconButton icon={Square} size="sm" label={`${voice.name} ${STOP}`} busy={!heard.sounding} pressed={heard.sounding} onClick={stop} />
              ) : (
                <IconButton icon={ACTS.preview.icon} size="sm" label={`${voice.name} ${ACTS.preview.label}`} onClick={() => void preview(voice.id, sample)} />
              ))
            }
            checked={voice.id === current}
            onClick={() => onPick(voice)}
          />
        );
      })}
    </>
  );
}
