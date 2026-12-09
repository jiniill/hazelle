import { useSyncExternalStore } from 'react';
import { draftKey } from '../../runtime/device/drafts';
import { useSession } from '../session';

// key: where the chat's unsent text is kept now, a new chat's under its character until it is saved.
export function useDraft(chat: string | null, character: string | null) {
  const { drafts } = useSession();
  const key = draftKey(chat, character);
  const text = useSyncExternalStore(drafts.subscribe, () => drafts.text(key));
  return { key, text, set: (next: string) => drafts.set(key, next) };
}

// The open threads the draft's send asks its reply to take up (다음 응답에서 다루기), by id, and the way to pick one.
export function useTakenUp(key: string) {
  const { drafts } = useSession();
  const threads = useSyncExternalStore(drafts.subscribe, () => drafts.threads(key));
  return { threads, take: (thread: string, on: boolean) => drafts.direct(key, thread, on) };
}
