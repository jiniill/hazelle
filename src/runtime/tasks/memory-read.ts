import type { MemoryFill } from '../../engine/pipeline';
import type { ChatScope } from '../../engine/render';
import { shown, type Chat, type Message } from '../../model/chat';
import { connectionRoute } from '../../connectors/registry';
import type { ModelSettings } from '../../connectors/settings';
import { replyLimit } from '../../connectors/types';
import { without } from '../../model/fields';
import type { Stored } from '../../model/kinds';
import { emptyMemory, memoryId, type Memory, type MemorySettings, type Source } from '../../model/memory';
import type { ToolUnit } from '../../model/tool';
import { accountTaskModel, type Route } from '../models/assignment';
import { featuresOf } from './features';
import type { MemoryFailure } from './memory';
import { taskWriter } from '../models/profiles';
import type { MemoryPrompt } from '../../model/prompt';
import { memoryPrompt } from '../library/prompts';
import type { ObjectStore } from '../store/store';
import { accountSettings } from '../account-settings';
import { toolsOf } from '../tools/store';

// budget, window and batch count tokens (model/memory MemorySettings).
export const MEMORY_DEFAULTS: MemorySettings = { on: true, budget: 25_000, window: 24_000, batch: 12_000 };

export type MemorySetup = MemorySettings & { own: boolean };

export const defaultMemory = (store: Pick<ObjectStore, 'get'>): MemorySettings => ({ ...MEMORY_DEFAULTS, ...accountSettings(store).memory });

export const memorySetup = (store: Pick<ObjectStore, 'get'>, chat: Chat): MemorySetup => (chat.memory ? { ...chat.memory, own: true } : { ...defaultMemory(store), own: false });

export const storedMemory = (store: Pick<ObjectStore, 'children'>, chat: string): Stored<'memory'> | undefined => store.children('memory', chat).find((entry) => entry.id === memoryId(chat));

export const chatMemory = (store: Pick<ObjectStore, 'children'>, chat: string): Memory => storedMemory(store, chat)?.value ?? emptyMemory();

export const sourcesOf = (messages: Message[]): Source[] => messages.map((message) => ({ message: message.id, version: shown(message).id }));

// First consented tool in pack order owns the slot, regardless of built-in memory feature switches.
// Unanswered claims leave built-in memory active while its setting/feature permit it.
type MemoryOwner = { kind: 'built-in'; setup: MemorySetup } | { kind: 'tool'; unit: ToolUnit } | null;

export function memoryOwner(store: ObjectStore, chat: Chat): MemoryOwner {
  const unit = toolsOf(store, chat).find(({ module, tool }) => tool.manifest.uses.includes('memory') && store.get('module', module)?.value.takesMemory === true);
  if (unit) return { kind: 'tool', unit };
  const setup = memorySetup(store, chat);
  return setup.on && featuresOf(store, chat).memory ? { kind: 'built-in', setup } : null;
}

export const shownOf = (messages: ChatScope['messages']) => messages.map(({ message, id: version }) => ({ message, version }));

// A tool covers no messages until its prompt answer arrives. Unsaved chats (id null) have no memory.
export function memoryFill(store: ObjectStore, id: string | null, chat: Chat, messages: ChatScope['messages']): MemoryFill | null {
  const owner = memoryOwner(store, chat);
  if (owner?.kind === 'tool') return { kind: 'tool', name: owner.unit.tool.manifest.displayName, text: '', through: -1 };
  return owner && { kind: 'built-in', memory: id === null ? emptyMemory() : chatMemory(store, id), budget: owner.setup.budget, shown: shownOf(messages), found: [] };
}

// The same slot over the scope a turn's scripts leave (ScriptPreview.rehearse).
export const memoryOver = (fill: MemoryFill | null, messages: ChatScope['messages']): MemoryFill | null => (fill?.kind === 'built-in' ? { ...fill, shown: shownOf(messages) } : fill);

export type Tools = { prompt: MemoryPrompt; route: Route; settings: ModelSettings };

export function memoryWriter(store: Pick<ObjectStore, 'get'>, chat: Chat): Tools | MemoryFailure {
  const prompt = memoryPrompt(store);
  if (prompt.kind === 'missing') return { kind: 'prompt-missing' };
  const writer = taskWriter(store, chat, accountTaskModel(store, 'memory'));
  if ('kind' in writer) return writer;
  // A reply's cap can cut a record short. Keep it only when the protocol needs a limit the catalog cannot supply.
  const { connection, model } = writer.route;
  const needsLimit = replyLimit(model) === null && connectionRoute(connection.value, model)?.codec.carries.numbers.maxOutput?.always;
  return { prompt: prompt.prompt.value, ...writer, settings: needsLimit ? writer.settings : without(writer.settings, 'maxOutput') };
}
