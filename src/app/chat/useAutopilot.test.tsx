import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Message, Receipt } from '../../model/chat';
import type { TurnFailure } from '../../runtime/chat/turn';
import { ScopeUnavailable } from '../../runtime/store/chat-scope';
import { probeRoot } from '../ui/probe';
import type { OpenChat } from './useChat';
import { useAutopilot } from './useAutopilot';

let messages: Message[] | null;
const leave = vi.fn();
const subscribe = vi.fn(() => leave);
function foldedChat() {
  if (!messages) throw new ScopeUnavailable('chat');
  return { messages };
}
vi.mock('../session', () => ({ useSession: () => ({ store: { foldedChat, subscribe }, talk: { snapshot: () => null, subscribe } }) }));
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it.each(['done', 'offline', 'continuing'])('ends a run without reading the chat after leaving it (%s)', async (outcome) => {
  messages = [];
  let finish!: (value: TurnFailure | null) => void;
  const say = vi.fn(() => new Promise<TurnFailure | null>((resolve) => { finish = resolve; }));
  const chat = { id: 'chat', busy: false, actions: { say }, sendNotes: {}, messages: [] } as unknown as OpenChat;
  let pilot!: ReturnType<typeof useAutopilot>;
  function Probe() {
    pilot = useAutopilot(chat);
    return null;
  }
  const root = probeRoot();
  let sent!: Promise<void>;
  try {
    await act(() => root.render(<Probe />));
    await act(() => pilot.write('one\ntwo'));
    await act(() => { sent = pilot.start(); });
    if (outcome === 'continuing') {
      const receipt = { state: 'cut', cut: 'length' } as Receipt;
      messages = [{ id: 'r', role: 'assistant', at: 0, selected: 0, versions: [{ id: 'r', seed: 'r', text: 'More', edited: false, at: 0, receipt }] }];
      await act(async () => finish(null));
      expect(subscribe).toHaveBeenCalledTimes(2);
    }
  } finally {
    messages = null;
    await act(() => root.unmount());
  }
  if (outcome === 'continuing') expect(leave).toHaveBeenCalledTimes(2);
  else finish(outcome === 'done' ? null : { kind: 'unpulled', failure: { ok: false, error: 'offline' } });
  await expect(sent).resolves.toBeUndefined();
  expect(say).toHaveBeenCalledOnce();
});
