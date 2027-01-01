import { useState } from 'react';
import { useLorePage } from '../common/LoreEditor';
import { CHAT_LORE } from '../common/words';
import { useStored } from '../session';
import { SidePanel } from '../ui';

export function ChatLore({ id, onClose }: { id: string; onClose: () => void }) {
  const stored = useStored('chat', id);
  const [open, onOpen] = useState<string | null>(null);
  const { head, body } = useLorePage({ owner: { kind: 'chat', id }, folders: stored?.value.loreFolders ?? [], drill: true, open, onOpen });
  return (
    <SidePanel title={CHAT_LORE} nav={head} page={head ? open! : undefined} onClose={onClose}>
      {body}
    </SidePanel>
  );
}
