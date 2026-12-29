import type { CacheRender } from '../model/cache';
import type { Translation } from '../model/chat';
import type { TokenEstimate, TokenFit } from '../model/token-calibration';
import { cachePoints, type CachePart, type Sent } from './cache-points';
import { fitChat, messageTokens, remembered, type ChatSent, type ProviderFit, type Part, type TooLong } from './prompt-budget';
import { inlayIds, SIGNATURE, textFileNames } from './assets';
import type { ChatMessage } from '../connectors/types';
import type { Memory, Written } from '../model/memory';
import type { MascotId } from '../model/mascot';
import type { AgentPrompt, Block, IllustratePrompt, MascotPrompt, MemoryPrompt, PrereadPrompt, PromptSort, RecentSlot, Role, SLOTS, SlotKind, StatusPrompt, TextBlock, TranslatePrompt, WrappedSlot } from '../model/prompt';
import type { StatusState } from '../model/status';
import { unescapeCbs } from './cbs/escape';
import { evaluate, Runaway, type CbsContext, type CbsProblem, type CbsTrace } from './cbs/evaluate';
import type { HistoryMessage } from './history';
import type { Card } from './import/types';
import { prepareLore, merge, type Activation, type Fired, type LoreBook, type LoreTurn, type Operation, type Silent } from './lorebook/activate';
import { authorNote, contexts, renderChat, type ChatScope } from './render';
import { chapterBefore, chapterFormat, memoryBefore, memoryBudget, memoryFormat, memoryShape, recordCounts, recordsTarget, spanText, speakersOf, standing, stateLimit, type MemoryInput, type MemorySent, type MemoryShape } from './memory';
import { retrieval, retrievalRoom } from './retrieval';
import { COMIC_PAGE, lastScene, numbered, profileNames, seenBy, severalScenes, type Earlier, type Told } from './illustrate';
import { mascotSheet } from './mascot';
import type { TranslationRequest } from './translate';
import { codeSpans, protect, protectRules, type ProtectInvalid } from './protect';
import { keepsMemory, memorySheet } from './agent';
import { statusSent } from './status';

export type PromptInput = {
  tools: { module: string; name: string; text: string }[];
  // prompt: null only on a request that keeps the prompt out (promptOut), which reads none of it.
  scope: ChatScope & { persona: NonNullable<ChatScope['persona']> };
  // Reply id: seeds random tags outside messages and lorebook probabilities.
  seed: string;
  countTokens: (text: string) => number;
  // Authored memory allowances stay in o200k. Only fit compares text with provider limits.
  budget: number | null;
  fit?: ProviderFit;
  // 이어 쓰기: the chat's messages end with the cut reply, and the continue instruction goes last.
  continuing: boolean;
  // Account instruction appended as a user message for new replies after assistant text (see CONTINUE).
  answerInstruction: string;
  // What this reply alone is asked (다음 응답에서 다루기), said last as the user and kept in no message; absent is none. A
  // continuation takes none: it goes on from the cut reply.
  direction?: string;
  // null while the chat's memory is off.
  memory: MemoryFill | null;
  // Pre-agent notes (engine/agent agentNotes).
  notes?: string;
  // The card's additionalText paragraphs found for this send, nearest first (runtime/chat/additional).
  additional?: string[];
  pictures: PictureSend;
};

// seen is model vision support; moved opts imported inlays into input (Chat.movedPictures).
type PictureSend = { seen: boolean; moved: boolean };

// through indexes the last covered scope.messages entry; −1 means none (tool-owned memory, design §6.10).
export type MemoryFill = ({ kind: 'built-in' } & MemoryInput) | { kind: 'tool'; name: string; text: string; through: number };

// The CBS of some text the request is built from ran away (cbs/evaluate Runaway), and none of the request is sent.
export type RanAway = { kind: 'runaway' };

function stoppable<T>(build: () => T): T | RanAway {
  try {
    return build();
  } catch (error) {
    if (error instanceof Runaway) return { kind: 'runaway' };
    throw error;
  }
}

// A text written after the chat's messages, read with the variables they leave, as a prompt's text is (lay).
// source: a message's own when the text stands for that message, the only place setvar writes. language: what
// {{language}} reads, which only a translation's prompt sets. trace, when given, gets the steps, unescaped as the text is.
export const renderAfter = (scope: ChatScope, text: string, source: CbsContext['source'], language: string | null = null, trace: CbsTrace | null = null, variables?: ReadonlyMap<string, string>): string | RanAway =>
  stoppable(() => {
    const out = unescapeCbs(evaluate(text, contexts(scope, 'prompt', language, '', null, null)(source, new Map(variables ?? renderChat('replay', scope).variables)), trace));
    for (const step of trace?.steps ?? []) step.result = unescapeCbs(step.result);
    return out;
  });

// slot is null for a text block. id: the prompt block's or the lore entry's, absent from a cache print or a receipt
// stored before it was kept.
export type From =
  | { kind: 'block'; id?: string; name: string | null; slot: SlotKind | null }
  | { kind: 'lore'; id?: string; name: string; slot: 'lorebook' | 'postEverything' }
  | { kind: 'depth'; id?: string; name: string; depth: number }
  | { kind: 'continue' }
  | { kind: 'answer' }
  // PromptInput's direction.
  | { kind: 'direction' }
  | { kind: 'retrieval' }
  | { kind: 'script' }
  | { kind: 'tool'; name: string }
  // 토큰 절약's brief, in place of the parts it shortened (engine/preread).
  | { kind: 'preread' }
  // The pre agents' notes, after the chat, in a prompt with no 에이전트 노트 slot.
  | { kind: 'agents' }
  // The chat's state, after the chat, in a prompt with no 상태 slot.
  | { kind: 'status' };

export type Assembled = {
  messages: ChatMessage[];
  // One per message, in matching order; tokens use o200k_base, only an estimate for other tokenizers.
  parts: {
    from: From;
    tokens: number;
    origin?: string;
    // Chat/memory text before rendering; cbs records renders sent verbatim.
    source?: string;
    cbs?: CacheRender[];
  }[];
  // The renders that came out empty and so sent no part: a diagnosis reads them to say why a part came or went.
  blank?: CacheRender[];
  // Names captured at activation; null when the chat has neither card nor lore.
  lore: (Fired & { name: string })[] | null;
  silent: (Silent & { name: string })[] | null;
  // Invalid regex keys never match, but remain reportable (design.md row 2).
  invalidKeys: { entry: string; name: string; key: string }[];
  loreBudget: number;
  // null while memory is off.
  memory: MemorySent | null;
  memoryShape: MemoryShape | null;
  // Oldest messages omitted to fit the budget.
  dropped: number;
  problems: { found: Problem[]; omitted: number };
  // Uncovered input pictures omitted for a non-vision model; picture-only messages are omitted too.
  unseen: number;
};

