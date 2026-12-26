import { agentNotes, keepsMemory, parseAgentAnswer } from '../../engine/agent';
import type { RanAway } from '../../engine/pipeline';
import { restore, type ProtectInvalid } from '../../engine/protect';
import type { ChatScope } from '../../engine/render';
import { shown, type AgentRun, type Chat, type Message, type Receipt } from '../../model/chat';
import { live } from '../../model/library';
import type { ApiFailure } from '../api';
import type { RouteFailure } from '../models/assignment';
import { scopeOf } from '../chat/chat-context';
import { appendPolished } from '../chat/chat-log';
import { evaluatingTask } from '../evaluation/evaluation';
import { agentsOf, type Agent } from './agent-lists';
import { taskWriter } from '../models/profiles';
import type { Session } from '../session';
import { KeyedSnapshot } from '../store/snapshot';
import { pageAnswer } from '../models/streams';
import type { Preparing } from '../chat/turn-steps';
import { chatPlace, keepRow } from '../models/usage';

// Pre agents run before prompt assembly; post agents run only after the reply is saved (runtime/chat/turn).

// An agent's memory as the messages before a reply leave it: the user's own at the nearest version that has one, else
// what the nearest call kept. '' for none yet.
function memoryOf(messages: readonly Message[], agent: string): string {
  for (let at = messages.length - 1; at >= 0; at--) {
    const version = shown(messages[at]!);
    const own = version.memories?.[agent];
    if (own !== undefined) return own;
    const kept = version.receipt?.agents?.findLast((run) => run.agent === agent && run.memory !== undefined);
    if (kept) return kept.memory!;
  }
  return '';
}

// failed: the call failed, or answered nothing. lost: a post agent's answer dropped tokens of its 보호 패턴.
type AgentFailure =
  | RouteFailure
  | { kind: 'profile-missing'; own: boolean }
  | { kind: 'tokenizer' }
  | RanAway
  | ProtectInvalid
  | { kind: 'stopped' }
  | { kind: 'failed'; receipt: Receipt }
  | { kind: 'lost'; receipt: Receipt; count: number }
  | { kind: 'unsaved'; failure: ApiFailure };
// name: the agent's, which the failure is told by.
export type AgentFailed = { name: string; failure: Exclude<AgentFailure, { kind: 'stopped' }> };

type Deps = Pick<Session, 'store' | 'tokens' | 'credentials' | 'log'>;

// One call of one agent, and what it answered past its memory block. text: a post agent's input, absent for a pre
// agent.
async function call(session: Deps, chat: string, stored: Chat, { id, value: prompt }: Agent, scope: ChatScope, index: number, memory: string, text: string | undefined, signal: AbortSignal, retrying: () => void): Promise<{ run: AgentRun; text: string } | AgentFailure> {
  const { store } = session;
  const writer = taskWriter(store, stored, prompt.model);
  if ('kind' in writer) return writer;
  const lane = { asker: text === undefined ? ('agent' as const) : ('polish' as const), chat };
  const assembled = await evaluatingTask(store.evaluation.agent(lane, { scope, prompt, index, ...(text !== undefined && { text }), memory, seed: crypto.randomUUID() }, signal));
  if ('kind' in assembled) return assembled;
  const answer = await pageAnswer(session, writer, 'agent', chat, assembled.messages, signal, retrying);
  if ('receipt' in answer) session.log.attach(chat, answer.receipt.id, { agent: { name: prompt.name, stage: prompt.stage, sent: { messages: assembled.messages, parts: assembled.parts } } });
  if ('kind' in answer) return answer;
  const { receipt } = answer;
  await keepRow(store, 'agent', receipt, Date.now(), chatPlace(store, chat));
  const parsed = keepsMemory(prompt) ? parseAgentAnswer(answer.text) : { text: answer.text.trim(), memory: null };
  const restored = restore(parsed.text, assembled.spans);
  if (restored.missing) return { kind: 'lost', receipt, count: restored.missing };
  const made = restored.text.trim();
  if (!made) return { kind: 'failed', receipt };
  return { run: { agent: id, name: prompt.name, stage: prompt.stage, receipt, ...(text === undefined && { note: made }), ...(parsed.memory !== null && { memory: parsed.memory }) }, text: made };
}

