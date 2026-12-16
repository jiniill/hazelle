import type { ChatMessage } from '../../connectors/types';
import type { TranslationPrompt } from '../../engine/pipeline';
import { restore } from '../../engine/protect';
import type { ChatScope } from '../../engine/render';
import { live } from '../../model/library';
import type { ToolUnit } from '../../model/tool';
import type { Reply } from '../models/generate';
import type { ObjectStore } from '../store/store';
import { until } from './binding';
import type { ScriptExecution } from './execution';

type Result = { answer: Reply; text: string };
type Send = (messages: ChatMessage[]) => Promise<Result>;

const SOURCE = '# Source\n';
const plain = ({ role, content, cache }: Hazelle.ModelMessage): Hazelle.ModelMessage => ({ role, content, ...(cache && { cache }) });
const whole = (text: string, spans: string[]) => text.trim() && (!spans.length || !restore(text, spans).missing);

// Risu pairers find a heading in the source message. Lend it to them only for the plain source slot. A heading
// the user put in a prompt, including one in a note or in history, belongs to the model too.
function forReplacers({ messages, source, sourceAt }: TranslationPrompt) {
  const mark = sourceAt >= 0 && !source.startsWith(SOURCE) && !messages.some(({ content }) => content.startsWith(SOURCE));
  const shown = messages.map(plain);
  if (mark) shown[sourceAt]!.content = SOURCE + source;
  return {
    shown,
    sent: (edited: Hazelle.ModelMessage[]) => {
      if (!mark) return edited;
      const at = edited.findIndex(({ content }) => content.startsWith(SOURCE));
      return edited.map((message, i) => i === at ? { ...message, content: message.content.slice(SOURCE.length) } : message);
    },
  };
}

// Risu's beforeRequest and afterRequest carry no correlation id. Some plugins queue their sources inside the
// frame shared by every chat. Reserve just the participating plugins for one round trip, never the chat's turn.
export class ScriptTranslations {
  private readonly tails = new Map<string, Promise<void>>();

  constructor(private readonly store: ObjectStore, private readonly execution: ScriptExecution, private readonly closing: AbortSignal) {}

  async run(chat: string, scope: ChatScope, prompt: TranslationPrompt, signal: AbortSignal, send: Send): Promise<Result | null> {
    const stored = live(this.store.get('chat', chat));
    const units = stored ? this.execution.listening(stored.value, 'translating').filter(({ module, tool }) =>
      tool.manifest.risu?.replacers && live(this.store.get('module', module))?.value.editsTranslations === true) : [];
    if (!units.length) return send(prompt.messages);
    const stop = AbortSignal.any([this.closing, signal]);
    if (stop.aborted) return null;
    const ready = Promise.all(units.map(({ module }) => this.tails.get(module)));
    const task = ready.then(() => stop.aborted ? null : this.pair(chat, units, scope, prompt, stop, send));
    const release = () => {
      for (const { module } of units) if (this.tails.get(module) === tail) this.tails.delete(module);
    };
    const tail = task.then(release, release);
    for (const { module } of units) this.tails.set(module, tail);
    // A cancelled waiter returns at once. Its place in the queue still depends on its predecessors.
    try { return await until(task, stop); } catch (error) {
      if (stop.aborted) return null;
      throw error;
    }
  }

  private async pair(chat: string, units: ToolUnit[], scope: ChatScope, prompt: TranslationPrompt, signal: AbortSignal, send: Send) {
    const pair = crypto.randomUUID();
    const step = { scope: () => scope, quiet: true, signal } as const;
    const { spans } = prompt;
    const { shown, sent } = forReplacers(prompt);
    const before = await this.execution.chained(chat, units, shown, {
      ...step,
      event: (messages) => ({ kind: 'translating', pair, messages }),
      answer: (value) => {
        const messages = (value as Hazelle.ModelMessage[]).map(plain);
        return whole(messages.map(({ content }) => content).join('\n'), spans) ? messages : new Error('Translation request is empty or lost protected text');
      },
    });
    if (signal.aborted) return null;
    const result = await send(sent(before.value));
    const { answer, text } = result;
    // Never let the source a pairer adds hide a missing token in the actual translation.
    if (signal.aborted || answer.state === 'failed' || answer.cut === 'stopped' || !whole(text, spans)) return result;
    const after = await this.execution.chained(chat, units, text, {
      ...step,
      event: (text) => ({ kind: 'translated', pair, text }),
      answer: (value) => typeof value === 'string' && whole(value, spans) ? value : new Error('Translation result is empty or lost protected text'),
    });
    return { answer, text: after.value };
  }
}
