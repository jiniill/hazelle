import { createContext, useContext } from 'react';

// The first unread reply keeps a chat's place even if another reply arrives there before it is opened.
export function unreadReplies(chats: ReadonlyMap<string, string | null>) {
  const firstByCharacter = new Map<string | null, string>();
  for (const [chat, character] of chats) {
    if (!firstByCharacter.has(character)) firstByCharacter.set(character, chat);
  }
  return { chats, firstByCharacter };
}

export const UnreadReplies = createContext(unreadReplies(new Map()));
export const useUnreadReplies = () => useContext(UnreadReplies);
