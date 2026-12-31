import { useMemo } from 'react';
import { useFreshChat, type Draft } from './NewChat';
import type { ModelRef } from '../../connectors/assignment';
import type { Chat, RoomShown, Writes } from '../../model/chat';
import type { Feature } from '../../model/features';
import type { ChatPreset } from '../../model/settings';
import { setAgentAt, withAgent } from '../../runtime/tasks/agent-lists';
import type { ApiFailure, ApiResult } from '../../runtime/api';
import { chatModel, setChatModel, withMainModel } from '../../runtime/models/assignment';
import { pickChatPreset as pickPreset } from '../../runtime/chat/presets';
import { setCast, setChatOwn, setRoomShown, setWebSearch, withCast, withOwn, withPrompt, withPromptOut, withRoomShown, withWebSearch, type Own } from '../../runtime/chat/chat-log';
import { setFeatureAt, withFeature } from '../../runtime/tasks/features';
import { chatPersona, pinPersona, setCurrentPersona } from '../../runtime/library/personas';
import { chatPrompt } from '../../runtime/library/prompts';
import { useCaptured, useSession } from '../session';
import { useToast } from '../toast';

export type ChatSettingsActions = ReturnType<typeof useChatSettings>['actions'];

export function useChatSettings(id: string | null, saved: Chat | null, character: string | null) {
  const { store } = useSession();
  const toast = useToast();
  const fresh = useFreshChat();
  const unsaved = fresh?.draft;
  const chat: Chat = useMemo(() => saved ?? { title: null, character, ...(unsaved ?? { models: {} }) }, [saved, character, unsaved]);
  const { route, prompt, persona } = useCaptured((store) => ({ route: chatModel(store, chat, 'main'), prompt: chatPrompt(store, chat), persona: chatPersona(store, chat) }), [chat]);

  // Unsaved chats carry settings into first save. Afterward patch the latest stored copy, never render snapshots,
  // so other devices' settings survive.
  async function change(local: (current: Draft) => Draft, persist: (id: string) => Promise<ApiResult<unknown>>): Promise<{ ok: true } | ApiFailure> {
    if (id) return persist(id);
    if (!fresh) return { ok: false, error: 'gone' };
    fresh.change(local);
    return { ok: true };
  }

  async function pickModel(ref: ModelRef | null, afterPick?: () => void) {
    const result = await change((current) => withMainModel(current, ref), (id) => setChatModel(store, id, ref));
    if (!result.ok) return toast.failed(result);
    afterPick?.();
  }

  // null: follow the default again. A new chat holds it until its first send. The caller reports a failure.
  const setOwn = (field: Own, value: string | null) => change((current) => withOwn(current, field, value), (id) => setChatOwn(store, id, field, value));

  const setPrompt = (value: string | null) => change((current) => withPrompt(current, character, value), (id) => store.update('chat', id, (current) => withPrompt(current, character, value)));
  const keepPromptOut = () => change(withPromptOut, (id) => store.update('chat', id, withPromptOut));

  // The answer holds the pick's undo.
  const pickChatPreset = (preset: ChatPreset) => pickPreset(store, chat, preset, (apply) => change(apply, (id) => store.update('chat', id, apply)));

  // A pick is this chat's persona and the current one, which a chat not saved yet follows.
  async function choosePersona(persona: string): Promise<{ ok: true } | ApiFailure> {
    const own = await setOwn('persona', persona);
    return own.ok ? setCurrentPersona(store, persona) : own;
  }

  // A new chat's 시작 전 설문 answers, which its first save starts it from.
  const startWith = (variables: Writes) => fresh?.change((current) => ({ ...current, variables }));

  function changeCast(ids: string[]) {
    toast.settled(change((current) => withCast(current, chat.character, ids), (id) => setCast(store, id, ids)));
  }

  return {
    chat,
    route,
    prompt,
    persona,
    actions: {
      pickModel,
      pickChatPreset,
      setPrompt,
      keepPromptOut,
      setNote: (value: string | null) => setOwn('note', value),
      setIllustrateNote: (value: string | null) => setOwn('illustrateNote', value),
      choosePersona,
      pinPersona: (persona: string | null) => pinPersona(store, chat.character!, persona),
      setCast: changeCast,
      setWebSearch: (on: boolean) => toast.settled(change((current) => withWebSearch(current, on), (id) => setWebSearch(store, id, on))),
      showRoom: (module: string, shown: RoomShown | null) => toast.settled(change((current) => withRoomShown(current, module, shown), (id) => setRoomShown(store, id, module, shown))),
      startWith,
      setFeature: (feature: Feature, value: boolean | null) => change((current) => withFeature(current, feature, value), (id) => setFeatureAt(store, { kind: 'chat', id }, feature, value)),
      setAgent: (agent: string, on: boolean) => change((current) => withAgent(current, agent, on), (id) => setAgentAt(store, { kind: 'chat', id }, agent, on)),
    },
  };
}
