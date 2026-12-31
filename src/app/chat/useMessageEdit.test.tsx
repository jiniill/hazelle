import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { Drafts } from '../../runtime/device/drafts';
import type { Shown } from '../../runtime/chat/talk';
import { deleteMessage, editShown } from '../../runtime/chat/message-acts';
import { probeRoot } from '../ui/probe';
import { useMessageEdit } from './useMessageEdit';

vi.mock('../../runtime/chat/message-acts', () => ({ deleteMessage: vi.fn(), deleteMessages: vi.fn(async () => ({ ok: true })), editShown: vi.fn(async () => ({ ok: true })) }));
const drafts = new Drafts();
vi.mock('../session', () => ({ useSession: () => ({ drafts }) }));
const undoable = vi.fn();
vi.mock('../toast', () => ({ useToast: () => ({ failed: vi.fn(), settled: vi.fn(), undoable }) }));

afterEach(async () => {
  await drafts.close();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const message = (id: string): Shown => ({ id, role: 'user', at: 1, selected: 0, live: null, versions: [{ id: `${id}:v`, seed: id, text: id, at: 1, receipt: null, edited: false }] });

const reply: Shown = { ...message('reply'), versions: [{ id: 'v', seed: 'v', text: 'a\nb', at: 1, receipt: null, edited: false, translation: { text: '가\n나\n다', receipt: null, at: 1 } }] };
const part = { from: 1, to: 1, side: 'translation' as const, shown: { from: 1, to: 1 } };

function editor() {
  const root = probeRoot();
  const edited = vi.fn();
  let edit: ReturnType<typeof useMessageEdit>;
  function Probe({ messages }: { messages: Shown[] }) {
    edit = useMessageEdit('chat', messages, () => {}, edited);
    return null;
  }
  return {
    render: (...messages: Shown[]) => act(() => root.render(messages.length ? <Probe messages={messages} /> : null)),
    close: () => act(() => root.unmount()),
    get editing() { return edit.editing; },
    get actions() { return edit.actions; },
    get focusRequests() { return edit.focusRequests; },
    edited,
  };
}

it('resumes both sides after closing the box and leaving the chat, and clears the draft on cancel or save', async () => {
  const view = editor();
  drafts.set('chat', 'composer');
  const open = () => act(() => view.actions.edit(reply, null));
  try {
    await view.render(reply);
    await open();
    await act(() => view.actions.changeEdit({ text: 'one\ntwo' }));
    await act(() => view.actions.changeEdit({ translation: '' }));
    await act(() => view.actions.closeEdit());
    expect(view.editing).toBeNull();
    await open();
    expect(view.editing).toMatchObject({ text: 'one\ntwo', translation: '' });
    await act(() => view.actions.changeEdit({ translation: '바꿈' }));
    await view.render();
    await view.render(reply);
    await open();
    expect(view.editing).toMatchObject({ text: 'one\ntwo', translation: '바꿈' });
    await act(() => view.actions.cancelEdit());
    await open();
    expect(view.editing).toMatchObject({ text: 'a\nb', translation: '가\n나\n다' });
    await act(() => view.actions.changeEdit({ text: 'saved' }));
    await act(() => view.actions.saveEdit(reply, false));
    expect(vi.mocked(editShown).mock.calls[0]!.slice(3, 5)).toEqual(['saved', '가\n나\n다']);
    await open();
    expect(view.editing?.text).toBe('a\nb');
    expect(drafts.text('chat')).toBe('composer');
  } finally {
    await view.close();
  }
});

it('reopens a draft after a failed edit save', async () => {
  const view = editor();
  vi.mocked(editShown).mockResolvedValueOnce({ ok: false, error: 'storage-full' });
  try {
    await view.render(reply);
    await act(() => view.actions.edit(reply, null));
    await act(() => view.actions.changeEdit({ text: 'keep me' }));
    await act(() => view.actions.saveEdit(reply, false));
    await act(() => view.actions.edit(reply, null));
    expect(view.editing?.text).toBe('keep me');
  } finally {
    await view.close();
  }
});

it('keeps newer typing under the same key when a save finishes', async () => {
  const view = editor();
  let saved!: () => void;
  vi.mocked(editShown).mockImplementationOnce(() => new Promise((resolve) => { saved = () => resolve({ ok: true, data: null }); }));
  try {
    await view.render(reply);
    await act(() => view.actions.edit(reply, part));
    await act(() => view.actions.changePart('first'));
    await act(() => view.actions.saveEdit(reply, false));
    await act(() => view.actions.edit(reply, part));
    expect(view.editing?.part?.value).toBe('first');
    await act(() => view.actions.changePart('second'));
    await act(async () => saved());
    expect(view.editing?.part?.value).toBe('second');
  } finally {
    await view.close();
  }
});

it('keeps separate drafts when switching versions and cancelling the other edit', async () => {
  const view = editor();
  const other = { ...reply, selected: 1, versions: [...reply.versions, { ...reply.versions[0]!, id: 'other' }] };
  const open = async (message: Shown) => {
    await view.render(message);
    await act(() => view.actions.edit(message, null));
  };
  try {
    await open(reply);
    await act(() => view.actions.changeEdit({ text: 'first' }));
    await open(other);
    await act(() => view.actions.changeEdit({ text: 'second' }));
    await open(reply);
    expect(view.editing?.text).toBe('first');
    await act(() => view.actions.cancelEdit());
    await open(other);
    expect(view.editing?.text).toBe('second');
  } finally {
    await view.close();
  }
});

it('keeps a typed or emptied part on the same source lines and uses their current display position', async () => {
  const view = editor();
  try {
    await view.render(reply);
    await act(() => view.actions.edit(reply, part, { before: '', key: '첫' }));
    await act(() => view.actions.closeEdit());
    const moved = { ...part, shown: { from: 2, to: 2 } };
    await act(() => view.actions.edit(reply, moved));
    expect(view.editing?.part).toEqual({ ...moved, value: '첫나' });
    await act(() => view.actions.changePart(''));
    await view.render();
    await view.render(reply);
    await act(() => view.actions.edit(reply, part));
    expect(view.editing?.part?.value).toBe('');
    await act(() => view.actions.saveEdit(reply, false));
    expect(vi.mocked(editShown).mock.calls[0]!.slice(3, 5)).toEqual(['a\nb', '가\n다']);
    await act(() => view.actions.edit(reply, part));
    expect(view.editing?.part?.value).toBe('나');
  } finally {
    await view.close();
  }
});

it('drops a stale edit when another version, edit or translation arrives', async () => {
  const view = editor();
  const original = reply.versions[0]!;
  const other = { ...original, id: 'new', text: 'new' };
  try {
    for (const changed of [
      { ...reply, versions: [original, other], selected: 1 },
      { ...reply, versions: [other] },
      { ...reply, versions: [{ ...original, translation: { ...original.translation!, at: 2, text: '다시' } }] },
    ]) {
      await view.render(reply);
      await act(() => view.actions.edit(reply, null));
      await act(() => view.actions.changeEdit({ text: 'old' }));
      await view.render(changed);
      expect(view.editing).toBeNull();
      await act(() => view.actions.edit(changed, null));
      const current = changed.versions[changed.selected]!;
      expect(view.editing).toMatchObject({ text: current.text, translation: current.translation?.text });
    }
  } finally {
    await view.close();
  }
});

it('ends an edit whose message left the chat from elsewhere', async () => {
  const view = editor();
  const [kept, gone] = [message('kept'), message('gone')];
  try {
    await view.render(kept, gone);
    await act(() => view.actions.edit(gone, null));
    expect(view.editing?.id).toBe('gone');
    await view.render(kept);
    expect(view.editing).toBeNull();
  } finally {
    await view.close();
  }
});

it('removes a part as an edit of its own side without clearing another open draft', async () => {
  const view = editor();
  const other = message('other');
  vi.stubGlobal('crypto', { randomUUID: () => 'next' });
  try {
    await view.render(other, reply);
    await act(() => view.actions.edit(other, null));
    await act(() => view.actions.changeEdit({ text: 'keep me' }));
    await act(() => view.actions.removePart(reply, part));
    expect(vi.mocked(editShown).mock.calls).toEqual([[{ drafts }, 'chat', reply, 'a\nb', '가\n다', 'next']]);
    expect(view.edited).toHaveBeenCalledWith('v', 'next');
    await act(() => view.actions.edit(other, null));
    expect(view.editing?.text).toBe('keep me');
  } finally {
    await view.close();
  }
});

it('names what the delete removed and offers the undo paired with that write', async () => {
  const view = editor();
  try {
    await view.render(reply);
    for (const version of [true, false]) {
      const undo = vi.fn();
      vi.mocked(deleteMessage).mockReturnValueOnce({ version, saved: Promise.resolve({ ok: true, data: null }), undo });
      await act(async () => view.actions.remove(reply));
      expect(undoable).toHaveBeenLastCalledWith(version ? '이 버전을 삭제했어요.' : '메시지를 삭제했어요.', expect.any(Function));
      const before = view.focusRequests;
      await act(() => undoable.mock.lastCall![1]());
      expect(undo).toHaveBeenCalledOnce();
      expect(view.focusRequests).toBe(before + 1);
    }
  } finally {
    await view.close();
  }
});

it('signals a local deletion once what was deleted leaves the display: a message, a version, a run through the end', async () => {
  const view = editor();
  const [first, last] = [message('first'), message('last')];
  const redone: Shown = { ...last, selected: 1, versions: [...last.versions, { ...last.versions[0]!, id: 'last:w' }] };
  const removing = () => vi.mocked(deleteMessage).mockReturnValueOnce({ version: false, saved: Promise.resolve({ ok: true, data: null }), undo: vi.fn() });
  try {
    await view.render(first, redone);
    removing();
    await act(async () => view.actions.remove(redone));
    expect(view.focusRequests).toBe(0);
    await view.render(first, last);
    expect(view.focusRequests).toBe(1);
    removing();
    await act(async () => view.actions.remove(last));
    await view.render(first);
    expect(view.focusRequests).toBe(2);
    await act(async () => view.actions.removeFrom(first));
    await view.render(message('other'));
    expect(view.focusRequests).toBe(3);
    await view.render(first);
    await view.render(message('other'));
    expect(view.focusRequests).toBe(3);
  } finally {
    await view.close();
  }
});