// One per non-chat text; from may name an omitted part. Errors consumed by {{iserror}} do not count.
export type Problem = CbsProblem & { from: Extract<From, { kind: 'block' | 'lore' | 'depth' }> };
const MOST_PROBLEMS = 64;

// The app's own sentence, not a prompt's. A trailing user message rather than an assistant prefill, which current
// Claude models refuse with 400.
const CONTINUE = 'Your previous reply was cut off. Continue it exactly from where it stopped. Do not repeat anything already written.';

type Lore = { id: string; role: Role; body: string };

type Laid = {
  card: Card | null;
  cast: ChatScope['cast'];
  activation: Activation | null;
  lorebook: Lore[];
  last: Lore[];
  depths: (Lore & { depth: number })[];
  sides: { before: string[]; after: string[] };
  injections: Map<string, { body: string; operation: Operation }[]>;
  // cast: the id of the 등장인물 whose {{char}} the text reads; the chat's own otherwise.
  render: (text: string, place: string, cast?: string) => string;
  entry: (id: string, body: string) => string;
  named: (id: string) => string;
  // By the place of each text rendered through render or entry, as last rendered there; never a lore entry counted
  // only for activation.
  problems: Map<string, CbsProblem[]>;
  rendered: Map<string, CacheRender>;
};

function lay(scope: ChatScope, blocks: Block[], history: HistoryMessage[], variables: Map<string, string>, seed: string, tokens: (text: string) => number, language: string | null): Laid {
  const { card } = scope;
  const context = contexts(scope, 'prompt', language, '', null, null);
  const casts = new Map(scope.cast.map((member) => [member.id, contexts({ ...scope, card: member.card }, 'prompt', language, '', null, null)]));
  // Each text outside the chat's messages rolls its random tags anew for each request, apart from every other
  // text, and reads the variables as the chat's messages left them. The text last rendered at a place is kept, so
  // what is rendered there again is the same text and not a second roll.
  const held = new Map<string, { text: string; out: string; problems: CbsProblem[] }>();
  const rendered = (text: string, place: string, cast?: string) => {
    const last = held.get(place);
    if (last?.text === text) return last;
    const found: CbsProblem[] = [];
    const out = unescapeCbs(evaluate(text, { ...(cast === undefined ? context : casts.get(cast)!)({ seed: `${seed}:${place}` }, new Map(variables)), problems: found })).trim();
    const problems = [...new Map(found.filter(({ kind, text }) => kind === 'unknown-tag' || out.includes(text)).map((problem) => [`${problem.kind}:${problem.text}`, problem])).values()];
    const now = { text, out, problems };
    held.set(place, now);
    return now;
  };
  const render = (text: string, place: string, cast?: string) => rendered(text, place, cast).out;
  // A module's entries read the chat's {{char}}, as Risu's do; only a 등장인물's own read theirs.
  const owners = new Map(scope.lore.flatMap(({ id, parent }) => (parent !== null && casts.has(parent) ? [[id, parent] as const] : [])));
  // An entry costs what its body sends, so it is counted as rendered at its own place, where loreMessage sends it.
  // One merged into another entry or set inside another text is evaluated there, and its count is of its own body.
  // The replays below count the same bodies again.
  const count = (id: string, body: string) => tokens(render(body, id, owners.get(id)));
  const book = prepareLore(scope.lore, scope.loreScan);
  const activation = card || scope.lore.length > 0 ? book.activate(loreInput(scope, history, history.length, afterMatch(scope, book, count), seed, count, marksOf(blocks))) : null;
  const names = new Map(scope.lore.map(({ id, value }) => [id, value.name]));

  const lorebook: Lore[] = [];
  const last: Lore[] = [];
  const depths: (Lore & { depth: number })[] = [];
  const sides = { before: [] as string[], after: [] as string[] };
  const positions = new Map<string, string[]>();
  const injections = new Map<string, { body: string; operation: Operation }[]>();
  for (const { id, body, placement } of activation?.placed ?? []) {
    switch (placement.kind) {
      case 'lorebook':
        lorebook.push({ id, role: placement.role, body });
        break;
      case 'depth':
        depths.push({ id, role: placement.role, body, depth: placement.depth });
        break;
      case 'end':
        last.push({ id, role: placement.role, body });
        break;
      case 'description':
        sides[placement.side].push(body);
        break;
      case 'position':
        add(positions, placement.name, body);
        break;
      case 'inject':
        add(injections, placement.target, { body, operation: placement.operation });
        break;
    }
  }

  const problems = new Map<string, CbsProblem[]>();
  const renders = new Map<string, CacheRender>();
  const placed = (text: string, place: string, cast?: string) => {
    const source = atPositions(text, positions);
    const now = rendered(source, place, cast);
    renders.set(place, { place, text: source, rendered: now.out, seed: `${seed}:${place}`, ...(cast !== undefined && { cast }) });
    problems.set(place, now.problems);
    return now.out;
  };
  return {
    card,
    cast: scope.cast,
    activation,
    lorebook,
    last,
    depths,
    sides,
    injections,
    render: placed,
    entry: (id, body) => placed(body, id, owners.get(id)),
    named: (id) => names.get(id)!,
    problems,
    rendered: renders,
  };
}

// In the order they were placed: what a bot's loadLoreBooks reads. An entry that renders to nothing is left out.
export const activeLore = (scope: ChatScope, seed: string, countTokens: (text: string) => number): { role: Role; text: string }[] | RanAway =>
  stoppable(() => placedLore(scope, seed, countTokens));

// The entries that fire for a prompt built now, in the order they fired, each with why and where it went.
export const firedLore = (scope: ChatScope, seed: string, countTokens: (text: string) => number): Fired[] | RanAway =>
  stoppable(() => laidNow(scope, seed, countTokens).activation?.fired ?? []);

const laidNow = (scope: ChatScope, seed: string, countTokens: (text: string) => number) => lay(scope, conversationBlocks(scope), scope.messages, renderChat('replay', scope).variables, seed, remembered(countTokens), null);

