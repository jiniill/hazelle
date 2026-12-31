import { useSyncExternalStore } from 'react';
import { pinnedBy } from '../../runtime/models/assignment';
import { ModelMenu } from '../common/ModelMenu';
import { promptName } from '../common/words';
import { ChatPresetItems, useChatPresets } from './ChatPresets';
import type { OpenChat } from './useChat';

// The chat's model and the menu that picks another: in the header, or at the composer's foot where its shape stands
// an aside (useAside). Only one is mounted: the chat's other buttons open the same menu by its handle.
export function ChatModel({ chat, opens }: { chat: OpenChat; opens?: 'above-end' }) {
  const { place, route, modelMenu, actions } = chat;
  // MenuItem closes before it calls onPick. Keep the opener of this pick across that close.
  const { afterPick } = useSyncExternalStore(modelMenu.subscribe, modelMenu.read);
  const pin = pinnedBy(place, chat.prompt);
  const presets = useChatPresets(chat);
  return <ModelMenu phone="full" onConnect={() => actions.openDialog('first-key')} handle={modelMenu} place={opens} route={route} named={presets.current?.name} head={<ChatPresetItems presets={presets} onManage={() => actions.openDialog('presets')} />} pin={pin && { name: promptName(pin.value.name), open: () => actions.side({ kind: 'prompts', id: pin.id, pane: 'model' }) }} onPick={(ref) => actions.pickModel(ref, afterPick)} />;
}
