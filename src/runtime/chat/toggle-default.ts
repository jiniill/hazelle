import type { Chat } from '../../model/chat';
import type { Prompt, Toggle, ToggleLine } from '../../model/prompt';
import { keyInUse, withDefault } from '../../model/toggles';
import type { ApiFailure, ApiResult } from '../api';
import { dropToggleValue, setToggleValues } from '../library/characters';
import { changeToggles } from '../library/pack';
import { chatPrompt } from '../library/prompts';
import { declaringPack, type PresetOwner } from '../library/toggle-presets';
import type { ObjectStore } from '../store/store';
import { packsOf, togglesOf } from './chat-context';

type Done = { ok: true } | ApiFailure;

// Against the latest copy of the one that declares the toggle; one that declares it no longer is gone.
function setDefault(store: ObjectStore, owner: PresetOwner, key: string, value: string): Promise<Done> {
  const change = (lines: ToggleLine[]) => (keyInUse(lines, key) ? withDefault(lines, key, value) : null);
  const pack = declaringPack(owner);
  if (pack) return changeToggles(store, pack, change);
  return store.update('prompt', owner.id, (current): Prompt | null => {
    const toggles = change(current.toggles);
    return toggles && { ...current, toggles };
  });
}

// The value a chat's toggle stands at made the default of the one that declares it, for every chat that holds no value
// of its own for it. The chat's character lets its own go, so it follows the default from here on. Both land or
// neither. data: its undo.
export async function keepAsDefault(store: ObjectStore, chat: Chat, owner: PresetOwner, { key, default: was }: Toggle): Promise<ApiResult<() => Promise<Done>>> {
  const value = togglesOf(store, chat, chatPrompt(store, chat), packsOf(store, chat)).value(key);
  if (value === null) return { ok: false, error: 'gone' };
  const declared = await setDefault(store, owner, key, value);
  if (!declared.ok) return declared;
  const followed = await dropToggleValue(store, chat.character, key);
  if (!followed.ok) {
    await setDefault(store, owner, key, was);
    return followed;
  }
  return {
    ok: true,
    data: async () => {
      const back = await setDefault(store, owner, key, was);
      return back.ok ? setToggleValues(store, chat.character, { [key]: value }) : back;
    },
  };
}