function placedLore(scope: ChatScope, seed: string, countTokens: (text: string) => number): { role: Role; text: string }[] {
  const laid = laidNow(scope, seed, countTokens);
  return (laid.activation?.placed ?? []).flatMap(({ id, body, placement }) => {
    const text = laid.entry(id, body);
    return text ? [{ role: 'role' in placement ? placement.role : 'system', text }] : [];
  });
}

// What each slot is filled with. description: the card's additionalText paragraphs found for this send, which join
// its description. chat takes none: its range is left open.
type Content = {
  tool: PromptInput['tools'];
  description: string[];
  persona: ChatScope['persona'];
  lorebook: Lore[];
  authorNote: string;
  postEverything: Lore[];
  note: string;
  illustrateNote: string;
  recent: (block: RecentSlot) => string;
  source: string;
  agentNotes: string;
  status: string;
  agentMemory: string;
  mascot: string;
  memory: string;
  span: string;
};
type SlotsOfSort<S extends PromptSort> = { [K in SlotKind]: S extends (typeof SLOTS)[K]['sorts'][number] ? K : never }[SlotKind];
// A sort's assembler gives content for exactly the slots SLOTS gives the sort; a slot given none sends nothing.
type Fill<S extends PromptSort> = Pick<Content, Exclude<SlotsOfSort<S>, 'chat'>>;

const loreMessage = ({ entry }: Laid, { id, role, body }: Lore): ChatMessage => ({ role, content: entry(id, body) });
const loreFrom = (laid: Laid, { id }: Lore, slot: 'lorebook' | 'postEverything') => ({ kind: 'lore', id, name: laid.named(id), slot }) as const;
const depthFrom = (laid: Laid, { id, depth }: Lore & { depth: number }) => ({ kind: 'depth', id, name: laid.named(id), depth }) as const;
const throughSlot = (laid: Laid, entries: Lore[], slot: 'lorebook' | 'postEverything') => entries.map((entry): Sent => ({ message: loreMessage(laid, entry), from: loreFrom(laid, entry, slot) }));
// A message with neither text nor a picture is no message, and never reaches a request: Anthropic refuses one.
export const holds = ({ content, inlays }: ChatMessage) => content !== '' || inlays !== undefined;
const filled = (parts: Sent[]) => parts.filter(({ message }) => holds(message));

// A prompt's blocks in order, with its chat slots left open and every other block rendered once. memory: whether a
// 장기 기억 slot reaches the request, its 감싸는 텍스트 keeping {{slot}} once rendered, whether or not memory holds anything.
function templateOf<S extends PromptSort>(blocks: Block[], laid: Laid, fill: Fill<S>): { parts: Part[]; memory: boolean } {
  const { card, cast, render, sides, injections } = laid;
  const given: Partial<Content> = fill;
  const parts: Part[] = [];
  let memory = false;
  const out = (...sent: Sent[]) => parts.push(...filled(sent));
  // What a persona or a note holds is CBS of its own, evaluated inside its 감싸는 텍스트.
  const wrapped = (block: WrappedSlot, content: string) => {
    if (content.trim()) out({ message: { role: block.role, content: render(block.wrapper === null ? content : block.wrapper.replace('{{slot}}', () => content), block.id) }, from: blockFrom(block) });
  };
  // Text already rendered, or the user's own, is never evaluated again: only its 감싸는 텍스트 is. {{slot}} survives that
  // evaluation because the slot tag takes an argument (cbs/tags.ts), and one without it stays as written.
  const verbatim = (block: WrappedSlot, content: string, from: From = blockFrom(block)) => {
    const frame = block.wrapper === null ? '{{slot}}' : render(block.wrapper, block.id);
    const text = content.trim();
    if (text) out({ message: { role: block.role, content: frame.replace('{{slot}}', () => text) }, from });
    return frame.includes('{{slot}}');
  };
  for (const block of blocks) {
    if (block.kind === 'text') out({ message: { role: block.role, content: render(injected(ownText(block, card), block.mark === null ? [] : (injections.get(block.mark) ?? [])), block.id) }, from: blockFrom(block) });
    else
      switch (block.slot) {
        // Each character's text is evaluated as its own {{char}}, so the model never reads two characters as one.
        case 'description':
          if (given.description !== undefined)
            verbatim(
              block,
              [
                render(joined([...sides.before, ...describe(card, given.description)]), `${block.id}:own`),
                ...cast.map(({ id, card: own }) => {
                  const text = joined(describe(own, []));
                  return text && render(`[{{char}}]\n${text}`, `${block.id}:${id}`, id);
                }),
                render(joined(sides.after), `${block.id}:after`),
              ]
                .filter((part) => part)
                .join('\n\n'),
            );
          break;
        case 'persona':
          if (given.persona !== undefined) wrapped(block, given.persona?.description ?? '');
          break;
        case 'authorNote':
          if (given.authorNote !== undefined) wrapped(block, given.authorNote);
          break;
        case 'lorebook':
          if (given.lorebook !== undefined) out(...throughSlot(laid, given.lorebook, 'lorebook'));
          break;
        // 최종 삽입: where it stands, or at the very end when the prompt has none (assemble).
        case 'postEverything':
          if (given.postEverything !== undefined) out(...throughSlot(laid, given.postEverything, 'postEverything'));
          break;
        case 'chat':
          parts.push({ range: block.range, from: blockFrom(block) });
          break;
        case 'note':
          if (given.note !== undefined) wrapped(block, given.note);
          break;
        case 'illustrateNote':
          if (given.illustrateNote !== undefined) wrapped(block, given.illustrateNote);
          break;
        case 'recent':
          if (given.recent !== undefined) verbatim(block, given.recent(block));
          break;
        case 'source':
          if (given.source !== undefined) verbatim(block, given.source);
          break;
        case 'memory':
          if (given.memory !== undefined) memory = verbatim(block, given.memory);
          break;
        case 'tool':
          if (given.tool !== undefined) verbatim(block, joined(given.tool.map(({ text }) => text)), toolFrom(given.tool));
          break;
        case 'span':
          if (given.span !== undefined) verbatim(block, given.span);
          break;
        case 'mascot':
          if (given.mascot !== undefined) verbatim(block, given.mascot);
          break;
        // A model wrote the notes, so they are never evaluated as CBS.
        case 'agentNotes':
          if (given.agentNotes !== undefined) verbatim(block, given.agentNotes);
          break;
        // A model wrote the values, so they are never evaluated as CBS either.
        case 'status':
          if (given.status !== undefined) verbatim(block, given.status);
          break;
        case 'agentMemory':
          if (given.agentMemory !== undefined) verbatim(block, given.agentMemory);
          break;
      }
    if (block.cache) parts.push({ cache: true });
  }
  return { parts, memory };
}

