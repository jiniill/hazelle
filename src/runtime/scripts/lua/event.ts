import type { Event, Host, Outcome, ScriptUnit } from '../../../engine/script-api';
import type { HookTrace, Lua, RunLane } from '../../../engine/lua/run';
import { renderChat, type ChatScope, type Replay } from '../../../engine/render';
import { luaSnapshot, luaStanding } from './snapshot';

// tool: what a tool's run did to its own data for the chat, and to its badges by message index (runtime/tools/store
// saveToolChat); Lua has neither. trace: Lua's hook log; a tool's run has none.
export type ScriptOutcome = Omit<Outcome, 'edits'> & { edits: (Outcome['edits'][number] & { wrote: [string, string][] })[]; tool?: { data: [string, Hazelle.Json | undefined][]; badges: { index: number; text: string | null }[] }; trace?: HookTrace };

// The chat replayed as a run reads it, but for the scope's pending, which runEvent sets on top: renderChat sets pending
// after every message, so the two read as one replay with it.
// Made the first time it is asked for, which is once a script runs on the chat.
export function replayChat(scope: ChatScope) {
  let made: Replay | null = null;
  return (timing?: (ms: number | null) => void) => {
    if (made) return made;
    timing?.(null);
    const start = performance.now();
    made = renderChat('replay', { ...scope, pending: [] });
    timing?.(performance.now() - start);
    return made;
  };
}

export async function runEvent(machine: Lua, owner: string, triggers: ScriptUnit[], scope: ChatScope, event: Event, host: Host, lane: RunLane, signal?: AbortSignal, replay = replayChat(scope)): Promise<ScriptOutcome> {
  const snapshot = () => {
    const { staged, variables: replayed } = replay();
    const variables = new Map(replayed);
    for (const [name, value] of scope.pending ?? []) variables.set(name, value);
    return luaSnapshot(scope, luaStanding(scope), staged, [...variables]);
  };
  const outcome = await machine.run(owner, triggers, snapshot, event, host, lane, signal);
  const greeting = scope.greeting === null ? 0 : 1;
  return { ...outcome, edits: outcome.edits.map(edit => ({ ...edit, wrote: replay().wrote[edit.index + greeting]! })) };
}
