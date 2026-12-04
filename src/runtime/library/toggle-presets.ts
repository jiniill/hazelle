import type { PackOwner } from '../../model/library';
import type { TogglePreset } from '../../model/prompt';
import type { ToggleSource } from '../chat/chat-context';
import { changePackPresets } from './pack';
import type { ObjectStore } from '../store/store';
import { saved } from './saved';

// The one that declares the toggles holds their presets, so a fork or a copy takes them along.
export type PresetOwner = Pick<ToggleSource, 'from' | 'id'>;

// The pack of the card or module that declares them; null for a prompt, which holds its own.
export const declaringPack = ({ from, id }: PresetOwner): PackOwner | null => (from === 'prompt' ? null : { kind: from === 'card' ? 'character' : 'module', id });

export const togglePresets = (store: ObjectStore, owner: PresetOwner) =>
  saved<TogglePreset>((change) => {
    const pack = declaringPack(owner);
    if (pack) return changePackPresets(store, pack, change);
    return store.update('prompt', owner.id, (current) => (current.task === undefined ? { ...current, togglePresets: change(current.togglePresets ?? []) } : null));
  });
