import type { Chat } from '../../model/chat';
import { live } from '../../model/library';
import type { AgentStage } from '../../model/prompt';
import type { ApiResult } from '../api';
import { featuresOf, type FeatureLayer, type FeatureOwner } from './features';
import { switched } from '../library/modules';
import { chatPrompt, ofSort, type StoredPrompt } from '../library/prompts';
import type { ObjectStore } from '../store/store';
import { accountSettings, changeSettings } from '../account-settings';

// Agent lists stack global → prompt → character → chat. Apart from their run (tasks/agents), so what reads the chat
// before any run, as its toggles do (chat-context togglesOf), reads them too.

type Reader = Pick<ObjectStore, 'get'>;
type Place = Pick<Chat, 'character' | 'prompt' | 'features' | 'agents'>;
export type AgentOwner = FeatureOwner;
export type Agent = StoredPrompt<'agent'>;

function layers(store: Reader, chat: Place): string[][] {
  const prompt = chatPrompt(store, chat);
  return [
    accountSettings(store).agents ?? [],
    prompt.kind === 'prompt' ? (prompt.prompt.value.agents ?? []) : [],
    chat.character === null ? [] : (store.get('character', chat.character)?.value.agents ?? []),
    chat.agents ?? [],
  ];
}

// Resolve farthest layer first; deduplicate at first occurrence. Ignore missing/binned/non-agent prompts.
function stacked(store: Reader, lists: string[][]): Agent[] {
  const ids = [...new Set(lists.flat())];
  return ids.flatMap((id) => {
    const prompt = live(store.get('prompt', id));
    return prompt && ofSort(prompt, 'agent') ? [prompt] : [];
  });
}

// What a chat runs, by stage: none while its 에이전트 기능 is off.
export function agentsOf(store: Reader, chat: Place): Record<AgentStage, Agent[]> {
  const all = featuresOf(store, chat).agents ? stacked(store, layers(store, chat)) : [];
  return { pre: all.filter(({ value }) => value.stage === 'pre'), post: all.filter(({ value }) => value.stage === 'post') };
}

// What a layer's list shows as already on: each agent the layers past it hold, by the farthest that holds it. A
// character's are what a new chat of it gets through the default prompt.
export function inheritedAgents(store: Reader, layer: FeatureLayer): Map<string, Exclude<AgentOwner['kind'], 'chat'>> {
  const [shared, prompt, character] = layers(store, layer.kind === 'chat' ? layer.chat : { character: null });
  const past = layer.kind === 'prompt' ? [shared!] : layer.kind === 'character' ? [shared!, prompt!] : [shared!, prompt!, character!];
  const kinds = ['settings', 'prompt', 'character'] as const;
  const held = new Map<string, Exclude<AgentOwner['kind'], 'chat'>>();
  past.forEach((list, at) => {
    for (const id of list) if (!held.has(id)) held.set(id, kinds[at]!);
  });
  return held;
}

// on false takes it off this layer only: a list never removes what another layer holds (design §6.16).
export const withAgent = <T extends { agents?: string[] }>(current: T, id: string, on: boolean): T => ({ ...current, agents: switched(current.agents, id, on) });

export function setAgentAt(store: ObjectStore, owner: AgentOwner, id: string, on: boolean): Promise<ApiResult<unknown>> {
  const set = <T extends { agents?: string[] }>(current: T): T => withAgent(current, id, on);
  if (owner.kind === 'settings') return changeSettings(store, set);
  if (owner.kind === 'prompt') return store.update('prompt', owner.id, (current) => (current.task === undefined ? set(current) : current));
  if (owner.kind === 'character') return store.update('character', owner.id, set);
  return store.update('chat', owner.id, set);
}
