import { act } from 'react';
import { expect, it, vi } from 'vitest';
import type { ModelRef } from '../../connectors/assignment';
import { useChatSettings } from '../common/useChatSettings';
import { useMenuHandle, useMenuOpener } from '../ui';
import { probeRoot } from '../ui/probe';
import { ChatModel } from './ChatModel';
import type { OpenChat } from './useChat';

const update = vi.fn();
const failed = vi.fn();
let pick: (ref: ModelRef) => Promise<void>;
vi.mock('../session', () => ({ useSession: () => ({ store: { update } }), useCaptured: () => ({}) }));
vi.mock('../toast', () => ({ useToast: () => ({ failed }) }));
vi.mock('./ChatPresets', () => ({ useChatPresets: () => ({}), ChatPresetItems: () => null }));
vi.mock('../common/ModelMenu', () => ({ ModelMenu: ({ onPick }: { onPick: typeof pick }) => { pick = onPick; return null; } }));

it('retries only the opening failure after its model write succeeds, never on cancel, a chip pick or a failed write', async () => {
  const root = probeRoot();
  const retry = vi.fn();
  const ref = { connection: 'c', model: 'chosen' };
  let other: () => void;
  let chip: () => void;
  let close: () => void;
  function Probe() {
    const modelMenu = useMenuHandle();
    other = useMenuOpener(modelMenu, retry).onClick;
    chip = useMenuOpener(modelMenu).onClick;
    close = () => modelMenu.set({ open: false, from: null });
    const { chat: place, actions } = useChatSettings('chat', { title: null, character: null, models: {} }, null);
    return <ChatModel chat={{ place, actions, modelMenu, prompt: { kind: 'missing' } } as unknown as OpenChat} />;
  }
  const choose = () => act(async () => { close(); await pick(ref); });
  try {
    await act(() => root.render(<Probe />));
    await act(other!);
    await act(close!);
    expect(update).not.toHaveBeenCalled();
    await act(chip!);
    update.mockResolvedValueOnce({ ok: true });
    await choose();
    expect(retry).not.toHaveBeenCalled();
    await act(other!);
    update.mockResolvedValueOnce({ ok: false, error: 'gone' });
    await choose();
    expect(failed).toHaveBeenCalledOnce();
    expect(retry).not.toHaveBeenCalled();
    await act(other!);
    update.mockImplementationOnce(async (_kind, id, change) => {
      expect(id).toBe('chat');
      expect(change({ models: {} }).models.main).toEqual(ref);
      expect(retry).not.toHaveBeenCalled();
      return { ok: true };
    });
    await choose();
    expect(retry).toHaveBeenCalledOnce();
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
