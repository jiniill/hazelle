import { Link2 } from 'lucide-react';
import { selfHost } from '../../runtime/installation';
import { ACCOUNT_ONLY, SHARE } from '../common/words';
import { useAccount } from '../session';
import { navigate } from '../shell/router';
import { MenuItem } from '../ui';

// 게시 in a plugin's ⋯, as 링크로 공유 is in a character's: a link lives on the server, which holds nothing of a
// guest's, and a self-host has none.
export function PublishItem({ module }: { module: string }) {
  const { guest } = useAccount();
  if (selfHost()) return null;
  return <MenuItem icon={Link2} label={SHARE.publish} description={guest ? ACCOUNT_ONLY : undefined} disabled={Boolean(guest)} onClick={() => navigate({ kind: 'plugin-publish', id: module })} />;
}