// The messages memory covers leave the chat slots, though their variables are still replayed (renderChat renders them
// all) and the lorebook still scans them.
export const assemble = (input: PromptInput): Assembled | TooLong | RanAway => stoppable(() => conversation(input));

// Memory needs the standing even if no request can go. When one can, test its actual slot
// on this same pass, including its wrappers, budget and any tool holding the slot.
export type MemoryRead = Pick<MemoryInput, 'memory' | 'shown' | 'budget'> & { forecast?: Omit<PromptInput, 'scope' | 'countTokens'> };

function readRecords(scope: ChatScope, texts: string[], { memory, shown, budget }: MemoryRead, countTokens: PromptInput['countTokens']) {
  const read = { shown, roles: scope.messages.map(({ role }) => role), speakers: speakersOf(scope), texts };
  return { read, held: standing(memory, read, budget, countTokens) };
}

export function readChat(scope: ChatScope, memory: MemoryRead | null, countTokens: PromptInput['countTokens']) {
  const chat = renderChat('prompt', scope);
  const { texts } = chat;
  const records = memory && readRecords(scope, texts, memory, countTokens);
  const forecast = memory?.forecast;
  const { persona } = scope;
  const prompt = forecast && persona && stoppable(() => conversation({ ...forecast, scope: { ...scope, persona }, countTokens }, chat, records));
  const sent = prompt && !('kind' in prompt) ? prompt : null;
  return {
    texts, tokens: texts.map((text) => countTokens(text.trim())), standing: records?.held ?? null,
    slot: sent?.memory?.slot === true, dropped: sent?.dropped ?? 0,
    // Only a complete pass can supply the variables for an actual summary.
    variables: chat.stopped ? null : chat.variables,
  };
}

const toolFrom = (tools: PromptInput['tools']): From => ({ kind: 'tool', name: tools.filter(({ text }) => text.trim()).map(({ name }) => name).join(' · ') });

// The two empty texts still take the card's own system prompt and post-history instructions (ownText), which Risu's
// 유틸리티 봇 drops; the card's intent wins.
const UTILITY: Block[] = [
  { id: 'utility:main', name: null, kind: 'text', role: 'system', text: '', mark: 'main' },
  { id: 'utility:description', name: null, kind: 'slot', slot: 'description', role: 'system', wrapper: null },
  { id: 'utility:lorebook', name: null, kind: 'slot', slot: 'lorebook' },
  { id: 'utility:memory', name: null, kind: 'slot', slot: 'memory', role: 'system', wrapper: null },
  { id: 'utility:chat', name: null, kind: 'slot', slot: 'chat', range: { from: 0, to: null } },
  { id: 'utility:globalNote', name: null, kind: 'text', role: 'system', text: '', mark: 'globalNote' },
  { id: 'utility:postEverything', name: null, kind: 'slot', slot: 'postEverything' },
];
// A chat whose prompt is gone has no block for an @@inject_at entry to go into.
type ConversationBlocks = Pick<ChatScope, 'promptOut' | 'prompt'>;
export const conversationBlocks = (scope: ConversationBlocks) => (scope.promptOut ? UTILITY : (scope.prompt?.blocks ?? []));
export const hasMemoryBlock = (scope: ConversationBlocks) => conversationBlocks(scope).some((block) => block.kind === 'slot' && block.slot === 'memory');

