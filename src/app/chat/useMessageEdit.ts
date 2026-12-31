import { useMemo, useState } from 'react';
import { isRecord } from '../../record';
import { shown } from '../../model/chat';
import { deleteMessage, deleteMessages, editShown, undeleteMessages } from '../../runtime/chat/message-acts';
import type { ApiResult } from '../../runtime/api';
import type { Shown } from '../../runtime/chat/talk';
import { lastDraftLine } from '../../runtime/device/drafts';
import { linesOf, typeAt, withPart, type Part } from './editPart';
import { useDraft } from './useDraft';
import { useSession } from '../session';
import { useToast } from '../toast';

// A part: the lines of the side the message shows, edited where they stand; shown is where they are drawn.
export type PartAt = Part & { side: 'text' | 'translation'; shown: Part };
// caret: where the edit box starts its caret, its end when absent.
type EditPart = PartAt & { value: string; caret?: number };
export type Editing = { id: string; text: string; translation: string | null; part?: EditPart };
// A key typed over a selected part, before: the drawn text ahead of the selection in its paragraph.
export type Typed = { before: string; key: string };

type OpenEdit = { key: string; revision: number | null; initial: Editing };

function editingOf(message: Shown): Editing {
  const version = shown(message);
  return { id: message.id, text: version.text, translation: version.translation?.text ?? null };
}

const editKey = (chat: string | null, message: Shown, part?: PartAt | null) =>
  `edit:${chat}:${shown(message).id}${part ? `:${part.side}:${part.from}:${part.to}` : ''}`;

// Retranslation can change an editable field without replacing the version.
const revision = (message: Shown) => shown(message).translation?.at ?? null;

const editText = (open: OpenEdit, fields: Pick<Editing, 'text' | 'translation'> | { value: string }) => JSON.stringify({ revision: open.revision, ...fields });

function resumed({ initial, revision }: OpenEdit, line: string): Editing {
  if (!line) return initial;
  let fields: unknown;
  try {
    fields = JSON.parse(line);
  } catch {
    return initial;
  }
  if (!isRecord(fields) || fields.revision !== revision) return initial;
  if (initial.part) return typeof fields.value === 'string' ? { ...initial, part: { ...initial.part, value: fields.value } } : initial;
  const { text, translation } = fields;
  if (typeof text !== 'string' || !(translation === null || typeof translation === 'string')) return initial;
  return { ...initial, text, translation };
}

// edited: from the version edited to the one the edit makes.
export function useMessageEdit(id: string | null, messages: Shown[], regenerate: (message: Shown) => void, edited: (from: string, to: string) => void) {
  const session = useSession();
  const toast = useToast();
  // The display may still hold a removed or retried version and its focused button after the write succeeds.
  const [focus, setFocus] = useState<{ pending: string | null; count: number }>({ pending: null, count: 0 });
  const focusAfter = (message: Shown) => setFocus(({ count }) => ({ pending: shown(message).id, count }));
  const focusComposer = () => setFocus(({ count }) => ({ pending: null, count: count + 1 }));
  if (focus.pending !== null && !messages.some((message) => shown(message).id === focus.pending)) focusComposer();
  const [open, setOpen] = useState<OpenEdit | null>(null);
  const draft = useDraft(open?.key ?? null);
  const line = lastDraftLine(draft.text);
  const editing = useMemo(() => open && resumed(open, line), [open, line]);
  // An edit left open on another version could overwrite it. An edit off the line keeps the phone composer folded.
  if (open) {
    const current = messages.find((message) => message.id === open.initial.id);
    if (!current || editKey(id, current, open.initial.part) !== open.key || revision(current) !== open.revision) setOpen(null);
  }

  function edit(message: Shown, part: PartAt | null, typed?: Typed) {
    const initial = editingOf(message);
    const key = editKey(id, message, part);
    const target = { key, revision: revision(message), initial };
    if (part) initial.part = { ...part, value: linesOf(initial[part.side]!, part) };
    if (typed) {
      const value = resumed(target, lastDraftLine(session.drafts.text(key))).part!.value;
      const next = typeAt(value, typed.before, typed.key);
      initial.part!.caret = next.caret;
      session.drafts.set(key, editText(target, { value: next.value }));
    }
    setOpen(target);
  }

  function save(message: Shown, { text, translation, part }: Editing, andReply: boolean) {
    if (!id) return;
    const [nextText, nextTranslation] = !part ? [text, translation] : part.side === 'text' ? [withPart(text, part, part.value), translation] : [text, withPart(translation!, part, part.value)];
    const version = crypto.randomUUID();
    edited(shown(message).id, version);
    const saved = editShown(session, id, message, nextText, nextTranslation, version);
    toast.settled(saved);
    setOpen(null);
    const next = messages[messages.findIndex(({ id: each }) => each === message.id) + 1];
    if (andReply && next?.role === 'assistant') regenerate(next);
    return saved;
  }

  function saveEdit(message: Shown, andReply: boolean) {
    if (!open || !editing) return;
    void save(message, editing, andReply)?.then((result) => {
      if (result.ok && lastDraftLine(session.drafts.text(open.key)) === line) draft.set('');
    });
  }

  // Saved as an edit that empties the part: it takes the shown version's place, as any edit does.
  const removePart = (message: Shown, part: PartAt) => {
    void save(message, { ...editingOf(message), part: { ...part, value: '' } }, false);
  };

  async function reportRemoval(message: Shown, write: Promise<ApiResult<unknown>>) {
    const result = await write;
    if (result.ok) focusAfter(message);
    else toast.failed(result);
  }

  function offerUndo(label: string, undo: ReturnType<typeof deleteMessage>['undo']) {
    toast.undoable(label, () => {
      focusComposer();
      return undo();
    });
  }

  function remove(message: Shown) {
    if (!id) return;
    const removed = deleteMessage(session, id, message);
    void reportRemoval(message, removed.saved);
    offerUndo(removed.version ? '이 버전을 삭제했어요.' : '메시지를 삭제했어요.', removed.undo);
  }

  // The message and every one after it.
  function removeFrom(message: Shown) {
    if (!id) return;
    const from = messages.findIndex(({ id: each }) => each === message.id);
    if (from === -1) return;
    const gone = messages.slice(from);
    void reportRemoval(message, deleteMessages(session, id, gone));
    offerUndo(`메시지 ${gone.length}개를 삭제했어요.`, () => undeleteMessages(session, id, gone));
  }

  return {
    editing,
    focusRequests: focus.count,
    actions: {
      focusAfter,
      edit,
      changeEdit: (change: { text: string } | { translation: string }) => {
        if (!open || !editing) return;
        const { text, translation } = { ...editing, ...change };
        draft.set(editText(open, { text, translation }));
      },
      changePart: (value: string) => { if (open) draft.set(editText(open, { value })); },
      closeEdit: () => setOpen(null),
      cancelEdit: () => { draft.set(''); setOpen(null); },
      saveEdit,
      removePart,
      remove,
      removeFrom,
    },
  };
}
