import { closedWord, type AutoCache, type AutoCall, type AutoChat, type AutoFailure, type CacheCauseWord } from '../../contracts/auto-diagnosis';
import { memoryBudget } from '../../engine/memory';
import type { CacheDiagnosis, Forecast } from '../../model/cache';
import { shown, type Chat, type Receipt } from '../../model/chat';
import { live } from '../../model/library';
import { toolId } from '../../model/tool';
import { accountSettings } from '../account-settings';
import { chatModel, embedModel, type Route } from '../models/assignment';
import { callRoute } from '../models/relay';
import { forecast, prior } from './cache';
import { diagnoseCache } from './cache-diagnosis';
import { limitsOf, packsOf, promptBudget } from '../chat/chat-context';
import type { MemoryFailure, Remembering } from '../tasks/memory';
import { chatMemory, memorySetup, memoryWriter } from '../tasks/memory-read';
import { memoryView } from '../tasks/memory-view';
import { chatPrompt } from '../library/prompts';
import { labelledType } from '../service/pulse';
import type { Session } from '../session';
import type { TurnFailure } from '../chat/turn';
import { cacheSend, forecastSend, type Sending } from '../chat/turn-context';

// The operator reads this unencrypted, and the privacy policy (app/common/legal) promises what it holds: numbers,
// switches and the words known() is given. Known is branded so a text cannot reach a report by accident: known() takes
// only a closed list's word, a model's id, or a plugin's or module's name (ruled, design §6.13). Never the name or the
// text of a character, chat, persona, prompt, block or lore entry.
type Known = string & { readonly closed: unique symbol };
const known = (word: string) => word as Known;
export type Facts = { [key: string]: number | number[] | boolean | null | Known | Facts | Facts[] };

// Where the user was before opening the report; its id only picks what to read and is never reported.
export type Place = { kind: string; id: string | null };

type Reader = Pick<Session, 'store' | 'read' | 'scriptTurns' | 'tokens' | 'memory' | 'credentials' | 'log' | 'additions'>;

const STATE_MS = 10_000;
const LISTED = 40;

const counted = (words: string[]): Facts => {
  const counts: Facts = {};
  for (const word of words) counts[word] = ((counts[word] as number | undefined) ?? 0) + 1;
  return counts;
};

const listed = (items: Facts[]): Facts => ({ items: items.slice(0, LISTED), more: Math.max(items.length - LISTED, 0) });

function moduleFacts(store: Reader['store'], id: string): Facts {
  const module = live(store.get('module', id))?.value;
  if (!module) return { found: false };
  const tool = store.get('tool', toolId(id))?.value;
  return {
    name: known(module.name),
    regex: module.regex.length,
    triggers: module.triggers.length,
    toggles: module.toggles.length,
    takesMemory: module.takesMemory === true,
    takesIllustrate: module.takesIllustrate === true,
    network: module.network === true,
    readsChats: module.readsChats === true,
    readsRequests: module.readsRequests === true,
    rewritesBodies: module.rewritesBodies === true,
    makesModules: module.makesModules === true,
    talksPlugins: module.talksPlugins === true,
    savesInlays: module.savesInlays === true,
    editsTranslations: module.editsTranslations === true,
    made: module.madeBy !== undefined,
    ownModel: module.model !== undefined,
    tool: tool ? { name: known(tool.manifest.name), version: known(tool.manifest.version), uses: counted(tool.manifest.uses), size: tool.size } : null,
  };
}

function promptFacts(store: Reader['store'], id: string): Facts {
  const prompt = live(store.get('prompt', id))?.value;
  return prompt ? { task: known(prompt.task ?? 'conversation'), blocks: known(prompt.blocks.map((block) => ('slot' in block ? block.slot : block.kind)).join(' ')), toggles: prompt.toggles.length } : { found: false };
}

// A call's numbers and closed words. A provider's own sentence (ReceiptError detail) stays out.
function callFacts({ state, cut, finishReason, error, tries, usage, firstTextMs, totalMs }: Receipt): AutoCall {
  return {
    state,
    cut,
    finish: finishReason && closedWord(finishReason),
    error: error?.kind ?? null,
    status: error && 'status' in error ? error.status : null,
    code: error && 'code' in error ? closedWord(error.code) : null,
    tries: tries ?? null,
    input: usage?.inputTokens ?? null,
    cached: usage?.cachedInputTokens ?? null,
    written: usage?.cacheWriteInputTokens ?? null,
    output: usage?.outputTokens ?? null,
    reasoning: usage?.reasoningTokens ?? null,
    first: firstTextMs,
    total: totalMs,
  };
}

