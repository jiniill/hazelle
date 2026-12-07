import type { Cost, PictureRequest, Usage, WebSearched } from '../../../connectors/types';
import type { Card } from '../../../engine/import/types';
import type { MemorySent } from '../../../engine/memory';
import type { Assembled } from '../../../engine/pipeline';
import type { ChatScope } from '../../../engine/render';
import { toolShown } from '../../../engine/script-api';
import { calls, handEdited, replyWebSearch, standing, translationOutdated, type AgentRun, type Bookmark, type Message, type Receipt, type ReceiptError, type Translation, type Version } from '../../../model/chat';
import type { Stored } from '../../../model/kinds';
import { live } from '../../../model/library';
import { byParagraph, placeOf, type Drawn, type Figure, type Illustration, type Scene } from '../../../model/illustration';
import { MASCOTS, type Remark } from '../../../model/mascot';
import type { Speech } from '../../../model/speech';
import { greetingNow, greetingOf } from '../../chat/greetings';
import type { ChatLog, LogEntry } from '../../models/request-log';
import { argsOf } from '../../models/tool-loop';
import type { ObjectStore } from '../../store/store';
import type { Ledger } from '../ledger';
import { toolBadges } from '../store';
import { loreFiredOf } from './card';

export const receiptLedger = {
  model: true, modelName: true, source: true, usage: true, cost: true, totalMs: true, firstTextMs: true, tries: true, discount: true, pdf: true, state: true, cut: true, error: true,
  finishReason: true, toolsRefused: true, continues: true, preread: true, agents: true, webSearch: true,
  id: 'a stored key', connection: 'a connection id', account: 'the serving account', entry: 'a routing key of the catalog', replyId: 'the provider\'s key its cost is booked by',
  calibration: 'the app\'s token fitting, a derived view', cache: 'what the cache forecast reads, a derived view', forecast: 'the cache forecast, a derived view',
  tools: true,
} satisfies Ledger<Receipt>;
export const toolCallLedger = { name: true, arguments: true, result: true, module: true, id: 'the provider\'s key pairing a call with its answer' } satisfies Ledger<NonNullable<Receipt['tools']>[number]>;
export const usageLedger = { inputTokens: true, cachedInputTokens: true, cacheWriteInputTokens: true, outputTokens: true, reasoningTokens: true } satisfies Ledger<Usage>;
export const costLedger = { unit: true, amount: true, source: true } satisfies Ledger<Cost>;
export const errorLedger = { kind: true, code: true, status: true, detail: 'the provider\'s or the browser\'s own words', group: 'the name of a connection\'s account group' } satisfies Ledger<ReceiptError>;

const CUT = { length: 'length', 'no-terminal': 'broken', stopped: 'stopped', refused: 'refused', repeated: 'repeated' } as const satisfies Record<NonNullable<Receipt['cut']>, Hazelle.Cut>;
// Why a call stopped short, null for one that ended whole.
export const cutOf = (cut: Receipt['cut']) => (cut === null ? null : CUT[cut]);

const costOf = (cost: Cost | 'pending' | null) => (cost === null || cost === 'pending' ? null : { unit: cost.unit, amount: cost.amount, estimated: cost.source === 'price-list' });

// A call's facts as a message's calls, 응답 정보 and the request log tell them; a cost still awaited is not known yet.
export const callOf = ({ model, modelName, source, usage, cost, totalMs, firstTextMs, tries, discount, pdf, state, cut, finishReason, error, toolsRefused }: Receipt): Hazelle.MessageCall => ({
  model, name: modelName, input: usage?.inputTokens ?? null, cached: usage?.cachedInputTokens ?? null, output: usage?.outputTokens ?? null, cost: costOf(cost), ms: totalMs,
  connection: source, firstMs: firstTextMs, cacheWrite: usage?.cacheWriteInputTokens ?? null, reasoning: usage?.reasoningTokens ?? null, tries: tries ?? null, discount: discount ?? null, pdf: pdf === true,
  state, cut: cutOf(cut), finish: finishReason, error: error && { kind: error.kind, code: 'code' in error ? error.code : null, status: 'status' in error ? error.status : null }, toolsRefused: toolsRefused === true,
});

export const translationLedger = { text: true, receipt: true, sentIn: true, of: true, at: 'a stamp, which outdated reads' } satisfies Ledger<Translation>;
export const versionLedger = {
  id: true, text: true, receipt: true, edited: true, at: true, translation: true, reasoning: true, greeting: true, raw: true, memories: true,
  seed: 'a stored stamp', staged: 'a stored stamp', before: 'a stored stamp', after: 'a stored stamp', byHand: 'a stored stamp', earlier: 'the ids it had before an edit',
  retouched: 'a stored stamp', calls: 'the bot\'s script calls, which the message does not show', status: '상태창 (실험실)', statusByHand: '상태창 (실험실)', direction: true,
} satisfies Ledger<Version>;
export const messageLedger = { id: true, role: true, at: true, versions: true, selected: true, after: 'a stored stamp' } satisfies Ledger<Message>;
export const bookmarkLedger = { message: true, name: true } satisfies Ledger<Bookmark>;

