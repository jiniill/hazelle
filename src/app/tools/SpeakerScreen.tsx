import { Eraser, Square } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { audioExtension } from '../../connectors/audio';
import type { Spoken } from '../../connectors/types';
import { setToolSpeech, speechWith, toolSpeech, type SpeechFailure, type Stopped } from '../../runtime/tasks/speech';
import { ACTS } from '../common/acts';
import { download, fileNamed } from '../common/download';
import { describeSpeechFailure } from '../common/failure';
import { FEATURE_ICONS } from '../common/featureIcons';
import { sizeText } from '../common/size';
import { SpeechPickRows } from '../common/SpeechRows';
import { count } from '../common/typedNumber';
import { CLEAR, FEATURE_NAMES, READ_TEXT, STOP, TOOL_PAGES } from '../common/words';
import { useConnections, useSession, useSettings } from '../session';
import { backBar } from '../shell/router';
import type { Back } from '../shell/routes';
import { SHORTCUTS } from '../shortcuts';
import { useToast } from '../toast';
import { Button, Callout, NavBar, Panel, Row, Screen, SettingGroup, Text, TextField } from '../ui';
import { toolDesk } from './desk';

// made: the reading as one file, held by the desk alone. name: what its file is named by, the start of the text it read.
// failure: why it did not sound to its end.
type Run =
  | { kind: 'idle' }
  | { kind: 'making' }
  | { kind: 'made'; spoken: Spoken; name: string; playing: boolean; failure: SpeechFailure | null }
  | { kind: 'failed'; failure: SpeechFailure };

const useDesk = toolDesk<{ text: string; run: Run }>({ text: '', run: { kind: 'idle' } });

const NAME_MOST = 24;
// The failures another try may get past, the call's and the player's; the others wait for a pick or a text.
const RETRIED = new Set<SpeechFailure['kind']>(['unspoken', 'not-audio', 'unjoined', 'blocked', 'unplayable']);

export function SpeakerScreen({ back }: { back: Back | null }) {
  const session = useSession();
  const { store, speaker } = session;
  // toolSpeech and speechWith read these.
  useSettings();
  useConnections();
  const toast = useToast();
  const [{ text, run }, change] = useDesk(session);
  const setRun = (run: Run) => change({ run });
  // The page's one reading: a newer press takes it, and what an older one still settles is not shown.
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const making = run.kind === 'making';
  const ready = !('kind' in speechWith(store, toolSpeech(store))) && text.trim() !== '';

  function begin() {
    abort.current?.abort();
    return (abort.current = new AbortController());
  }

  async function hear(taken: AbortController, made: { spoken: Spoken; name: string }, heard: Promise<SpeechFailure | Stopped | null>) {
    setRun({ kind: 'made', ...made, playing: true, failure: null });
    const unheard = await heard;
    if (abort.current === taken) setRun({ kind: 'made', ...made, playing: false, failure: unheard?.kind === 'stopped' ? null : unheard });
  }

  async function make() {
    const taken = begin();
    setRun({ kind: 'making' });
    const made = await speaker.readLoose(text, taken.signal);
    if (abort.current !== taken) return;
    if (made.ok) return hear(taken, { spoken: made.spoken, name: text.trim().slice(0, NAME_MOST) }, made.heard);
    setRun(made.failure.kind === 'stopped' ? { kind: 'idle' } : { kind: 'failed', failure: made.failure });
  }

  function clear() {
    abort.current?.abort();
    abort.current = null;
    change({ text: '', run: { kind: 'idle' } });
  }

  return (
    <Screen width="form" top={<NavBar title={TOOL_PAGES.speaker} {...backBar(back)} />}>
      <SettingGroup label={TOOL_PAGES.speaker}>
        <SpeechPickRows
          pick={toolSpeech(store)}
          heading={`${TOOL_PAGES.speaker}에만 적용돼요. 채팅의 ${FEATURE_NAMES.speech} 설정은 그대로예요.`}
          opens="down"
          onChange={(picked) => toast.settled(setToolSpeech(store, picked))}
        />
      </SettingGroup>
      <TextField
        label={READ_TEXT}
        lines={10}
        value={text}
        count={text ? `${count(text.length)}자` : undefined}
        placeholder="글을 입력하거나 붙여 넣어 주세요."
        help="만든 음성은 저장되지 않아요. 파일로 내보내 보관해 주세요."
        readOnly={making}
        expand={SHORTCUTS.bigEdit.keys}
        onChange={(text) => change({ text })}
      />
      <Row kind="actions">
        <Button variant="ghost" size="sm" icon={Eraser} disabled={making || (!text && run.kind === 'idle')} onClick={clear}>
          {CLEAR}
        </Button>
        {making ? (
          <Button variant="secondary" size="sm" icon={Square} onClick={() => abort.current?.abort()}>
            {STOP}
          </Button>
        ) : (
          <Button size="sm" icon={FEATURE_ICONS.speech} disabled={!ready} onClick={() => void make()}>
            만들기
          </Button>
        )}
      </Row>
      {making && <Text variant="note">음성을 만들고 있어요. 만들어지는 대로 들려드릴게요.</Text>}
      {run.kind === 'failed' && (
        <Callout tone="warn" action={RETRIED.has(run.failure.kind) && ready ? { label: ACTS.retry.label, onClick: () => void make() } : undefined}>
          {`음성을 만들지 못했어요. ${describeSpeechFailure(run.failure, 'tool')}`}
        </Callout>
      )}
      {run.kind === 'made' && (
        <Made
          run={run}
          onListen={() => {
            const taken = begin();
            void hear(taken, run, speaker.replay(run.spoken, taken.signal));
          }}
          onStop={() => abort.current?.abort()}
        />
      )}
    </Screen>
  );
}

function Made({ run, onListen, onStop }: { run: Extract<Run, { kind: 'made' }>; onListen: () => void; onStop: () => void }) {
  const { spoken, name, playing, failure } = run;
  const extension = audioExtension(spoken.type);
  return (
    <Panel title="만든 음성" note={`${extension?.toUpperCase() ?? spoken.type} · ${sizeText(spoken.bytes.byteLength)}`}>
      {failure && <Callout tone="warn">{describeSpeechFailure(failure, 'tool')}</Callout>}
      {!extension && <Callout tone="warn">이 형식의 음성은 파일로 내보낼 수 없어요.</Callout>}
      <Row kind="actions">
        {playing ? (
          <Button variant="secondary" size="sm" icon={Square} onClick={onStop}>
            {STOP}
          </Button>
        ) : (
          <Button variant="secondary" size="sm" icon={ACTS.listen.icon} onClick={onListen}>
            {ACTS.listen.label}
          </Button>
        )}
        <Button variant="secondary" size="sm" icon={ACTS.export.icon} disabled={!extension} onClick={() => extension && download(fileNamed(name, TOOL_PAGES.speaker, extension), new Blob([spoken.bytes], { type: spoken.type }))}>
          {ACTS.export.label}
        </Button>
      </Row>
    </Panel>
  );
}