function failureFacts(failure: MemoryFailure | undefined): AutoFailure | null {
  if (!failure) return null;
  const reason = failure.kind === 'unsaved' ? failure.failure.error : 'reason' in failure ? failure.reason : null;
  const receipt = 'receipt' in failure ? failure.receipt : null;
  return { kind: failure.kind, reason: reason && closedWord(reason), wrong: 'wrong' in failure ? failure.wrong : null, refused: failure.kind === 'unsaved' && failure.refused === true, call: receipt && callFacts(receipt) };
}

export function turnFacts(failure: TurnFailure): AutoChat['turn'] {
  const inner = 'failure' in failure ? failure.failure : null;
  // An api failure's code, or the kind of a step's own failure (a translation's, a pre agent's).
  return { reason: inner === null ? null : 'error' in inner ? closedWord(inner.error) : 'kind' in inner ? inner.kind : null, tokens: 'tokens' in failure ? failure.tokens : null, budget: 'budget' in failure ? failure.budget : null };
}

// A role's connection type and model id, read with the same word for every report.
const pickFacts = (route: Route | { kind: string }): AutoChat['aux'] => ('kind' in route ? { type: null, model: null } : { type: labelledType(route.connection.value), model: route.model.id });

function auxFacts(store: Reader['store'], chat: Chat): AutoChat['aux'] {
  const writer = memoryWriter(store, chat);
  return pickFacts('kind' in writer ? writer : writer.route);
}

// The contract's closed shape stands for known() here: every word in it passed closedWord or came off a list of its own.
const vouched = (facts: object | null) => facts as Facts | null;

export function cacheFacts(made: Forecast, diagnosis: CacheDiagnosis | null): AutoCache {
  const changes = [...made.parts.flatMap(({ change }) => change ?? []), ...made.removed.map(() => 'removed')];
  const causes = (diagnosis?.parts ?? []).flatMap((part) => part.causes.map(({ kind }) => kind));
  const tally = (words: string[]) => {
    const counts: Record<string, number> = {};
    for (const word of words) counts[word] = (counts[word] ?? 0) + 1;
    return counts;
  };
  return { broken: made.against?.broken?.kind ?? null, read: made.against?.read ?? null, of: made.against?.of ?? null, written: made.written, tail: made.tail, prefix: made.prefix, changes: tally(changes), causes: tally(causes), missing: diagnosis?.missing ?? null };
}

// A send that still reads this share of the last call's cache costs next to nothing more, so it goes unreported.
const CACHE_KEPT = 0.9;

// What names a cache break worth a report. An expired or switched-off cache is the ordinary case and goes unreported.
export function cacheCause(made: Forecast, diagnosis: CacheDiagnosis | null): CacheCauseWord | null {
  const broken = made.against?.broken?.kind;
  if (!broken || broken === 'expired' || broken === 'off' || made.against!.read >= made.against!.of * CACHE_KEPT) return null;
  // A different cache or an unreachable point already explains the loss, even if the draft changed too.
  if (broken === 'model' || broken === 'account' || broken === 'reasoning' || broken === 'far') return broken;
  const cause = diagnosis?.parts.flatMap((part) => part.causes.map(({ kind }) => kind)).find((kind) => kind !== 'unknown');
  return cause ?? broken;
}

async function cacheOf(session: Reader, id: string, sending: Sending): Promise<Facts | null> {
  const send = cacheSend(sending, session.credentials.pool.peek(sending.turn.route.connection.value)?.id ?? null);
  const messages = session.read.chat(id).snapshot()?.messages;
  if (!send || !messages) return null;
  const before = prior(session.store, id, messages, Date.now());
  const made = forecast(before, send);
  if (!made) return null;
  return vouched(cacheFacts(made, await diagnoseCache(session.store.evaluation, id, sending.turn.scope, made, before ? session.log.entry(id, before.print.call) : null, sending.prompt, send.wire)));
}

async function memoryFacts(session: Reader, id: string): Promise<Facts> {
  const view = await memoryView(session, id);
  const { running, failed, chapterFailed, indexing, indexFailed } = session.memory.snapshot();
  const work = { running: running.has(id), left: running.get(id)?.left ?? null, failed: vouched(failureFacts(failed.get(id))), chapterFailed: vouched(failureFacts(chapterFailed.get(id))), indexing: indexing.has(id), indexFailed: vouched(failureFacts(indexFailed.get(id))) };
  if (!view) return { read: false, ...work };
  const { memory, setup, slot, records, stale, tokens, crowded } = view;
  return {
    on: setup.on,
    own: setup.own,
    budget: setup.budget,
    window: setup.window,
    batch: setup.batch,
    slot,
    crowded,
    records: memory.records.length,
    chapters: memory.chapters.length,
    facts: memory.state.length,
    threads: memory.threads.length,
    status: counted([...records.values()]),
    stale: counted([...stale.values()]),
    tokens,
    ...work,
  };
}