function conversation({ scope, seed, countTokens, budget, fit, continuing, answerInstruction, direction = '', memory, tools, notes = '', additional = [], pictures }: PromptInput, chat = renderChat('prompt', scope), records?: ReturnType<typeof readRecords> | null): Assembled | TooLong {
  const { prompt } = scope;
  const blocks = conversationBlocks(scope);
  if (chat.stopped) throw chat.stopped;
  const tokens = remembered(countTokens);
  const laid = lay(scope, blocks, scope.messages, chat.variables, seed, tokens, null);
  const { activation, named } = laid;
  const built = memory?.kind === 'built-in' ? memory : null;
  const saved = built && (records ?? readRecords(scope, chat.texts, { ...built, budget: memoryBudget(built.budget, budget) }, tokens));
  const recalled = saved?.held ?? null;
  const told = memory?.kind === 'tool' ? memory : null;
  const status = statusSent(scope.status.definitions, scope.status.state, scope.status.definitions.filter(({ writer }) => writer === 'with'));

  const { parts: template, memory: slot } = templateOf<'conversation'>(blocks, laid, {
    tool: tools,
    description: additional,
    persona: scope.persona,
    lorebook: laid.lorebook,
    authorNote: authorNote(scope.note, prompt),
    postEverything: laid.last,
    agentNotes: notes,
    status,
    memory: told?.text ?? recalled?.text ?? '',
  });
  // Retrieval rides only where memory does, before the latest user message so it follows the last cache point.
  const found = built && saved && slot ? retrieval(built.memory, built.found, saved.held, saved.read, retrievalRoom(memoryBudget(built.budget, budget)), tokens) : null;
  // A tool's text stands for its messages only where it reaches the request: without it there, none leave.
  const covered = told ? (slot && told.text.trim() ? told.through + 1 : 0) : (recalled?.covered ?? 0);
  const hasToolSlot = blocks.some((block) => block.kind === 'slot' && block.slot === 'tool');
  const toolText = joined(tools.map(({ text }) => text));
  const out = (...parts: Sent[]) => template.push(...filled(parts));
  if (!blocks.some((block) => block.kind === 'slot' && block.slot === 'postEverything')) out(...throughSlot(laid, laid.last, 'postEverything'));
  if (!hasToolSlot && toolText.trim()) out({ message: { role: 'system', content: toolText }, from: toolFrom(tools) });
  if (!blocks.some((block) => block.kind === 'slot' && block.slot === 'agentNotes') && notes.trim()) out({ message: { role: 'system', content: notes.trim() }, from: { kind: 'agents' } });
  if (!blocks.some((block) => block.kind === 'slot' && block.slot === 'status') && status) out({ message: { role: 'system', content: status }, from: { kind: 'status' } });
  if (continuing) out({ message: { role: 'user', content: CONTINUE }, from: { kind: 'continue' } });
  // An empty chat is asked as after the model's message: a request with no user message has nothing to answer.
  else if (scope.messages.at(-1)?.role !== 'user') out({ message: { role: 'user', content: answerInstruction }, from: { kind: 'answer' } });
  if (!continuing && direction.trim()) out({ message: { role: 'user', content: direction.trim() }, from: { kind: 'direction' } });

  // Read from each message's text as stored, since the prompt's rendering drops the tags (cbs/tags.ts).
  const sendable = new Map(scope.inlays.filter((inlay) => inlay.type !== SIGNATURE && (inlay.attached || pictures.moved)).map(({ name, id }) => [name, id]));
  const shownIn = ({ role, text }: HistoryMessage) => (role === 'user' ? inlayIds([text]).flatMap((name) => sendable.get(name) ?? []) : []);
  const unseen = pictures.seen ? 0 : scope.messages.slice(covered).reduce((count, message) => count + shownIn(message).length, 0);
  // A user message's text files go ahead of its text, each whole and named, as the file was: never through the bot's
  // regex or CBS, which would rewrite code.
  const files = new Map(scope.textfiles.map((file) => [file.name, file]));
  const filed = ({ role, text }: HistoryMessage) => (role === 'user' ? textFileNames(text).flatMap((name) => files.get(name) ?? []).map(({ title, text }) => `<file name="${title.replaceAll('"', "'")}">\n${text}\n</file>`) : []);
  const messages = chat.texts
    .slice(covered)
    .map((text, offset): ChatSent => {
      const at = covered + offset;
      const inlays = pictures.seen ? shownIn(scope.messages[at]!) : [];
      const content = [...filed(scope.messages[at]!), text.trim()].filter(Boolean).join('\n\n');
      const message = { role: scope.messages[at]!.role, content, ...(inlays.length > 0 && { inlays }) };
      // The greeting has none: Risu sends it as no message of its chat, and bots find it as the assistant message with
      // no memo.
      return at === 0 && scope.greeting !== null ? { message } : { message, origin: scope.messages[at]!.message };
    })
    .filter(({ message }) => holds(message));
  const atDepth: { depth: number; sent: Sent }[] = laid.depths.map((entry) => ({ depth: entry.depth, sent: { message: loreMessage(laid, entry), from: depthFrom(laid, entry) } satisfies Sent })).filter(({ sent }) => holds(sent.message));
  const problems = problemsOf(laid, blocks);
  const lastUser = messages.findLastIndex(({ message }) => message.role === 'user');
  const retrieved = found && lastUser !== -1 ? found : null;
  if (retrieved) atDepth.push({ depth: messages.length - lastUser, sent: { message: { role: 'user', content: retrieved.text }, from: { kind: 'retrieval' } } });
  const sources = new Map(scope.messages.map(({ message, text }) => [message, text]));
  const assembled = (parts: (Sent | CachePart)[], dropped: number): Assembled => {
    const sent = cachePoints(parts);
    const blank = [...laid.rendered.values()].filter(({ rendered }) => !rendered);
    return {
      messages: sent.map(({ message }) => message),
      parts: sent.map(({ message, from, origin }) => {
        const id = 'id' in from ? from.id : undefined;
        const cbs = id ? [...laid.rendered.values()].filter(({ place, rendered }) => (place === id || place.startsWith(`${id}:`)) && rendered && message.content.includes(rendered)) : [];
        const source = from.kind === 'block' && from.slot === 'chat' ? origin === undefined ? undefined : sources.get(origin) : from.kind === 'block' && from.slot === 'memory' ? told?.text ?? recalled?.text : undefined;
        return { from, tokens: messageTokens(tokens, message), ...(origin !== undefined && { origin }), ...(source !== undefined && { source }), ...(cbs.length > 0 && { cbs }) };
      }),
      ...(blank.length > 0 && { blank }),
      lore: activation && activation.fired.map((fired) => ({ ...fired, name: named(fired.id) })),
      silent: activation && activation.silent.map((silent) => ({ ...silent, name: named(silent.id) })),
      invalidKeys: activation ? activation.invalidKeys.map((invalid) => ({ ...invalid, name: named(invalid.entry) })) : [],
      loreBudget: scope.loreScan.tokenBudget,
      memoryShape: recalled ? memoryShape(built!.memory, recalled, tokens) : null,
      memory: told ? { by: told.name, text: told.text, covered, missing: 0, slot } : recalled && { by: null, sent: recalled.sent, found: retrieved?.ids ?? [], records: recordCounts(recalled), unrecorded: recalled.unrecorded, covered, missing: slot ? covered - recalled.held : covered, slot },
      dropped,
      problems,
      unseen,
    };
  };

  // The rest of the template stays whole.
  const fitted = fitChat(template, messages, atDepth, tokens, fit ?? null);
  return 'kind' in fitted ? fitted : assembled(fitted.parts, fitted.dropped);
}

// A block's description renders at places under its own id (templateOf); an entry's at its id.
function problemsOf(laid: Laid, blocks: Block[]): Assembled['problems'] {
  const entries = new Map<string, Problem['from']>([
    ...laid.lorebook.map((entry) => [entry.id, loreFrom(laid, entry, 'lorebook')] as const),
    ...laid.last.map((entry) => [entry.id, loreFrom(laid, entry, 'postEverything')] as const),
    ...laid.depths.map((entry) => [entry.id, depthFrom(laid, entry)] as const),
  ]);
  const all = [...laid.problems].flatMap(([place, found]) => {
    const from = entries.get(place) ?? blockFrom(blocks.find(({ id }) => place === id || place.startsWith(`${id}:`))!);
    return found.map((problem): Problem => ({ ...problem, from }));
  });
  return { found: all.slice(0, MOST_PROBLEMS), omitted: Math.max(all.length - MOST_PROBLEMS, 0) };
}

// How much of each message before the source 앞 메시지 holds, from its end.
const TAIL_CHARS = 1500;

export type TranslationInput = {
  // The chat's, its messages as shown.
  scope: ChatScope;
  // What a message's source is, and so what its translation will say it is of (model/chat Translation of).
  of: Translation['of'];
  // The display scripts that draw the status window (상태창 지정), whose boxes a displayed source leaves out.
  take: ReadonlySet<number>;
  prompt: TranslatePrompt;
  translations: (string | null)[];
  // 번역가의 노트, 전역 then the character's, already joined; empty for none.
  notes: string;
  request: TranslationRequest;
  // What {{language}} reads: the language translated into.
  language: string;
  seed: string;
  countTokens: (text: string) => number;
};

