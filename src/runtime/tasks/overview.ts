import { hasMemoryBlock } from '../../engine/pipeline';
import { refOf, sameModelRef, type ModelRef, type Role } from '../../connectors/assignment';
import { keepsPromptOut, type Chat } from '../../model/chat';
import type { ToolUnit } from '../../model/tool';
import { live } from '../../model/library';
import { pinsModels } from '../../model/prompt';
import { accountRole, accountTaskModel, chatRole, type Route, type RolePick } from '../models/assignment';
import { agentsOf } from './agent-lists';
import { statusOf } from '../chat/chat-context';
import { speechWith } from './speech';
import { chatIllustrate, chatTranslate, chatSpeech, featureSources, featuresOf, SHARED_CHAT } from './features';
import { imageRoute, sceneWriterOf, type IllustrateFailure } from './illustrate';
import { mascotWriterOf, type MascotFailure } from './mascot';
import type { MemoryFailure } from './memory';
import { memoryOwner, memoryWriter } from './memory-read';
import { briefWriterOf, type PrereadFailure } from './preread';
import { chatPrompt, ofSort, type PromptChoice, type StoredPrompt } from '../library/prompts';
import type { ObjectStore } from '../store/store';
import { statusWriterOf, type StatusFailure } from './status';
import { translatorOf, type TranslatorFailure } from './translate';

// 내 구성: what runs on what in one chat, or in 공용 as a new chat with no character reads it. Each model comes from the
// resolver its feature runs on, so this page and the runtime cannot disagree.

type Failures = { translate: TranslatorFailure; illustrate: IllustrateFailure; memory: MemoryFailure; mascot: MascotFailure; preread: Exclude<PrereadFailure, { kind: 'stopped' }>; status: StatusFailure };
type Task = keyof Failures;
// draws: the image model 삽화 draws with.
type Extra = {
  memory: { block: boolean };
  translate: { switches: ReturnType<typeof chatTranslate> };
  illustrate: { draws: ReturnType<typeof imageRoute>; auto: boolean };
  status: { writers: ('with' | 'after')[] };
};
// own: the feature's own model, undefined while it follows 보조 모델. apart: the layer whose own setting decides it, a
// character's switches or, for 장기 기억, the chat's; false while it follows 공용. held:
// the plugin that holds the feature in the chat, which then runs on no model of the chat's.
export type TaskRun = { [T in Task]: { feature: T; on: boolean; own: ModelRef | undefined; apart: 'character' | 'chat' | false; runs: { route: Route } | Failures[T] | { held: ToolUnit } } & (T extends keyof Extra ? Extra[T] : unknown) }[Task];

export type Overview = {
  roles: Record<Role, RolePick>;
  allowed: ReturnType<typeof featuresOf>;
  sources: ReturnType<typeof featureSources>;
  speech: { auto: boolean; apart: boolean; runs: ReturnType<typeof speechWith> };
  agents: number;
  // 대화: the chat's prompt; pins, in 공용, the other conversation prompts that talk on a 대화 모델 of their own.
  talk: { out: boolean; prompt: PromptChoice; pins: { prompt: StoredPrompt<'conversation'>; ref: ModelRef }[] };
  tasks: TaskRun[];
  // Every added model this setup reaches: the roles' and the tasks' as they resolve, 삽화's image model and, in 공용, each
  // prompt's own (a conversation prompt's 대화 and 보조 모델, an agent's) and each module's. Nothing here picks a model
  // outside it.
  used: ModelRef[];
};

// chat: null for 공용.
export function overviewOf(store: ObjectStore, chat: Chat | null): Overview {
  const place = chat ?? SHARED_CHAT;
  const on = featuresOf(store, place);
  const translate = chatTranslate(store, place);
  const translator = translatorOf(store, place);
  const illustrate = chatIllustrate(store, place);
  const memory = memoryOwner(store, place);
  const speech = chatSpeech(store, place);
  const agents = agentsOf(store, place);
  const card = place.character ? store.get('character', place.character)?.value.card : null;
  const out = chat !== null && keepsPromptOut(card ?? null, place);
  const prompt = chatPrompt(store, place);
  const block = hasMemoryBlock({ promptOut: out, prompt: prompt.kind === 'prompt' ? prompt.prompt.value : null });
  const mine = prompt.kind === 'prompt' ? prompt.prompt.id : null;
  const prompts = chat ? [] : store.list('prompt').filter(live);
  const pins = prompts.flatMap((each) => (each.id !== mine && ofSort(each, 'conversation') && pinsModels(each.value) && each.value.models.main ? [{ prompt: each, ref: each.value.models.main }] : []));
  const roles = { main: chatRole(store, place, 'main'), aux: chatRole(store, place, 'aux'), embed: accountRole(store, 'embed'), decide: accountRole(store, 'decide') };
  const tasks: TaskRun[] = [
    { feature: 'translate', on: on.translate, switches: translate, own: translate.model, apart: translate.own && 'character', runs: translator.ok ? { route: translator.route } : translator.failure },
    { feature: 'illustrate', on: on.illustrate, auto: illustrate.auto, own: illustrate.sceneModel, apart: illustrate.own && 'character', runs: sceneWriterOf(store, place), draws: imageRoute(store, illustrate.model) },
    { feature: 'memory', block, on: memory !== null, own: accountTaskModel(store, 'memory'), apart: place.memory !== undefined && 'chat', runs: memory?.kind === 'tool' ? { held: memory.unit } : memoryWriter(store, place) },
    { feature: 'mascot', on: on.mascot, own: accountTaskModel(store, 'mascot'), apart: false, runs: mascotWriterOf(store, place) },
    { feature: 'preread', on: on.preread, own: accountTaskModel(store, 'preread'), apart: false, runs: briefWriterOf(store, place) },
    { feature: 'status', on: on.status, writers: on.status ? statusOf(store, place, prompt).map(({ writer }) => writer) : [], own: accountTaskModel(store, 'status'), apart: false, runs: statusWriterOf(store, place) },
  ];
  const reached = [
    ...Object.values(roles).map(({ runs }) => runs),
    ...tasks.flatMap((task) => ['route' in task.runs ? task.runs.route : task.runs, ...(task.feature === 'illustrate' && !('held' in task.runs) ? [task.draws] : [])]),
  ].flatMap((runs) => ('connection' in runs ? [refOf(runs.connection.id, runs.model)] : []));
  const picked = prompts.flatMap((each) => (ofSort(each, 'conversation') ? Object.values(each.value.models) : ofSort(each, 'agent') && each.value.model ? [each.value.model] : []));
  const modules = chat ? [] : store.list('module').filter(live).flatMap(({ value }) => [...(value.model ? [value.model] : []), ...Object.values(value.models ?? {})]);
  const used = [...reached, ...picked, ...modules].filter((ref, at, all) => all.findIndex((each) => sameModelRef(each, ref)) === at);
  return {
    roles, talk: { prompt, pins, out }, tasks, used,
    allowed: on, sources: featureSources(store, place),
    speech: { auto: speech.auto, apart: speech.own, runs: speechWith(store, speech) },
    agents: agents.pre.length + agents.post.length,
  };
}