// The one read of a built request; 문제 진단 adds to it, and 자동 진단 sends it as it is.
function sentFacts({ prompt, calibration: { fit, estimate } }: Sending) {
  const tokens: Record<string, number> = {};
  for (const { from, tokens: size } of prompt.parts) {
    const part = from.kind === 'block' ? `block:${from.slot ?? 'text'}` : from.kind;
    tokens[part] = (tokens[part] ?? 0) + size;
  }
  return {
    messages: prompt.messages.length,
    dropped: prompt.dropped,
    unseen: prompt.unseen,
    problems: prompt.problems.found.length + prompt.problems.omitted,
    covered: prompt.memory?.covered ?? null,
    missing: prompt.memory?.missing ?? null,
    slot: prompt.memory?.slot ?? null,
    tool: prompt.memory ? prompt.memory.by !== null : null,
    records: prompt.memory?.by === null ? prompt.memory.records : null,
    source: fit.source,
    bound: fit.bound,
    multiplier: fit.multiplier,
    allowance: fit.allowance,
    inputLimit: fit.inputLimit,
    evidence: estimate.evidence,
    cold: estimate.cold,
    tokens: tokens as Record<string, number>,
    lore: { fired: prompt.lore?.length ?? 0, silent: prompt.silent?.length ?? 0, invalidKeys: prompt.invalidKeys.length, budget: prompt.loreBudget },
    shape: prompt.memoryShape,
  };
}

async function requestFacts(session: Reader, id: string): Promise<Facts> {
  const sending = await forecastSend(session, id, { kind: 'answer' }, undefined, 'view');
  if (!sending) return { built: false };
  if ('kind' in sending) return { refused: known(sending.kind), ...(sending.kind === 'too-long' && { tokens: sending.tokens, budget: sending.budget }) };
  const { source, bound, shape, ...facts } = sentFacts(sending);
  return { ...facts, source: known(source), bound: bound && known(bound), shape: vouched(shape), cache: await cacheOf(session, id, sending) };
}

function modelFacts(store: Reader['store'], chat: Chat): Facts {
  const route = chatModel(store, chat, 'main');
  if ('kind' in route) return { missing: known(route.kind) };
  const { context, reply } = limitsOf(store, chat);
  return { id: known(route.model.id), connection: known(route.connection.value.type), hardContext: route.model.contextLength, context, reply };
}

async function chatFacts(session: Reader, id: string): Promise<Facts> {
  const { store } = session;
  const stored = live(store.get('chat', id));
  if (!stored) return { found: false };
  const chat = stored.value;
  const lease = store.retainChat(id);
  try {
    const failure = await lease.ready;
    if (failure) return { opened: known(failure.error) };
    const prompt = chatPrompt(store, chat);
    return {
      messages: session.read.chat(id).snapshot()?.messages.length ?? null,
      character: chat.character !== null,
      model: modelFacts(store, chat),
      aux: vouched(auxFacts(store, chat)),
      prompt: prompt.kind === 'prompt' ? promptFacts(store, prompt.prompt.id) : { missing: known(prompt.kind) },
      modules: listed(packsOf(store, chat).flatMap(({ id: pack, module }) => (module ? [moduleFacts(store, pack)] : []))),
      memory: await memoryFacts(session, id),
      request: await requestFacts(session, id),
    };
  } finally {
    lease.release();
  }
}

function placeFacts(session: Reader, { kind, id }: Place): Facts | Promise<Facts> | null {
  if (id === null) return null;
  if (kind === 'chat') return chatFacts(session, id);
  if (kind === 'prompt') return promptFacts(session.store, id);
  if (kind === 'module' || kind === 'plugin' || kind === 'plugin-page' || kind === 'plugin-test' || kind === 'plugin-publish') return moduleFacts(session.store, id);
  if (kind === 'connection') {
    const connection = session.store.get('connection', id)?.value;
    return connection ? { type: known(connection.type), models: connection.starred.length } : { found: false };
  }
  return null;
}

