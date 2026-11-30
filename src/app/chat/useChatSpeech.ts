import { useEffect, useMemo } from 'react';
import type { Chat } from '../../model/chat';
import type { Stored } from '../../model/kinds';
import type { Speech, SpeechSwitches, SpeechVoices } from '../../model/speech';
import { setOwnSpeech, setSpeech, setVoices } from '../../runtime/library/characters';
import { chatSpeech } from '../../runtime/tasks/features';
import { sameSource, speechSource, type SpeechFailure } from '../../runtime/tasks/speech';
import { describeSpeechFailure } from '../common/failure';
import { useCaptured, useChildren, useSession, useSpeechReading } from '../session';
import { useToast } from '../toast';
import { useToldFailures } from './useToldFailures';

const told = new WeakSet<SpeechFailure>();

function keptByVersion(speeches: Stored<'speech'>[]): ReadonlyMap<string, Speech[]> {
  const versions = new Map<string, Speech[]>();
  for (const { value } of speeches) versions.set(value.version, [...(versions.get(value.version) ?? []), value]);
  return versions;
}

export type SpeechActions = ReturnType<typeof useChatSpeech>['actions'];

export function useChatSpeech(chatId: string, id: string | null, chat: Chat) {
  const { character } = chat;
  const { store, speaker } = useSession();
  const toast = useToast();
  const speech = useCaptured((store) => chatSpeech(store, chat), [chat]);
  const speeches = useChildren('speech', id);
  const kept = useMemo(() => keptByVersion(speeches), [speeches]);
  const reading = useSpeechReading();
  const readings = useMemo(() => new Map(reading ? [[reading.message, reading]] : []), [reading]);

  useToldFailures(readings, chatId, { told, failures: (reading) => [reading.failure], key: (failure) => failure, describe: describeSpeechFailure });

  // 자동 읽기 starts a reading without a press, which a phone plays only once a press on the page has played one.
  useEffect(() => {
    if (!speech.auto) return;
    const unlock = () => speaker.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [speech.auto, speaker]);

  // original: the message shows its original over a translation it has (원문 보기).
  function listen(message: string, version: string, original: boolean, remake = false) {
    if (!id) return;
    speaker.unlock();
    speaker.play(id, message, version, { original, remake });
  }

  return {
    speech,
    // This chat's reading, under way or failed; null with none.
    speechReading: reading?.chat === id ? reading : null,
    heard: speaker.heard,
    // Whether what 듣기 would read of the version now is kept read: translated, it has a translation; original, it shows
    // its original over it.
    keptOf: (version: string, translated: boolean, original: boolean) => kept.get(version)?.some((held) => sameSource(held, speechSource(speech.as, translated, original))) ?? false,
    actions: {
      setSpeech: (change: Partial<SpeechSwitches>) => toast.settled(setSpeech(store, character, change)),
      setOwnSpeech: (own: boolean) => toast.settled(setOwnSpeech(store, character!, own)),
      setVoices: (change: Partial<SpeechVoices>) => toast.settled(setVoices(store, character, change)),
      listen,
      stopListening: () => speaker.stop(),
      pauseListening: () => speaker.pause(),
      resumeListening: () => speaker.resume(),
      dismissListening: () => speaker.dismiss(),
    },
  };
}
