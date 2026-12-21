import { Square } from 'lucide-react';
import type { ReactNode } from 'react';
import type { SpeechSetup } from '../../runtime/library/characters';
import type { Reading } from '../../runtime/tasks/speech';
import { ACTS } from '../common/acts';
import { FEATURE_ICONS } from '../common/featureIcons';
import { rateLabel, SPEECH_RATES } from '../common/reading';
import { CastRow } from '../common/SpeechCast';
import { SpeechRows } from '../common/SpeechRows';
import { FollowShared } from '../common/TaskPrompt';
import { minutes } from '../common/time';
import { AUTO_SPEECH, CLOSE, FEATURE_NAMES, scopeTag, SPEECH_FAILED, SPEECH_MAKING, SPEECH_RATE, SPEECH_SETTINGS, STOP, TO_READING } from '../common/words';
import { useDisplay } from '../display';
import { useShortcut } from '../shortcuts';
import { ChipButton, Divider, Menu, MenuItem, PlayerCapsule, Section, Stack, ToolButton, useMenuHandle, useMenuOpener } from '../ui';
import { useNow } from './ChatCache';
import type { RowTool } from './ChatToolRow';
import type { SpeechActions } from './useChatSpeech';

// This chat's reading and what is done to it. face, words: who reads and the first words read.
export type SpeechPlayer = {
  reading: Reading;
  face: ReactNode;
  words: string;
  heard: () => number;
  onGo: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onRetry: () => void;
  onDismiss: () => void;
};

type Props = {
  speech: SpeechSetup;
  card: { name: string } | null;
  onChange: SpeechActions['setSpeech'];
  onReset: SpeechActions['resetSpeech'];
  onVoicesChange: SpeechActions['setVoices'];
  // Opens the character's editor at its 기능, where its 배역 are edited.
  onCast: (() => void) | undefined;
  player: SpeechPlayer | null;
};

const NAME = FEATURE_NAMES.speech;

// The player is a stop, so it stands while the tool is hidden, and the row's labelled tools fold beside it.
export const speechTool = (props: Props): RowTool => ({
  key: 'speech',
  label: NAME,
  icon: FEATURE_ICONS.speech,
  live: props.speech.auto,
  running: props.player !== null,
  folds: props.player !== null,
  node: props.player ? <ChatSpeechPlayer {...props} player={props.player} /> : <ChatSpeech {...props} />,
  open: <SpeechForm {...props} />,
});

function ChatSpeech(props: Props) {
  const { auto } = props.speech;
  return (
    <Menu
      kind="dialog"
      size="form"
      place="above-start"
      label={NAME}
      trigger={(opener) => <ToolButton icon={FEATURE_ICONS.speech} label={NAME} phone="icon" detail={auto ? `${AUTO_SPEECH} 켜짐` : undefined} mark={auto ? { kind: 'dot' } : undefined} {...opener} />}
    >
      <SpeechForm {...props} />
    </Menu>
  );
}

// The 음성 tool while a reading stands: its form opens from the speed's menu.
function ChatSpeechPlayer({ player, ...props }: Props & { player: SpeechPlayer }) {
  const { reading } = player;
  const { display, changeDisplay } = useDisplay();
  const form = useMenuHandle();
  const openForm = useMenuOpener(form);
  const now = useNow(reading.failure ? null : Infinity);
  useShortcut('listenPause', () => {
    if (!reading.playing) return false;
    if (reading.paused) player.onResume();
    else player.onPause();
  });
  if (reading.failure) return <PlayerCapsule state="failed" words={SPEECH_FAILED} retry={{ label: ACTS.retry.label, onClick: player.onRetry }} close={{ label: CLOSE, onClick: player.onDismiss }} />;
  const rate = (
    <>
      <Menu label={SPEECH_RATE} place="above-end" trigger={(opener) => <ChipButton variant="ghost" size="xs" opens="up" label={rateLabel(display.speechRate)} title={SPEECH_RATE} {...opener} />}>
        {SPEECH_RATES.map((each) => (
          <MenuItem key={each} label={rateLabel(each)} checked={each === display.speechRate} onClick={() => changeDisplay({ speechRate: each })} />
        ))}
        <Divider variant="menu" />
        <MenuItem icon={FEATURE_ICONS.speech} label={SPEECH_SETTINGS} onClick={openForm.onClick} />
      </Menu>
      <Menu kind="dialog" size="form" place="above-end" label={NAME} handle={form} trigger={() => null}>
        <SpeechForm {...props} />
      </Menu>
    </>
  );
  const shared = { face: player.face, words: player.words, go: { label: TO_READING, onClick: player.onGo }, stop: { label: STOP, icon: Square, onClick: player.onStop }, rate };
  if (!reading.playing) return <PlayerCapsule {...shared} state="making" note={SPEECH_MAKING} time={`${Math.max(0, Math.floor((now - reading.began) / 1000))}초`} />;
  const toggle = reading.paused ? { ...ACTS.resume, onClick: player.onResume } : { ...ACTS.pause, onClick: player.onPause };
  return <PlayerCapsule {...shared} state={reading.paused ? 'paused' : 'playing'} time={minutes(Math.floor(player.heard()))} toggle={toggle} />;
}

function SpeechForm({ speech, card, onChange, onReset, onVoicesChange, onCast }: Omit<Props, 'player'>) {
  return (
    <Section level={3} title={NAME} tag={scopeTag(card ? 'character' : 'default')}>
      <Stack gap="related">
        <SpeechRows speech={speech} card={card} opens="up" onChange={onChange} onVoices={onVoicesChange}>
          {onCast && speech.roles?.length ? <CastRow roles={speech.roles} onOpen={onCast} /> : null}
        </SpeechRows>
        <FollowShared own={speech.own} onReset={onReset} />
      </Stack>
    </Section>
  );
}