// What a version tells as a message's own: Message's and MessageVersion's. undefined: a version the chat no longer holds.
function versionFacts(version: Version | undefined): Pick<Hazelle.Message, 'edited' | 'translation' | 'calls'> {
  const translation = version?.translation;
  return {
    edited: version !== undefined && handEdited(version),
    translation: translation ? { text: translation.text, sent: translation.sentIn !== undefined, language: translation.sentIn ?? null, cut: translation.receipt?.state === 'cut', outdated: translationOutdated(version), of: translation.of ?? 'shown' } : null,
    calls: version?.receipt ? calls(version.receipt).map(callOf) : [],
  };
}

// The chat's messages as scope reads them, texts their prompt-rendered texts in its order; module: whose badges.
export function messagesOf(store: ObjectStore, chat: string, scope: ChatScope, texts: string[], module: string): Hazelle.Message[] {
  const greeting = scope.greeting === null ? 0 : 1;
  const folded = new Map(store.foldedChat(chat).messages.map((message) => [message.id, message]));
  const marks = new Map((live(store.get('chat', chat))?.value.bookmarks ?? []).map(({ message, name }) => [message, { name: name ?? null }]));
  const badges = toolBadges(store, module, chat);
  return scope.messages.slice(greeting).map((message, index) => {
    const held = folded.get(message.message);
    const badge = badges[message.message];
    return {
      index, id: message.message, version: message.id, role: message.role === 'user' ? 'user' : 'char', text: texts[index + greeting]!, raw: message.text, time: message.time ?? 0,
      ...versionFacts(held?.versions.find(({ id }) => id === message.id)), versions: held?.versions.length ?? 0, shown: held?.selected ?? -1,
      bookmark: marks.get(message.message) ?? null, badge: badge?.version === message.id ? badge.text : null,
    };
  });
}

// Whether a message read again holds what the one read before did, for the changed tail a frame is sent.
export const sameMessage = (a: Hazelle.Message, b: Hazelle.Message) => a.text === b.text && a.raw === b.raw && JSON.stringify({ ...a, text: '', raw: '' }) === JSON.stringify({ ...b, text: '', raw: '' });

// A message's versions, the greeting's for null; card: the chat's, which a greeting's place is read against.
export function versionsOf(store: ObjectStore, chat: string, card: Card | null, message: string | null): Hazelle.Versions | null {
  const messages = store.foldedChat(chat).messages;
  const held = message === null ? (greetingOf(messages) ? messages[0] : undefined) : messages.find(({ id }) => id === message);
  if (!held) return null;
  return {
    id: held.id, shown: held.selected,
    versions: held.versions.map((version) => ({
      version: version.id, raw: version.text, time: version.at, ...versionFacts(version),
      greeting: card && version.greeting !== undefined ? greetingNow(card.greetings, version.greeting, version.text) : null,
    })),
  };
}

export const agentLedger = { name: true, stage: true, receipt: true, note: true, memory: true, reused: true, agent: 'the agent\'s id' } satisfies Ledger<AgentRun>;
export const prereadLedger = { material: true, brief: true, receipt: true, reused: true, saved: true } satisfies Ledger<NonNullable<Receipt['preread']>>;
export const searchLedger = { queries: true, sources: true, billed: true } satisfies Ledger<WebSearched>;
export const pictureLedger = {
  type: true, scene: true, receipt: true, sent: true, paragraph: true, width: true, height: true, caption: true, slot: true, tool: true, message: true, version: true,
  file: 'Chat.file reads it', size: 'its byte count', at: 'a stamp', line: 'the text kept to place it, which paragraph tells',
  model: 'a connection and model ref; Setup illustrate.model tells the image model',
} satisfies Ledger<Illustration>;
export const sceneLedger = { shape: true, setting: true, framing: true, characters: true, paragraph: 'told where it stands now, as the picture\'s' } satisfies Ledger<Scene>;
export const figureLedger = { name: true, look: true, outfit: true, action: true, x: true, y: true } satisfies Ledger<Figure>;
export const sentLedger = {
  prompt: true, negative: true, characters: true, width: true, height: true, steps: true, scale: true, rescale: true, sampler: true, seed: true,
  model: 'Setup illustrate model', unplaced: 'a chat.draw request\'s own', options: 'a chat.draw request\'s own',
} satisfies Ledger<PictureRequest>;
// A picture as it was drawn (Hazelle.DrawnPicture): a setting it kept none of was the model's own.
export const drawnPictureOf = ({ width, height, steps, scale, rescale, sampler, seed }: Drawn['sent']): Hazelle.DrawnPicture =>
  ({ width, height, steps: steps ?? null, scale: scale ?? null, rescale: rescale ?? null, sampler: sampler ?? null, seed });