// A message's source is one of two texts, by of. Absent: the message as displayed, its CBS and display scripts run and
// its pinned boxes taken out, so the translation is shown as it is. 'source': its text past its input or output stage,
// its CBS run, as the display takes it: before the bot's Lua editDisplay pass and the display scripts, which run over
// the translation when it is shown (engine/render translatedAt). Then what a display script writes itself, its
// template's words, is never translated, and a box drawn from the message's words (상태창 지정 too) is drawn from the
// translated ones. Typed text is its own source either way; the messages before it are read as a source is.
// No chat means depth/card-replacement lore has no destination. spans masks protected source and must round-trip;
// no source slot means no spans.
export type TranslationPrompt = { source: string; sourceAt: number; messages: ChatMessage[]; spans: string[] };
export const assembleTranslation = (input: TranslationInput): TranslationPrompt | ProtectInvalid | RanAway => stoppable(() => translation(input));

// A message whose CBS ran away is its source as written, tags and all, and the display says so.
function translation({ scope, of, take, prompt, translations, notes, request, language, seed, countTokens }: TranslationInput): TranslationPrompt | ProtectInvalid {
  const rules = protectRules(prompt.protect ?? []);
  if ('kind' in rules) return rules;
  const { texts: displayed, staged, variables } = renderChat('display', scope, take);
  const texts = of === 'source' ? staged : displayed;
  const before = request.kind === 'message' ? request.index : texts.length;
  // A message's CBS has already run; typed text still holds its code.
  const { masked: source, spans } = request.kind === 'message' ? protect(texts[request.index]!, rules) : protect(request.text, rules, codeSpans(request.text));
  const history = request.kind === 'message' ? scope.messages.slice(0, request.index + 1) : [...scope.messages, { id: seed, message: seed, seed, role: 'user' as const, text: request.text, time: null }];
  const laid = lay(scope, prompt.blocks, history, variables, seed, remembered(countTokens), language);
  const { parts } = templateOf<'translate'>(prompt.blocks, laid, { description: [], persona: scope.persona, lorebook: laid.lorebook, note: notes, recent: recentOf(scope, texts, before, translations), source });
  const kept = keptSpans(parts, spans, keepTokens(spans.length, 'the source kept out of the translation', 'translate, drop, change or add'));
  const sent = taskSent(parts);
  // Only mark the actual source slot. The same text may also occur in a note or the translation history.
  const sourceAt = sent.findLastIndex(({ from, message }) => from.kind === 'block' && from.slot === 'source' && message.content === source);
  return { source, sourceAt, messages: sent.map(({ message }) => message), spans: kept };
}

// kept: what the source's tokens stand for; never: what the task must not do to one.
const keepTokens = (count: number, kept: string, never: string) =>
  `Tokens like ⟦1⟧ stand for parts of ${kept}; it holds ${count}, ⟦1⟧ to ⟦${count}⟧. Keep every token exactly as written, in its place; never ${never} one.`;

// The token rule goes right before the source slot's message. A prompt that sends no source sends no tokens, so the
// answer brings none back.
function keptSpans(parts: Part[], spans: string[], rule: string): string[] {
  const sent = parts.find((part): part is Sent => 'message' in part && part.from.kind === 'block' && part.from.slot === 'source');
  if (!sent) return [];
  if (spans.length) parts.splice(parts.indexOf(sent), 0, { message: { role: 'system', content: rule }, from: sent.from });
  return spans;
}

// 이전 메시지: the messages before the one at before, each as a source is read, with its translation unless the slot holds none.
const recentOf = (scope: ChatScope, texts: string[], before: number, translations: (string | null)[]) => ({ count, translations: withTranslations }: RecentSlot) => {
  const from = Math.max(before - count, 0);
  const speakers = speakersOf(scope);
  return texts
    .slice(from, before)
    .map((text, offset) => {
      const at = from + offset;
      const translation = withTranslations === false ? null : translations[at];
      return [`[${speakers[at]}]`, text.slice(-TAIL_CHARS), ...(translation ? ['Its translation:', translation.slice(-TAIL_CHARS)] : [])].join('\n');
    })
    .join('\n\n');
};

export type IllustrationInput = {
  // The chat's, its messages as shown, up to the one illustrated.
  scope: ChatScope;
  take: ReadonlySet<number>;
  prompt: IllustratePrompt;
  // The illustrated message's place in scope.messages, and its stored text's paragraphs (model/illustration
  // paragraphsOf), which the scene names by number.
  index: number;
  paragraphs: string[];
  count: number;
  // The portraits the pictures are drawn with (runtime/tasks/likeness).
  portraits: Told[];
  // The chat's 삽화 노트, '' for none.
  note: string;
  // The chat's latest picture before this call, null for none.
  last: Earlier | null;
  // The name of the persona the picture is seen through, null when not drawn from the persona's eyes.
  pov: string | null;
  comic: boolean;
  seed: string;
  countTokens: (text: string) => number;
};

// Like a translation, a 삽화 task holds no chat, so entries placed at a depth are not sent in it.
export const assembleIllustration = (input: IllustrationInput): { messages: ChatMessage[] } | RanAway => stoppable(() => illustration(input));

function illustration({ scope, take, prompt, index, paragraphs, count, portraits, note, last, pov, comic, seed, countTokens }: IllustrationInput): { messages: ChatMessage[] } {
  const { texts, variables } = renderChat('display', scope, take);
  const laid = lay(scope, prompt.blocks, scope.messages.slice(0, index + 1), variables, seed, remembered(countTokens), null);
  const { parts } = templateOf<'illustrate'>(prompt.blocks, laid, { description: [], persona: scope.persona, lorebook: laid.lorebook, illustrateNote: note, recent: recentOf(scope, texts, index, []), source: numbered(paragraphs) });
  const asked = [
    ...(portraits.length ? [profileNames(portraits)] : []),
    ...(last ? [lastScene(last)] : []),
    ...(pov === null ? [] : [seenBy(pov)]),
    ...(comic ? [COMIC_PAGE] : []),
    ...(count > 1 ? [severalScenes(count)] : []),
  ];
  return { messages: [...taskMessages(parts), ...asked.map((content) => ({ role: 'user' as const, content }))] };
}

export type MascotInput = {
  // The chat's, its messages as shown, up to the reply.
  scope: ChatScope;
  take: ReadonlySet<number>;
  prompt: MascotPrompt;
  // The reply's place in scope.messages.
  index: number;
  mascot: MascotId;
  // The mascot's last lines in the chat, oldest first (engine/mascot mascotSheet).
  said: string[];
  seed: string;
  countTokens: (text: string) => number;
};

// Like a translation, a 마스코트 task holds no chat, and its source is the reply as displayed.
export const assembleMascot = (input: MascotInput): { messages: ChatMessage[] } | RanAway => stoppable(() => remark(input));

