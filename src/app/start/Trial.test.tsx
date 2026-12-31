import { act, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { bareModel } from '../../connectors/chat-completions';
import { openRouter } from '../../connectors/openrouter';
import type { Message, Receipt } from '../../model/chat';
import { describeFailedReply } from '../common/failure';
import { probeRoot } from '../ui/probe';
import { Trial } from './Trial';

const model = bareModel('chat');
let messages: Message[];
const subscribe = () => () => {};
const session = {
  store: { subscribe, scopeState: () => 'loaded', retainChat: () => ({ release: vi.fn() }), foldedChat: () => ({ messages }), get: () => null },
  talk: { subscribe, snapshot: () => null },
};
const start = vi.fn();
const retry = vi.fn();
vi.mock('../../runtime/account/trial', () => ({
  openTrial: async () => ({ ok: true, data: { ...session, close: vi.fn() } }),
  connectTrial: async () => ({ ok: true, id: 'key', catalog: { ok: true, models: [model] } }),
  talkableModels: () => [model], pickTrialModel: async () => ({ ok: true }),
  startTrialChat: (...args: unknown[]) => start(...args),
}));
vi.mock('../../runtime/chat/turn', () => ({ takeTurn: (...args: unknown[]) => retry(...args) }));
let pick: () => void;
let submit: () => void;
let type: (text: string) => void;
const said: string[] = [];
const alerts: { children: string; action: { label: string; onClick: () => void } }[] = [];
let onward = false;
vi.mock('../common/ModelPick', () => ({
  Connecting: () => null,
  ModelPick: ({ onPick }: { onPick: (chosen: typeof model) => void }) => { pick = () => onPick(model); return null; },
}));
vi.mock('../ui', () => ({
  ARIN_PICTURE: '',
  TalkBox: ({ children, foot, onSubmit }: { children: ReactNode; foot: ReactNode; onSubmit: (event: unknown) => void }) => {
    submit = () => onSubmit({ preventDefault() {} });
    alerts.length = said.length = 0;
    onward = false;
    return <>{children}{foot}</>;
  },
  Said: ({ children }: { children: string }) => { said.push(children); return null; },
  SendRow: ({ children }: { children: ReactNode }) => children,
  Row: ({ children }: { children: ReactNode }) => children,
  TextField: ({ onChange }: { onChange: typeof type }) => { type = onChange; return null; },
  Button: ({ children }: { children: string }) => { if (children === '앱에서 대화 이어 가기') onward = true; return null; },
  Callout: (props: typeof alerts[number]) => { alerts.push(props); return null; },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const reply = (text: string, receipt: Partial<Receipt>): Message => ({
  id: 'answer', role: 'assistant', at: 1, selected: 0,
  versions: [{ id: 'version', seed: 'seed', edited: false, at: 1, text, receipt: receipt as Receipt }],
});

it.each([
  { receipt: { state: 'failed', error: { kind: 'offline' } }, text: '', reason: describeFailedReply({ kind: 'offline' }) },
  { receipt: { state: 'done' }, text: ' ', reason: describeFailedReply(null) },
  { receipt: { state: 'cut', cut: 'no-terminal' }, text: 'partial', reason: '중간에 끊김' },
] as const)('reports $receipt.state without counting it, then retries the saved version', async ({ receipt, text, reason }) => {
  messages = [];
  const replied = vi.fn();
  start.mockImplementation(async () => { messages = [reply(text, receipt)]; return null; });
  retry.mockImplementation(async () => { messages = [reply('hello', { state: 'done' })]; return null; });
  const root = probeRoot();
  try {
    await act(async () => root.render(<Trial type={openRouter} secret="key" kept onStep={vi.fn()} onRefused={vi.fn()} onReplied={replied} />));
    await act(async () => pick());
    act(() => type('hi'));
    await act(async () => submit());
    expect(alerts[0]).toMatchObject({ children: reason, action: { label: '다시 시도' } });
    expect(said.slice(1)).toEqual(text.trim() ? [text] : []);
    expect(replied).not.toHaveBeenCalled();
    expect(onward).toBe(false);
    await act(async () => alerts[0]!.action.onClick());
    expect(retry).toHaveBeenCalledWith(expect.anything(), start.mock.calls[0]![1], { kind: 'retry', message: 'answer', version: 'version' });
    expect(start).toHaveBeenCalledOnce();
    expect(said.slice(1)).toEqual(['hello']);
    expect(replied).toHaveBeenCalledOnce();
    expect(onward).toBe(true);
  } finally {
    act(() => root.unmount());
  }
});
