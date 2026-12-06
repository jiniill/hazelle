import { useMemo, useState } from 'react';
import { standing, type Chat, type Message } from '../../model/chat';
import type { Drawn, IllustrateSwitches, Scene } from '../../model/illustration';
import type { Stored } from '../../model/kinds';
import { setIllustrate, setOwnIllustrate } from '../../runtime/library/characters';
import { chatIllustrate } from '../../runtime/tasks/features';
import { pictureSizes } from '../../engine/illustrate';
import { illustrateOwner, sceneWriterOf, type IllustrateFailure } from '../../runtime/tasks/illustrate';
import { dropPicture as dropped, undropPicture } from '../../runtime/chat/message-acts';
import { illustrationPrompt } from '../../runtime/library/prompts';
import { describeIllustrateFailure } from '../common/failure';
import { useCaptured, useChildren, useIllustrating, useSession } from '../session';
import { useToast } from '../toast';
import { useToldFailures } from './useToldFailures';

// The failures a toast already said: each is said once, though the chat is left and opened again, and once for all the
// scenes of a run it failed together.
const told = new WeakSet<IllustrateFailure>();

function picturesByVersion(illustrations: Stored<'illustration'>[], messages: readonly Message[]): ReadonlyMap<string, Stored<'illustration'>[]> {
  const standingIds = standing(messages);
  const versions = new Map<string, Stored<'illustration'>[]>();
  for (const picture of [...illustrations].sort((a, b) => a.value.at - b.value.at)) {
    const version = standingIds.get(picture.value.version);
    if (!version) continue;
    const pictures = versions.get(version);
    if (pictures) pictures.push(picture);
    else versions.set(version, [picture]);
  }
  return versions;
}

// 어떻게 바꿀까요?: the scene a picture had and what it was drawn from, drawn again once the scene is changed. paragraphs:
// how many its version holds.
export type Reshaping = { message: string; version: string; scene: Scene; sent: Drawn['sent']; paragraphs: number };
export type IllustrationActions = ReturnType<typeof useChatIllustrations>['actions'];

export function useChatIllustrations(chatId: string, id: string | null, chat: Chat, messages: readonly Message[]) {
  const { character } = chat;
  const session = useSession();
  const { store, illustrator } = session;
  const toast = useToast();
  const { illustrate, sceneWriter, prompt, holder } = useCaptured((store) => {
    const illustrate = chatIllustrate(store, chat);
    const holder = illustrateOwner(store, chat);
    return { illustrate, sceneWriter: holder ? null : sceneWriterOf(store, chat), prompt: illustrationPrompt(store, illustrate.prompt), holder };
  }, [chat]);
  // The frame a picture being drawn or placed takes: the 삽화 prompt's size tier; without a prompt nothing is drawn.
  const sizes = pictureSizes(prompt.kind === 'prompt' ? prompt.prompt.value : {});
  const illustrations = useChildren('illustration', id);
  const pictures = useMemo(() => picturesByVersion(illustrations, messages), [illustrations, messages]);
  const illustrating = useIllustrating();
  // Settled by the switch and the pictures, not by a picture landing, so the story moves aside before one does.
  const stage = illustrate.auto || illustrations.length > 0 || [...illustrating.values()].some((drawing) => drawing.chat === chatId);
  const [reshaping, setReshaping] = useState<Reshaping | null>(null);

  useToldFailures(illustrating, chatId, {
    told,
    failures: (drawing) => [drawing.failure, ...drawing.sketches.map((sketch) => sketch.failure)],
    key: (failure) => failure,
    describe: describeIllustrateFailure,
  });

  function setIllustrateSwitches(change: Partial<IllustrateSwitches>) {
    toast.settled(setIllustrate(store, character, change));
  }

  function setOwnIllustrateSwitches(own: boolean) {
    toast.settled(setOwnIllustrate(store, character!, own));
  }

  // scene: one already written, drawn again with no scene call. spend: the user's 그래도 만들기 on a picture that may cost.
  // slot: the holding plugin's picture to make again.
  function draw(message: string, version: string, scene: Scene | null = null, spend = false, slot?: string) {
    if (id) illustrator.draw(id, message, version, { scene, spend, ...(slot !== undefined && { slot }) });
  }

  function dropPicture(picture: Stored<'illustration'>) {
    toast.settled(dropped(session, picture));
    toast.undoable('삽화를 삭제했어요.', () => undropPicture(session, picture));
  }

  return {
    illustrate, sceneWriter, pictures, pictureSizes: sizes, illustrating, stage, reshaping,
    // The plugin the chat's 삽화 is handed to, by its module's id, and its name.
    illustrateHolder: holder?.module ?? null, illustrateHolderName: holder?.tool.manifest.displayName ?? null,
    actions: {
      setIllustrate: setIllustrateSwitches,
      setOwnIllustrate: setOwnIllustrateSwitches,
      draw,
      dismissIllustration: (message: string, scene: Scene | null) => illustrator.dismiss(message, scene),
      dropPicture,
      reshape: setReshaping,
    },
  };
}
