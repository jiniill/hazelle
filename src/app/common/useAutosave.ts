import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useSaves } from '../session';
import { useToast } from '../toast';
import type { SaveStatus, Write } from './saveQueue';
import { SAVE_FAILED, SAVING } from './words';

const SAVE_STATUS: Record<SaveStatus, string> = { saving: SAVING, saved: '저장됨', failed: '저장 못 함' };

export const saveWords = (status: SaveStatus | null) => (status ? SAVE_STATUS[status] : undefined);

// One screen saving through several queues says the worst of them: a failure, else a save under way.
export const mergeStatus = (...statuses: (SaveStatus | null)[]) =>
  statuses.find((each) => each === 'failed') ?? statuses.find((each) => each === 'saving') ?? statuses.find((each) => each !== null) ?? null;

// Use the same session save key on every editor of an object; unsaved includes preceding screens' pending edits.
export function useAutosave<T extends object>(key: string, write: Write<T>) {
  return useOptionalAutosave(key, write)!;
}

export function useOptionalAutosave<T extends object>(key: string | null, write: Write<T>) {
  const toast = useToast();
  const saves = useSaves();
  // A departing key may still flush after this render. It must keep its own writer.
  const latest = useMemo(() => ({ current: write }), [key]);
  latest.current = write;
  const subscribe = useCallback((listener: () => void) => key === null ? () => {} : saves.watch(key, listener), [saves, key]);
  const view = useSyncExternalStore(subscribe, () => key === null ? null : saves.view<T>(key));
  useEffect(() => {
    if (key !== null) return () => void saves.flush(key);
  }, [saves, key]);
  if (key === null || !view) return null;

  const queue = () => saves.queue<T>(key, (patch) => latest.current(patch), (failure) => toast.failed(failure, SAVE_FAILED));
  return {
    ...view,
    words: saveWords(view.status),
    change: (patch: Partial<T>, valid?: boolean) => queue().change(patch, valid),
    save: (patch: Partial<T>) => queue().save(patch),
    flush: () => saves.flush(key),
    remove: <R extends { ok: boolean }>(task: () => Promise<R>) => queue().remove(task),
  };
}