// 자동 진단's read of a chat: store reads and a request already built, so a report never makes a worker build another.
// Counted over every pack on the chat and the chat's own lorebook; a 등장인물's are not.
function botFacts(store: Reader['store'], id: string, chat: Chat): AutoChat['bot'] {
  const packs = packsOf(store, chat);
  const triggers = packs.flatMap(({ pack }) => pack.triggers);
  const held = (kind: 'lore' | 'asset') => packs.reduce((sum, { id: owner }) => sum + store.children(kind, owner).length, 0);
  return {
    regex: packs.reduce((sum, { pack }) => sum + pack.regex.length, 0),
    triggers: triggers.length,
    lua: triggers.filter(({ kind }) => kind === 'lua').length,
    lore: held('lore') + store.children('lore', id).length,
    assets: held('asset'),
    modules: packs.filter(({ module }) => module).length,
    background: packs.some(({ pack }) => pack.background !== undefined),
  };
}

export function autoChat({ store, read, tools }: Pick<Session, 'store' | 'read' | 'tools'>, id: string, sending: Sending | null, { running, failed, chapterFailed, indexFailed }: Remembering, more: Partial<Pick<AutoChat, 'gap' | 'turn' | 'cache'>> = {}): AutoChat | null {
  const chat = live(store.get('chat', id))?.value;
  if (!chat) return null;
  const route = chatModel(store, chat, 'main');
  const { context, reply } = limitsOf(store, chat);
  const { on, own, budget, window, batch } = memorySetup(store, chat);
  const memory = store.scopeState(id) === 'loaded' ? chatMemory(store, id) : null;
  const screen = read.chat(id).snapshot();
  const messages = screen?.messages;
  const latest = messages?.at(-1);
  const receipt = latest && shown(latest).receipt;
  const rooms = [...tools.rooms().values()].filter((kept) => kept.chat === id);
  return {
    type: 'kind' in route ? null : labelledType(route.connection.value),
    calls: callRoute(accountSettings(store)),
    model: 'kind' in route ? null : route.model.id,
    hardContext: 'kind' in route ? null : route.model.contextLength,
    context,
    reply,
    messages: messages?.length ?? null,
    character: chat.character !== null,
    webSearch: chat.webSearch === true,
    rooms: { kept: rooms.reduce((sum, kept) => sum + kept.rows.size, 0), plugins: rooms.length },
    bot: botFacts(store, id, chat),
    shown: screen
      ? { texts: screen.display.texts.length, chars: screen.display.texts.reduce((sum, text) => sum + text.length, 0), longest: screen.display.texts.reduce((most, text) => Math.max(most, text.length), 0), css: screen.display.css.length, boxes: screen.display.boxes.flat().length, stuck: store.projections.verdict(id) !== null }
      : null,
    memory: { on, own, budget, clamped: memoryBudget(budget, promptBudget(store, chat)), window, batch },
    aux: auxFacts(store, chat),
    embed: pickFacts(embedModel(store)),
    stored: memory && { records: memory.records.length, chapters: memory.chapters.length, facts: memory.state.length, threads: memory.threads.length },
    work: { left: running.get(id)?.left ?? null, failed: failureFacts(failed.get(id)), chapter: failureFacts(chapterFailed.get(id)), index: failureFacts(indexFailed.get(id)) },
    last: receipt ? callFacts(receipt) : null,
    turn: more.turn ?? null,
    cache: more.cache ?? null,
    gap: more.gap ?? null,
    request: sending && sentFacts(sending),
  };
}

// A chat that cannot be read is what a report is often sent about, so a failure here is reported, never thrown. Its
// name alone: an error's message can quote what it failed on.
export async function stateFacts(session: Reader, place: Place | null): Promise<Facts> {
  const { store } = session;
  const account: Facts = {
    characters: store.list('character').length,
    chats: store.list('chat').length,
    prompts: store.list('prompt').length,
    personas: store.list('persona').length,
    modules: store.list('module').length,
    connections: counted(store.list('connection').map(({ value }) => value.type)),
    calls: known(callRoute(accountSettings(store))),
  };
  const page = Math.round(performance.now() / 1000);
  if (!place) return { place: null, page, account };
  const timeout = new Promise<Facts>((resolve) => setTimeout(() => resolve({ timedOut: STATE_MS }), STATE_MS));
  const facts = await Promise.race([Promise.resolve().then(() => placeFacts(session, place)), timeout]).catch((error: unknown) => ({ failed: known(error instanceof Error ? error.name : 'unknown') }));
  return { place: known(place.kind), page, account, facts };
}