export const speechLedger = { of: true, into: true, type: true, message: 'where it stands', version: 'where it stands', file: 'Chat.file reads it', size: 'its byte count', at: 'a stamp' } satisfies Ledger<Speech>;
export const remarkLedger = {
  mascot: true, expression: true, line: true, message: 'where it stands', version: 'where it stands', at: 'a stamp',
  receipt: 'the mascot\'s own call, which the message does not show', model: 'a connection and model ref',
} satisfies Ledger<Remark>;

// Another plugin's picture is told only as there, at its place: its slot, caption and bytes are its own.
function pictureOf(module: string, text: string) {
  return ({ id, value }: Stored<'illustration'>): Hazelle.MessagePicture => {
    const paragraph = placeOf(value, text);
    if ('tool' in value) {
      return value.tool.module === module ? { by: 'self', id, paragraph, type: value.type, width: value.width, height: value.height, slot: value.slot ?? null, caption: value.caption ?? null } : { by: 'other', paragraph };
    }
    const { scene: { shape, setting, framing, characters }, sent } = value;
    return {
      by: 'app', id, paragraph, type: value.type, call: value.receipt && callOf(value.receipt),
      scene: { shape, setting, framing, characters: characters.map(({ name, look, outfit, action, x, y }) => ({ name, look, outfit, action, x, y })) },
      sent: { prompt: sent.prompt, negative: sent.negative, characters: sent.characters.map(({ prompt, negative, center }) => ({ prompt, negative, center: { x: center.x, y: center.y } })), ...drawnPictureOf(sent) },
    };
  };
}

// A //@tool call of the call-th of a reply's calls, told to module: its own whole, another plugin's only as there.
const toolCallOf = (module: string, call: number) => ({ name, arguments: args, result, module: owner }: NonNullable<Receipt['tools']>[number]): Hazelle.ToolCall =>
  owner === undefined ? { by: 'unknown', call } : owner === module ? { by: 'self', call, name: toolShown(name), args: argsOf(args), result } : { by: 'other', call };

// What a version holds beyond Message, as its screen and 응답 정보 show it; null where the chat holds no such version.
export function detailsOf(store: ObjectStore, chat: string, module: string, at: { id: string; version: string }): Hazelle.MessageDetails | null {
  const messages = store.foldedChat(chat).messages;
  const version = messages.find(({ id }) => id === at.id)?.versions.find(({ id }) => id === at.version);
  if (!version) return null;
  const { receipt, translation } = version;
  const search = receipt && replyWebSearch(receipt);
  const versions = standing(messages);
  const remark = store.children('remark', chat).filter(({ value }) => value.version === version.id).toSorted((a, b) => b.value.at - a.value.at)[0]?.value;
  const { agents = [], preread } = receipt ?? {};
  return {
    reasoning: version.reasoning ?? null,
    unpolished: version.raw !== undefined && version.raw !== version.text ? version.raw : null,
    direction: version.direction ?? null,
    search: search && { queries: search.queries, sources: search.sources.map(({ url, title }) => ({ url, title })), billed: search.billed ?? null },
    beside: [
      ...agents.map(({ agent, name, stage, receipt, note, memory, reused }): Hazelle.BesideCall => ({ kind: 'agent', name, stage, call: callOf(receipt), reused: reused === true, note: note ?? null, memory: version.memories?.[agent] ?? memory ?? null })),
      ...(preread ? [{ kind: 'preread', call: callOf(preread.receipt), reused: preread.reused === true, material: preread.material, brief: preread.brief, saved: costOf(preread.saved) } satisfies Hazelle.BesideCall] : []),
      ...(translation?.receipt ? [{ kind: 'translation', call: callOf(translation.receipt) } satisfies Hazelle.BesideCall] : []),
    ],
    tools: (receipt ? calls(receipt) : []).flatMap(({ tools = [] }, call) => tools.map(toolCallOf(module, call))),
    pictures: [...byParagraph(store.children('illustration', chat).filter(({ value }) => versions.get(value.version) === version.id), version.text).values()].flat().map(pictureOf(module, version.text)),
    readings: store.children('speech', chat).flatMap(({ id, value }) => (value.version === version.id ? [{ id, of: value.of, language: value.into ?? null, type: value.type }] : [])),
    mascot: remark ? { name: MASCOTS[remark.mascot].name, face: remark.expression, line: remark.line } : null,
  };
}

