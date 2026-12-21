import { createContext, createRef, useContext, useMemo, useState, type ReactNode, type RefObject } from 'react';
import type { Chat } from '../../model/chat';

export type Draft = Omit<Chat, 'title' | 'character'>;
type Opening = { openedAt: number; texts: string[]; ids: string[]; picked: string | null };
type Fresh = { id: string; character: string | null; draft: Draft; opening: RefObject<Opening | null> };
type Change = (update: (current: Draft) => Draft) => void;
const NewChat = createContext<(Fresh & { change: Change }) | null>(null);

export const useFreshChat = () => useContext(NewChat);

// A phone swaps the chat out for its settings. Keep the same greeting seed and unsaved choices until
// the first save or until the reader leaves the chat itself. null is 캐릭터 없이, undefined is no new chat.
export function NewChatProvider({ character, children }: { character: string | null | undefined; children: ReactNode }) {
  const [fresh, setFresh] = useState<Fresh | null>(null);
  if (fresh?.character !== character) {
    setFresh(character === undefined ? null : { character, id: crypto.randomUUID(), draft: { models: {} }, opening: createRef() });
  }
  const value = useMemo(() => fresh && {
    ...fresh,
    change: (update: (current: Draft) => Draft) => setFresh((current) => current?.id === fresh.id ? { ...current, draft: update(current.draft) } : current),
  }, [fresh]);
  return <NewChat value={value}>{children}</NewChat>;
}
