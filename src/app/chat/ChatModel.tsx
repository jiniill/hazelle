import { useSyncExternalStore } from 'react';
import { entryName } from '../../connectors/types';
import { pinnedBy } from '../../runtime/models/assignment';
import { conversationName } from '../common/ChatPromptPicker';
import { ModelMenu } from '../common/ModelMenu';
import { PICK_MODEL, promptName, THINGS } from '../common/words';
import { Divider, MenuItem, useNarrowHeader } from '../ui';
import { ChatPresetItems, useChatPresets } from './ChatPresets';
import type { OpenChat } from './useChat';

const promptOf = ({ prompt, promptOut, card }: OpenChat) => conversationName(prompt, promptOut && card === null);

// What the chat talks with, as a header with no room for its chips names it: the 대화 프리셋 it runs on, else its
// model and its prompt.
export function useChatSetup(chat: OpenChat) {
  const { current } = useChatPresets(chat);
  return current ? [current.name] : ['kind' in chat.route ? PICK_MODEL : entryName(chat.route.model), promptOf(chat)];
}

// The chat's model and the menu that picks another: in the header, or at the composer's foot where its shape stands
// an aside (useAside). Only one is mounted: the chat's other buttons open the same menu by its handle.
export function ChatModel({ chat, opens }: { chat: OpenChat; opens?: 'above-end' }) {
  const { place, route, modelMenu, actions } = chat;
  // MenuItem closes before it calls onPick. Keep the opener of this pick across that close.
  const { afterPick } = useSyncExternalStore(modelMenu.subscribe, modelMenu.read);
  const pin = pinnedBy(place, chat.prompt);
  const presets = useChatPresets(chat);
  // The prompt is picked here where its own chip does not stand.
  const prompts = useNarrowHeader() || opens;
  return <ModelMenu phone="full" onConnect={() => actions.openDialog('first-key')} handle={modelMenu} place={opens} route={route} named={presets.current?.name} head={
    <>
      <ChatPresetItems presets={presets} onManage={() => actions.openDialog('presets')} />
      {prompts && (
        <>
          <MenuItem label={THINGS.prompt.noun} description={promptOf(chat)} onClick={() => actions.openDialog('prompt')} />
          <Divider variant="menu" />
        </>
      )}
    </>
  } pin={pin && { name: promptName(pin.value.name), open: () => actions.side({ kind: 'prompts', id: pin.id, pane: 'model' }) }} onPick={(ref) => actions.pickModel(ref, afterPick)} />;
}