function remark({ scope, take, prompt, index, mascot, said, seed, countTokens }: MascotInput): { messages: ChatMessage[] } {
  const { texts, variables } = renderChat('display', scope, take);
  const laid = lay(scope, prompt.blocks, scope.messages.slice(0, index + 1), variables, seed, remembered(countTokens), null);
  const { parts } = templateOf<'mascot'>(prompt.blocks, laid, { recent: recentOf(scope, texts, index, []), source: texts[index]!, mascot: mascotSheet(mascot, said) });
  return { messages: taskMessages(parts) };
}

export type StatusInput = {
  // The chat's, its messages as shown, up to the reply.
  scope: ChatScope;
  prompt: StatusPrompt;
  // The reply's place in scope.messages.
  index: number;
  // The state its writer is told, the one before the reply's own changes, and the definitions it is asked for.
  state: StatusState;
  asked: readonly string[];
  seed: string;
  countTokens: (text: string) => number;
};

// Like a 마스코트 task, a 상태 task holds no chat; its source is the reply as the conversation model would be sent it.
export const assembleStatus = (input: StatusInput): { messages: ChatMessage[] } | RanAway => stoppable(() => statusTask(input));

function statusTask({ scope, prompt, index, state, asked, seed, countTokens }: StatusInput): { messages: ChatMessage[] } {
  const chat = renderChat('prompt', scope);
  if (chat.stopped) throw chat.stopped;
  const laid = lay(scope, prompt.blocks, scope.messages.slice(0, index + 1), chat.variables, seed, remembered(countTokens), null);
  const sheet = statusSent(scope.status.definitions, state, scope.status.definitions.filter(({ id }) => asked.includes(id)));
  const { parts } = templateOf<'status'>(prompt.blocks, laid, { recent: recentOf(scope, chat.texts, index, []), source: chat.texts[index]!, status: sheet });
  return { messages: taskMessages(parts) };
}

export type PrereadInput = {
  // The chat's, as the request being shortened was built from it.
  scope: ChatScope;
  prompt: PrereadPrompt;
  // What the 보조 model reads (engine/preread prereadPlan).
  material: string;
  seed: string;
  countTokens: (text: string) => number;
};

// The material is the request's own text, already rendered, so it goes into the source slot as it is.
export const assemblePreread = (input: PrereadInput): { messages: ChatMessage[] } | RanAway => stoppable(() => preread(input));

function preread({ scope, prompt, material, seed, countTokens }: PrereadInput): { messages: ChatMessage[] } {
  const { variables, stopped } = renderChat('prompt', scope);
  if (stopped) throw stopped;
  const laid = lay(scope, prompt.blocks, scope.messages, variables, seed, remembered(countTokens), null);
  return { messages: taskMessages(templateOf<'preread'>(prompt.blocks, laid, { source: material }).parts) };
}

export type AgentInput = {
  // The chat's, its messages up to the source, as a request sends them.
  scope: ChatScope;
  prompt: AgentPrompt;
  // The source's place in scope.messages: for a pre agent the message the reply answers, for a post agent the reply.
  index: number;
  // A post agent's: the reply as the agent before it left it, the stored text for the first. Absent for a pre agent,
  // whose source is the message as sent. Only one that rewrites the reply gets it masked by its 보호 패턴.
  text?: string;
  // The agent's memory as it stands (runtime/tasks/agents memoryOf), '' for none yet.
  memory: string;
  seed: string;
  countTokens: (text: string) => number;
};

// spans: what the tokens in a post agent's source stand for (engine/protect), which its answer must bring back.
// parts: where each message came from, as a reply's Assembled says it (점검's 블록별).
export const assembleAgent = (input: AgentInput): { messages: ChatMessage[]; parts: Assembled['parts']; spans: string[] } | ProtectInvalid | RanAway => stoppable(() => agent(input));

function agent({ scope, prompt, index, text, memory, seed, countTokens }: AgentInput): { messages: ChatMessage[]; parts: Assembled['parts']; spans: string[] } | ProtectInvalid {
  const rewrites = text !== undefined && prompt.place === undefined;
  const rules = protectRules(rewrites ? (prompt.protect ?? []) : []);
  if ('kind' in rules) return rules;
  const { texts, variables, stopped } = renderChat('prompt', scope);
  if (stopped) throw stopped;
  const { masked: source, spans } = rewrites ? protect(text, rules) : { masked: text ?? texts[index] ?? '', spans: [] };
  const laid = lay(scope, prompt.blocks, scope.messages.slice(0, index + 1), variables, seed, remembered(countTokens), null);
  const { parts } = templateOf<'agent'>(prompt.blocks, laid, { description: [], persona: scope.persona, lorebook: laid.lorebook, recent: recentOf(scope, texts, index, []), source, agentMemory: keepsMemory(prompt) ? memorySheet(memory) : '' });
  const kept = keptSpans(parts, spans, keepTokens(spans.length, 'the reply kept out of the edit', 'drop, change or add'));
  const out = taskSent(parts);
  return { messages: out.map(({ message }) => message), parts: out.map(({ message, from }) => ({ from, tokens: countTokens(message.content) })), spans: kept };
}

export type MemoryTaskInput = {
  // The chat's, its messages as a request sends them.
  scope: ChatScope;
  prompt: MemoryPrompt;
  memory: Memory;
  // The chapter just before a chapter's messages, else the record just before the messages.
  before: Written | null;
  // The chat's memory-slot budget; state takes a share of it.
  budget: number;
  // The span and the final variables from the same read that chose it, before this task's own template.
  span: { from: number; texts: string[] };
  variables: Map<string, string>;
  // A chapter's job, with its length in tokens and the chapters it reads in place of the span's messages; null for records.
  chapter: { target: number; merged: string[] | null } | null;
  seed: string;
  countTokens: (text: string) => number;
};

// Like a translation, a memory task holds no chat, so entries placed at a depth are not sent in it.
export const assembleMemory = (input: MemoryTaskInput) => stoppable(() => memoryTask(input));

