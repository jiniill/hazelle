import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { live } from '../../model/library';
import { unreadReplies, UnreadReplies } from '../common/unreadReplies';
import { useShortcut } from '../shortcuts';
import { aliased } from '../common/alias';
import { readPersisted, storedStrings, writePersisted } from '../common/usePersisted';
import { NO_CHARACTER, SEE } from '../common/words';
import { useDisplay } from '../display';
import { useSession } from '../session';
import { useToast } from '../toast';
import { navigate, useRoute } from './router';

export function Arrivals({ accountId, children }: { accountId: string; children: ReactNode }) {
  const { cues, store, read } = useSession();
  const { arrivalToast } = useDisplay().display;
  const toast = useToast();
  const route = useRoute();
  const open = route.kind === 'chat' ? route.id : null;
  const key = `risu-alpha:unread-replies:${accountId}`;
  const load = () => new Set(readPersisted(key, storedStrings, []));
  const [unread, setUnread] = useState<ReadonlyMap<string, string | null>>(new Map());
  const pending = useRef(new Set<string>());
  const replies = useMemo(() => unreadReplies(unread), [unread]);
  useShortcut('nextReply', (event) => {
    if (event?.repeat) return;
    for (const id of unread.keys()) {
      if (id !== open) return navigate({ kind: 'chat', id });
    }
    return false;
  });

  // A storage event can precede this tab's first sync of a new chat. Only a known deletion or a successful open
  // removes its mark. Until the chat and character arrive, it has no row to mark in this tab.
  const refresh = useEffectEvent((arrived?: string) => {
    const ids = pending.current;
    const before = ids.size;
    if (arrived) ids.add(arrived);
    const shown = new Map<string, string | null>();
    for (const id of ids) {
      const chat = store.get('chat', id);
      if (!chat) continue;
      const owner = chat.value.character;
      const character = owner === null ? null : store.get('character', owner);
      const seen = id === open && !document.hidden && store.scopeState(id) === 'loaded';
      if (seen || !live(chat) || (character && !live(character))) ids.delete(id);
      else if (owner === null || character) shown.set(id, owner);
    }
    if (ids.size !== before || arrived) writePersisted(key, [...ids]);
    setUnread((last) => {
      if (last.size !== shown.size) return shown;
      const previous = last.keys();
      for (const [id, owner] of shown) if (previous.next().value !== id || last.get(id) !== owner) return shown;
      return last;
    });
  });

  useEffect(() => {
    const sync = (event?: StorageEvent) => {
      if (event && event.key !== key && event.key !== null) return;
      pending.current = load();
      refresh();
    };
    sync();
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  useEffect(() => {
    const check = () => {
      if (pending.current.size) refresh();
    };
    check();
    document.addEventListener('visibilitychange', check);
    const stop = store.subscribe((changes) => {
      if (pending.current.size && changes.some(({ kind }) => kind === 'character' || kind === 'chat' || kind === 'scope')) check();
    });
    return () => {
      stop();
      document.removeEventListener('visibilitychange', check);
    };
  }, [store, open]);

  useEffect(() => cues.subscribe((moment, chat) => {
    if (chat === open || (moment !== 'reply-ready' && moment !== 'reply-failed')) return;
    const stored = live(store.get('chat', chat));
    if (!stored) return;
    const character = stored.value.character === null ? null : live(store.get('character', stored.value.character));
    if (stored.value.character !== null && !character) return;
    if (moment === 'reply-ready') {
      refresh(chat);
      if (!arrivalToast) return;
    }
    const name = character ? aliased(character.value.card.name, character.value.alias) : read.summary(chat).snapshot()?.title ?? NO_CHARACTER;
    const action = { label: SEE, onClick: () => navigate({ kind: 'chat', id: chat }) };
    if (moment === 'reply-ready') toast.show(`'${name}' 응답이 도착했어요`, { action });
    else toast.error(`'${name}' 응답을 받지 못했어요`, { action, rank: 'must' });
  }), [cues, open, arrivalToast, key]);
  return <UnreadReplies value={replies}>{children}</UnreadReplies>;
}
