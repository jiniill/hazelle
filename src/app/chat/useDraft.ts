import { useSyncExternalStore } from 'react';
import { useSession } from '../session';

export function useDraft(key: string | null) {
  const { drafts } = useSession();
  const text = useSyncExternalStore(drafts.subscribe, () => key === null ? '' : drafts.text(key));
  return { text, set: (next: string) => { if (key !== null) drafts.set(key, next); } };
}

// The open threads the draft's send asks its reply to take up (다음 응답에서 다루기), by id, and the way to pick one.
export function useTakenUp(key: string) {
  const { drafts } = useSession();
  const threads = useSyncExternalStore(drafts.subscribe, () => drafts.threads(key));
  return { threads, take: (thread: string, on: boolean) => drafts.direct(key, thread, on) };
}