function memoryTask({ scope, prompt, memory, before, budget, span: { from, texts: span }, variables, chapter, seed, countTokens }: MemoryTaskInput): { messages: ChatMessage[] } {
  const to = from + span.length;
  const laid = lay(scope, prompt.blocks, scope.messages.slice(0, to), variables, seed, remembered(countTokens), null);
  const speakers = speakersOf(scope);
  const merged = chapter?.merged ?? null;
  const shown = spanText(merged ? merged.map((text) => ({ speaker: 'Chapter', text })) : span.map((text, offset) => ({ speaker: speakers[from + offset]!, text: text.trim() })));
  const held = chapter ? chapterBefore(before) : memoryBefore(memory, before, stateLimit(budget), countTokens);
  const { parts } = templateOf<'memory'>(prompt.blocks, laid, { description: [], persona: scope.persona, lorebook: laid.lorebook, memory: held, span: shown });
  const messages = taskMessages(parts);
  const format = chapter ? chapterFormat(merged?.length ?? to - from, chapter.target, merged !== null) : memoryFormat(to - from, recordsTarget(span.reduce((sum, text) => sum + countTokens(text), 0), budget));
  return { messages: [...messages, { role: 'user', content: format }] };
}

const taskSent = (parts: Part[]) => cachePoints(parts.filter((part): part is Sent | CachePart => !('range' in part)));

function taskMessages(parts: Part[]): ChatMessage[] {
  return taskSent(parts).map(({ message }) => message);
}

function add<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const values = map.get(key);
  if (values) values.push(value);
  else map.set(key, [value]);
}

const blockFrom = (block: Block): Extract<From, { kind: 'block' }> => ({ kind: 'block', id: block.id, name: block.name, slot: block.kind === 'slot' ? block.slot : null });

// end: where the reply being written stands in history, which holds the greeting first when the chat has one.
function loreInput(scope: ChatScope, history: HistoryMessage[], end: number, afterMatch: string[], seed: string, cost: LoreTurn['cost'], marks: LoreTurn['marks']): LoreTurn {
  return { history: history.slice(scope.greeting === null ? 0 : 1, end), greeting: scope.greeting && scope.greeting.index, afterMatch, seed, cost, marks };
}

const marksOf = (blocks: Block[]) => new Set(blocks.flatMap((block) => (block.kind === 'text' && block.mark !== null ? [block.mark] : [])));

// Which after-match entries went into the prompts of the replies before this one. It is not stored: like the
// variables, it is replayed from the chat, each earlier reply's activation rolled again from its seed.
function afterMatch(scope: ChatScope, book: LoreBook, cost: LoreTurn['cost']): string[] {
  let state: string[] = [];
  if (!book.sticky) return state;
  const marks = marksOf(conversationBlocks(scope));
  scope.messages.forEach((message, index) => {
    if (message.role === 'user' || (index === 0 && scope.greeting !== null)) return;
    state = book.activate(loreInput(scope, scope.messages, index, state, message.seed, cost, marks)).afterMatch;
  });
  return state;
}

// The main text and the global note are the ones a card replaces, with {{original}} for the prompt's own.
function ownText({ text, mark }: TextBlock, card: Card | null): string {
  const replacement = mark === 'main' ? card?.systemPrompt : mark === 'globalNote' ? card?.postHistoryInstructions : undefined;
  return replacement?.trim() ? replacement.replaceAll('{{original}}', () => text) : text;
}

// @@inject_at names a text block by its mark, main or globalNote. Risu's other targets (normal, jailbreak, cot, a slot's
// 감싸는 텍스트) have no block here, so activation drops the entries naming them (marksOf).
function injected(text: string, injections: { body: string; operation: Operation }[]): string {
  return injections.reduce((target, { body, operation }) => merge(target, body, operation) ?? target, text);
}

// {{position::name}} holds the entries placed there, a line each, and what they hold nests up to five deep
// (risu-compat-spec §e); a name no entry went to holds nothing.
const POSITION = /\{\{position::([^{}]*)\}\}/g;
function atPositions(text: string, positions: Map<string, string[]>): string {
  let out = text;
  for (let level = 0; level < 5; level++) {
    const next = out.replace(POSITION, (_, name: string) => positions.get(name)?.join('\n') ?? '');
    if (next === out) break;
    out = next;
  }
  return out;
}

const joined = (parts: string[]) => parts.filter((part) => part.trim()).join('\n\n');

// Example dialogue has no slot of its own, so it goes here. additional: the paragraphs a send found, after the
// description as Risu puts them.
function describe(card: Card | null, additional: string[]): string[] {
  if (!card) return [];
  return [
    card.description,
    ...additional,
    card.personality && `{{char}}'s personality: ${card.personality}`,
    card.scenario && `Scenario: ${card.scenario}`,
    card.exampleDialogue && `Example dialogue:\n${card.exampleDialogue}`,
  ];
}

export type Unused = { kind: 'bias'; count: number };

export function unused(card: Card): Unused[] {
  const found: Unused[] = [{ kind: 'bias', count: card.bias.length }];
  return found.filter((item) => item.count > 0);
}

// Whether a conversation prompt sends the persona's description: by its 페르소나 slot, or by the tag written in a block
// under any spelling cbs/tags.ts normalizes to persona or userpersona. A request that keeps the prompt out has no persona (UTILITY).
const PERSONA_TAG = /\{\{[\s_-]*(?:user[\s_-]*)?persona[\s_-]*\}\}/i;
export const holdsPersona = (blocks: Block[]) =>
  blocks.some((block) => (block.kind === 'text' ? PERSONA_TAG.test(block.text) : block.slot === 'persona' || ('wrapper' in block && block.wrapper !== null && PERSONA_TAG.test(block.wrapper))));

export type TokenSource = From | { kind: 'description' | 'persona' | 'memory' | 'chat' | 'lorebook' };
type TokenGroup = { source: TokenSource; tokens: number; count: number };
export type TokenGroups = { groups: TokenGroup[]; total: number; fit: TokenFit; estimate: TokenEstimate; dropped: number };

export function tokenGroups(prompt: Pick<Assembled, 'parts' | 'dropped'>, snapshot: Pick<TokenGroups, 'fit' | 'estimate'>): TokenGroups {
  const groups = new Map<string, TokenGroup>();
  let total = 0;
  for (const { from, tokens } of prompt.parts) {
    const source: TokenSource = from.kind === 'block' && (from.slot === 'description' || from.slot === 'persona' || from.slot === 'memory' || from.slot === 'chat')
      ? { kind: from.slot }
      : from.kind === 'lore' ? { kind: 'lorebook' } : from;
    const key = JSON.stringify(source);
    const group = groups.get(key) ?? { source, tokens: 0, count: 0 };
    group.tokens += tokens;
    group.count++;
    total += tokens;
    groups.set(key, group);
  }
  return { groups: [...groups.values()], total, fit: snapshot.fit, estimate: snapshot.estimate, dropped: prompt.dropped };
}
