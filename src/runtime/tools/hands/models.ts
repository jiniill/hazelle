import type { PriceTier, Rates } from '../../../connectors/models-dev';
import { modelSettings } from '../../../connectors/registry';
import { fit, VERBOSITY, WHOLE, type ModelSettings, type Reasoning } from '../../../connectors/settings';
import { replyLimit, type Connection, type Starred, type Voice } from '../../../connectors/types';
import type { CalledResult } from '../../../engine/script-api';
import { calls, type Chat, type Receipt } from '../../../model/chat';
import { without } from '../../../model/fields';
import type { PackOwner } from '../../../model/library';
import { isRecord } from '../../../record';
import type { ToolManifest, ToolModel } from '../../../tool-api/manifest';
import { routeLimits } from '../../chat/chat-context';
import { decideModel, embedModel, ownPick, scriptModel, type Route, type RouteFailure } from '../../models/assignment';
import { routeSearchesWeb } from '../../models/connections';
import { withSettings, type Writer } from '../../models/profiles';
import type { ObjectStore } from '../../store/store';
import { chatSpeech } from '../../tasks/features';
import { scriptImage, type ImageRoute } from '../../tasks/illustrate';
import { speechRoute, type SpeechRoute } from '../../tasks/speech';
import { translateModel } from '../../tasks/translate';
import type { Ledger } from '../ledger';

type Reader = Pick<ObjectStore, 'get' | 'list' | 'children' | 'scopeState'>;

export const ownModel = ({ models = [] }: ToolManifest, id: string, kind: ToolModel['kind']) => models.some((each) => each.id === id && each.kind === kind);
// Throws on a role chat.model calls no model under.
export function textRole(manifest: ToolManifest, role: string) {
  if (role !== 'main' && role !== 'aux' && !ownModel(manifest, role, undefined)) throw new Error(`No model named ${role}: declare it with //@model`);
}

export const modelLedger = {
  id: true, name: true, input: true, contextLength: true, maxOutput: true, reasoning: true, price: true, webSearch: true,
  output: 'which roles it may hold, which the role it holds tells',
  tools: 'no call of a plugin offers it tools',
  protocol: 'the wire its connection speaks',
  takes: 'the settings it takes, told by refusing one (unsupported)',
  vendor: 'its maker as a gateway lists it, no capability',
  profile: 'the 설정 묶음 it uses, by a stored id',
  entry: 'the key of the user\'s added copy',
  label: 'the user\'s own name for an added copy',
  pictures: true,
  host: 'the provider a gateway sends it to, the user\'s routing',
} satisfies Ledger<Starred>;
export const connectionLedger = {
  type: true,
  label: 'the user\'s own name for it',
  baseUrl: 'where the user\'s own endpoint is',
  protocol: 'the wire it speaks',
  accounts: 'its keys and who signed in',
  turns: 'how its keys take turns',
  starred: 'the user\'s added models, past the one a role runs on',
  retries: 'the app\'s own retrying',
  location: 'where the user has its provider serve',
} satisfies Ledger<Connection>;
export const ratesLedger = { input: true, output: true, cacheRead: true, cacheWrite: true, tiers: true } satisfies Ledger<Rates>;
export const tierLedger = { above: true, input: true, output: true, cacheRead: true, cacheWrite: true } satisfies Ledger<PriceTier>;

const rates = ({ input, output, cacheRead, cacheWrite }: Omit<Rates, 'tiers'>): Hazelle.Rates => ({ input, output, cacheRead, cacheWrite });

// Vision as a call checks it (seesPictures): the catalog's input, else the user's own word, else unknown.
function modelFacts(route: Route | RouteFailure): Hazelle.ModelFacts | null {
  if ('kind' in route) return null;
  const { connection, model } = route;
  return {
    type: connection.value.type, id: model.id, name: model.name,
    vision: model.input === null ? (model.pictures ?? null) : model.input.includes('image'),
    search: routeSearchesWeb(route), reasoning: model.reasoning, context: model.contextLength, reply: replyLimit(model),
    price: model.price ? { ...rates(model.price), tiers: model.price.tiers.map((tier) => ({ above: tier.above, ...rates(tier) })) } : null,
  };
}

export const imageModelOf = ({ connection, model, draws }: ImageRoute): Hazelle.ImageModel => ({ type: connection.value.type, id: model.id, name: model.name, samplers: draws.samplers.map(({ id, label }) => ({ id, label })) });
const drawModel = (route: ImageRoute | { kind: string }): Hazelle.DrawModel | null => ('kind' in route ? null : { ...imageModelOf(route), characters: route.draws.mostCharacters(route.model) });
const speechModel = (route: SpeechRoute | { kind: string }): Hazelle.SpeechModel | null => ('kind' in route ? null : { type: route.connection.value.type, id: route.model.id, name: route.model.name });

// Which model each role a plugin's calls name runs on in the chat, as a call would find it.
export function rolesOf(store: Reader, chat: Chat, manifest: ToolManifest, from: PackOwner): Hazelle.Roles {
  const text = (role: string) => modelFacts(scriptModel(store, chat, role, from).runs);
  return {
    main: text('main'), aux: text('aux'), translate: modelFacts(translateModel(store, chat)), embed: modelFacts(embedModel(store)), decide: modelFacts(decideModel(store)),
    image: drawModel(scriptImage(store, chat, null, from)), speech: speechModel(speechRoute(store, chatSpeech(store, chat).model)),
    own: Object.fromEntries((manifest.models ?? []).map(({ id, kind }) => [id, kind === 'image' ? drawModel(scriptImage(store, chat, id, from)) : kind === 'decide' ? modelFacts(decideModel(store, ownPick(store, from, id))) : text(id)])),
  };
}