// The file of a picture or a reading of the chat that details names to this tool; null for none, another plugin's
// picture among them.
export function fileOf(store: ObjectStore, chat: string, module: string, id: string): Pick<Speech, 'file' | 'type'> | null {
  const picture = store.children('illustration', chat).find((each) => each.id === id)?.value;
  if (picture) return 'tool' in picture && picture.tool.module !== module ? null : picture;
  return store.children('speech', chat).find((each) => each.id === id)?.value ?? null;
}

export const logLedger = {
  at: true, purpose: true, receipt: true, request: true, response: true, prompt: true,
  chat: 'the chat read', picked: 'a call picked up after a reload, which kept no request', rewritten: 'what other plugins did to it',
  agent: 'an agent\'s parts, which its request body holds', wire: 'the cache view, a derived view', diagnosis: 'the cache diagnosis, a derived view',
} satisfies Ledger<LogEntry>;
export const assembledLedger = {
  lore: true, loreBudget: true, memory: true, dropped: true,
  messages: 'the request body holds them', parts: 'the request body holds them', blank: 'what the cache diagnosis reads', silent: 'entries that did not fire, which 응답 정보 does not show',
  invalidKeys: 'what the lorebook editor warns of', memoryShape: 'how the memory was laid out, which the body holds', problems: 'what the request view warns of', unseen: 'what the request view warns of',
} satisfies Ledger<Assembled>;
export const memorySentLedger = {
  by: true, sent: true, found: true, text: true, covered: true, missing: true, slot: true, records: 'counts the 장기 기억 panel tells', unrecorded: 'counts the 장기 기억 panel tells',
} satisfies Ledger<MemorySent>;

// The lore and memory a chat reply's prompt held, as 응답 정보's 로어북 and 기억 tabs show them.
function sentOf({ lore, loreBudget, memory, dropped }: Assembled): Hazelle.SentPrompt {
  const names = new Map(lore?.map(({ id, name }) => [id, name]));
  return {
    lore: lore && loreFiredOf(lore, (id) => ({ name: names.get(id)!, owner: null })), budget: loreBudget,
    memory: memory && { ...(memory.by === null ? { by: null, sent: memory.sent, found: memory.found } : { by: memory.by, text: memory.text }), covered: memory.covered, missing: memory.missing, slot: memory.slot },
    dropped,
  };
}

// The version each call of the chat went with, by its receipt's id: what wrote it, its agents, 미리 읽기 and
// translation, its bot's script calls and 상태창 writes, its pictures' scenes and the mascot's line on it.
function callOwners(store: ObjectStore, chat: string): Map<string, { id: string; version: string }> {
  const messages = store.foldedChat(chat).messages;
  const owners = new Map<string, { id: string; version: string }>();
  const own = (at: { id: string; version: string }, receipt: Receipt | null | undefined) => { if (receipt) owners.set(receipt.id, at); };
  const message = new Map<string, string>();
  for (const { id, versions } of messages) {
    for (const version of versions) {
      const at = { id, version: version.id };
      message.set(version.id, id);
      for (const call of version.receipt ? calls(version.receipt) : []) for (const receipt of [call, call.preread?.receipt, ...(call.agents ?? []).map((run) => run.receipt)]) own(at, receipt);
      for (const { receipt } of [...(version.translation ? [version.translation] : []), ...(version.calls ?? []), ...(version.status ?? [])]) own(at, receipt);
    }
  }
  const standingIds = standing(messages);
  for (const { value } of [...store.children('illustration', chat), ...store.children('remark', chat)]) {
    const version = standingIds.get(value.version);
    if (version && 'receipt' in value) own({ id: message.get(version)!, version }, value.receipt);
  }
  return owners;
}

// The chat's model calls as 응답 정보 shows them, oldest first; one with no request (refused before it was built, picked up
// after a reload) is left out. A receipt keeps a status only for a provider's refusal.
export function requestsOf(store: ObjectStore, chat: string, { entries }: ChatLog): Hazelle.Requested[] {
  const owners = callOwners(store, chat);
  return entries.flatMap(({ at, purpose, request, response, receipt, prompt }) => request ? [{
    at, purpose, url: request.url, body: request.body, response, status: receipt.error?.kind === 'provider' && 'status' in receipt.error ? receipt.error.status : null,
    message: owners.get(receipt.id) ?? null, call: callOf(receipt), sent: prompt ? sentOf(prompt) : null,
  }] : []).sort((a, b) => a.at - b.at);
}