// Run pre agents concurrently; reuse notes from retry/regeneration versions newest first (user, 2026-10-15).
// Any failure fails the turn (user, 2026-10-21). Keep the last nonempty running names until the next reply step.
export async function preAgents(session: Deps, chat: string, stored: Chat, scope: ChatScope, messages: readonly Message[], again: readonly Message['versions'][number][], signal: AbortSignal, running: (now: Omit<Extract<Preparing, { step: 'agents' }>, 'step'>) => void): Promise<{ runs: AgentRun[]; notes: string } | AgentFailed | { kind: 'stopped' }> {
  const { pre } = agentsOf(session.store, stored);
  if (pre.length === 0 || scope.messages.length === 0) return { runs: [], notes: '' };
  const earlier = again.flatMap((version) => version.receipt?.agents ?? []);
  const kept = pre.map((agent) => earlier.find((run) => run.agent === agent.id && run.stage === 'pre' && run.note !== undefined));
  const out = new Set(pre.filter((_, at) => !kept[at]));
  const resent = new Set<Agent>();
  const names = (agents: Set<Agent>) => pre.filter((agent) => agents.has(agent) && out.has(agent)).map(({ value }) => value.name);
  const told = () => out.size > 0 && running({ running: names(out), retrying: names(resent), total: pre.length });
  told();
  const ran = await Promise.all(
    pre.map(async (agent, at): Promise<AgentRun | AgentFailed | { kind: 'stopped' }> => {
      const reused = kept[at];
      if (reused) return { ...reused, name: agent.value.name, reused: true };
      const made = await call(session, chat, stored, agent, scope, scope.messages.length - 1, memoryOf(messages, agent.id), undefined, signal, () => {
        resent.add(agent);
        told();
      }).finally(() => {
        out.delete(agent);
        told();
      });
      if (!('kind' in made)) return made.run;
      return made.kind === 'stopped' ? made : { name: agent.value.name, failure: made };
    }),
  );
  const failed = ran.find((each) => 'kind' in each || 'failure' in each);
  if (failed) return failed as AgentFailed | { kind: 'stopped' };
  const runs = ran as AgentRun[];
  return { runs, notes: agentNotes(runs.map(({ name, note }) => ({ name, note: note! }))) };
}

// The post agent at work on a reply: its name and place among them, from 1, and whether its call is sent again.
export type PolishStep = { name: string; at: number; total: number; retrying?: true };

// By the reply polished: the agent at work while they run, else why the last run stopped short, kept for the session.
type Polish = { chat: string; message: string } & ({ step: PolishStep; failure?: never } | { failure: AgentFailed; step?: never });
export type Polishing = ReadonlyMap<string, Polish>;

// Run post agents sequentially on the preceding output. Save as a replacement version retaining raw text
// and calls completed before failure (design §6.16; user, 2026-10-21).
export class Polisher {
  private closed = false;
  private readonly state = new KeyedSnapshot<Polish>();
  private readonly aborts = new Set<AbortController>();

  constructor(private readonly deps: Deps) {}

  readonly subscribe = this.state.subscribe;

  readonly snapshot = this.state.snapshot;

  // reply: the version Talk saved, which the bot's onOutput may have edited since, or the one shown for 다시 다듬기.
  // Resolves once the edit is saved or nothing is, so what reads the reply after (응답 번역, 삽화, 마스코트) reads the
  // edited one. Its chat must stay loaded until this returns (session).
  async polish(chat: string, message: string, reply: string): Promise<void> {
    if (this.closed || this.state.snapshot().get(reply)?.step) return;
    const { store } = this.deps;
    const stored = live(store.get('chat', chat));
    if (!stored || agentsOf(store, stored.value).post.length === 0) return;
    const abort = new AbortController();
    this.aborts.add(abort);
    try {
      const failure = await this.run(chat, stored.value, message, reply, abort.signal, (step) => this.state.put(reply, { chat, message, step }));
      this.state.put(reply, failure ? { chat, message, failure } : null);
    } catch (error) {
      this.state.put(reply, null);
      throw error;
    } finally {
      this.aborts.delete(abort);
    }
  }

  close() {
    this.closed = true;
    for (const abort of this.aborts) abort.abort();
  }

  private async run(chat: string, stored: Chat, id: string, reply: string, signal: AbortSignal, working: (step: PolishStep) => void): Promise<AgentFailed | null> {
    const { store } = this.deps;
    const standing = () => {
      const messages = store.foldedChat(chat).messages;
      const index = messages.findIndex((message) => message.id === id);
      const version = index === -1 ? null : shown(messages[index]!);
      return version && (version.id === reply || version.earlier?.includes(reply)) ? { messages, index, version } : null;
    };
    const start = standing();
    // Again on a polished reply, they work from the text as written, and their calls before stand no more.
    const written = start && (start.version.raw ?? start.version.text);
    if (!start || !written?.trim()) return null;
    const { messages, index } = start;
    const scope = scopeOf({ store }, chat, stored, messages.slice(0, index + 1));
    const runs: AgentRun[] = [];
    let text = written;
    let failed: AgentFailed | null = null;
    const { post } = agentsOf(store, stored);
    for (const [at, agent] of post.entries()) {
      const step = { name: agent.value.name, at: at + 1, total: post.length };
      working(step);
      const made = await call(this.deps, chat, stored, agent, scope, index, memoryOf(messages.slice(0, index), agent.id), text, signal, () => working({ ...step, retrying: true }));
      if ('kind' in made) {
        if (made.kind !== 'stopped') failed = { name: agent.value.name, failure: made };
        break;
      }
      const { place } = agent.value;
      text = place === undefined ? made.text : place === 'before' ? `${made.text}\n\n${text}` : `${text}\n\n${made.text}`;
      runs.push(made.run);
    }
    // The user may have edited, switched or deleted it meanwhile: the edit stands only on the version it was made from.
    const now = standing();
    if (runs.length === 0 || !now || now.version.id !== start.version.id) return failed;
    const saved = await appendPolished(store, chat, now.messages[now.index]!, text, runs);
    return saved.ok ? failed : (failed ?? { name: runs.at(-1)!.name, failure: { kind: 'unsaved', failure: saved } });
  }
}