// The context and reply lengths of each role chat.model calls under but the chat's own.
export const modelLimits = (store: Reader, chat: Chat, manifest: ToolManifest, from: PackOwner): Hazelle.Setup['models'] =>
  Object.fromEntries(['aux', ...(manifest.models ?? []).filter(({ kind }) => kind === undefined).map(({ id }) => id)].map((role) => [role, routeLimits(store, scriptModel(store, chat, role, from).runs)]));

// One call that wrote a reply or answered a plugin, as a message's calls tell it; a cost still awaited is not known yet.
export const handedCall = ({ model, modelName, usage, cost, totalMs }: Receipt): Hazelle.MessageCall => ({
  model, name: modelName, input: usage?.inputTokens ?? null, cached: usage?.cachedInputTokens ?? null, output: usage?.outputTokens ?? null,
  cost: cost === null || cost === 'pending' ? null : { unit: cost.unit, amount: cost.amount, estimated: cost.source === 'price-list' }, ms: totalMs,
});
export const handedCalls = (receipt: Receipt | null | undefined) => (receipt ? calls(receipt).map(handedCall) : []);

export const modelAnswer = (result: CalledResult): Hazelle.ModelAnswer =>
  result.success ? { ok: true, text: result.result, ...(result.sources && { sources: result.sources }), calls: handedCalls(result.receipt) } : { ok: false, reason: result.reason, ...(result.code && { code: result.code }) };

export const voiceLedger = { id: true, name: true, labels: true, preview: 'a sample\'s address, which 미리 듣기 plays through the app\'s relay' } satisfies Ledger<Voice>;
export const handedVoice = ({ id, name, labels }: Voice): Hazelle.Voice => ({ id, name, labels: { ...labels } });

// The 설정 묶음's settings a plugin's call may set, under the names it gives them.
const SETTINGS = {
  temperature: 'temperature', topP: 'topP', topK: 'topK', minP: 'minP', frequencyPenalty: 'frequencyPenalty', presencePenalty: 'presencePenalty', repetitionPenalty: 'repetitionPenalty',
  seed: 'seed', maxTokens: 'maxOutput', stop: 'stop', reasoning: 'reasoning', verbosity: 'verbosity',
} as const satisfies Record<keyof Hazelle.ModelSettings, keyof ModelSettings>;
export const settingsLedger = {
  temperature: true, topP: true, topK: true, minP: true, frequencyPenalty: true, presencePenalty: true, repetitionPenalty: true, seed: true, maxOutput: true, stop: true, reasoning: true, verbosity: true,
  context: 'the prompt\'s own cap, never sent',
  reasoningSummary: 'a summary of the reasoning, which no answer of a plugin\'s carries',
  systemAsUser: 'how the app sends the 묶음\'s system messages',
  streaming: 'how the app reads a reply',
  cache: 'a message\'s own (ModelMessage cache)',
  serviceTier: 'a lane the user pays for, the 묶음\'s to choose',
  discount: 'a lane the user pays for, the 묶음\'s to choose',
  pdf: 'how the app packs a long conversation',
  retries: 'the app\'s own retrying',
  extra: 'the provider\'s own fields, as the user typed them',
} satisfies Ledger<ModelSettings>;
const NAMES = Object.fromEntries(Object.entries(SETTINGS).map(([name, setting]) => [setting, name]));

// null: no reasoning ModelSettings names.
function reasoningOf(value: unknown): Reasoning | null {
  if (value === 'off') return { kind: 'off' };
  if (!isRecord(value)) return null;
  const { effort, budget, adaptive, ...rest } = value;
  if (Object.keys(rest).length || (effort !== undefined && typeof effort !== 'string')) return null;
  if (adaptive === true && budget === undefined) return { kind: 'adaptive', level: effort ?? null };
  if (adaptive !== undefined) return null;
  if (budget === undefined) return effort === undefined ? null : { kind: 'level', level: effort };
  return effort === undefined && Number.isInteger(budget) ? { kind: 'budget', tokens: budget as number } : null;
}

export const isModelSettings = (value: unknown): value is Hazelle.ModelSettings => isRecord(value) && Object.entries(value).every(([name, each]) => {
  const setting = Object.hasOwn(SETTINGS, name) ? SETTINGS[name as keyof typeof SETTINGS] : null;
  switch (setting) {
    case null: return false;
    case 'stop': return Array.isArray(each) && each.every((stop) => typeof stop === 'string');
    case 'reasoning': return reasoningOf(each) !== null;
    case 'verbosity': return VERBOSITY.some((level) => level === each);
    default: return typeof each === 'number' && (WHOLE.has(setting) ? Number.isInteger(each) : Number.isFinite(each));
  }
});

// A plugin's call's writer: its settings over the 설정 묶음's, which goes without its seed as a task's does (taskWriter).
// refused: the first one the model is known not to take, or not as given, under the plugin's name for it; a model whose
// settings are unknown is sent them as given, as it is the 묶음's own.
export function tunedWriter(writer: Writer, asked: Hazelle.ModelSettings): Writer | { refused: string } {
  const settings = Object.fromEntries(Object.entries(asked).map(([name, value]) => [SETTINGS[name as keyof typeof SETTINGS], name === 'reasoning' ? reasoningOf(value) : value])) as ModelSettings;
  const schema = modelSettings(writer.route.connection.value, writer.route.model);
  const changed = schema && fit(schema, settings).changes[0];
  return changed ? { refused: NAMES[changed.setting]! } : { ...writer, settings: withSettings(without(writer.settings, 'seed'), settings) };
}
