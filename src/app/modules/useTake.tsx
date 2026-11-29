import { useState } from 'react';
import type { ListedPlugin } from '../../contracts/plugins';
import type { ApiFailure } from '../../runtime/api';
import { openListed } from '../../runtime/tools/market';
import { ACTS } from '../common/acts';
import { describeFailure } from '../common/failure';
import { inBin, TakeDialog, type Taking } from '../common/TakeDialog';
import { MARKET, SHARE, TOOL_IN_BIN } from '../common/words';
import { useStore } from '../session';
import { navigate } from '../shell/router';
import { useToast } from '../toast';
import { Button, Tag } from '../ui';
import { useTaken } from './useUpdates';

// Why a listed plugin did not open, where the shelf's own refusals read otherwise than a request's.
export function listedFailure(failure: ApiFailure): string {
  if (failure.error === 'not-author') return MARKET.notAuthor;
  if (failure.error === 'unreadable') return SHARE.unreadable;
  return failure.error === 'not-found' ? SHARE.goneNote : describeFailure(failure);
}

// 받기 from the shelf, without leaving it: the plugin opened, then asked about as a link's is.
export function useTake() {
  const store = useStore();
  const toast = useToast();
  const [taking, setTaking] = useState<Taking | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const begin = (asked: Taking) => (inBin(store, asked.tool) ? toast.error(TOOL_IN_BIN) : setTaking(asked));
  return {
    // The card whose plugin is being opened.
    opening,
    begin,
    listed: async (plugin: Pick<ListedPlugin, 'id' | 'key' | 'author'>) => {
      setOpening(plugin.id);
      const open = await openListed(plugin);
      setOpening(null);
      if (!open.ok) return toast.error(listedFailure(open));
      begin({ share: plugin.id, key: plugin.key, tool: open.data.opened.tool, version: open.data.version });
    },
    dialog: taking && <TakeDialog taking={taking} onTaken={() => setTaking(null)} onClose={() => setTaking(null)} />,
  };
}

// What a listed plugin offers the account looking at it: 받기, 업데이트 on the plugin's own page where its update is
// asked, or that it is held already. card: on a shelf's card, where a held one only says so.
export function TakeAct({ share, version, card = false, busy = false, onTake }: { share: string; version: number; card?: boolean; busy?: boolean; onTake: () => void }) {
  const held = useTaken().find((tool) => tool.value.source!.share === share);
  const size = card ? 'sm' : 'lg';
  if (!held) {
    return (
      <Button variant={card ? 'secondary' : 'primary'} size={size} busy={busy} onClick={onTake}>
        {SHARE.take}
      </Button>
    );
  }
  const open = () => navigate({ kind: 'plugin', id: held.parent! });
  if (held.value.source!.version < version) {
    return (
      <Button size={size} icon={ACTS.update.icon} onClick={open}>
        {ACTS.update.label}
      </Button>
    );
  }
  if (card) return <Tag tone="success">{MARKET.installed}</Tag>;
  return (
    <Button variant="secondary" onClick={open}>
      {MARKET.open}
    </Button>
  );
}
