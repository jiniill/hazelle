import { SHARE_CONSENT, type SharedLink } from '../../contracts/shares';
import { cutShare, readShares, shareLink } from '../../runtime/export/share-link';
import { useShares, useStore } from '../session';
import { Button, Callout, Text, TextField } from '../ui';
import { ACTS } from './acts';
import { count } from './typedNumber';
import { useCopy } from './useCopy';
import { useLoaded } from './useLoaded';
import { SHARE } from './words';

// parent's one share link, a character's or a plugin's module's: the account's links as the server lists them, and the
// one this vault names for parent.
export function useShareLink(parent: string) {
  const store = useStore();
  const loaded = useLoaded(readShares);
  const own = useShares().find((share) => share.parent === parent) ?? null;
  const link = (own && loaded.data?.shares.find(({ id }) => id === own.value.share)) ?? null;
  return {
    loaded,
    own,
    link,
    consented: loaded.data?.consent === SHARE_CONSENT,
    address: own && link ? shareLink(location.origin, link.id, own.value.key) : null,
    // A link cut elsewhere still named in this account's vault is let go first; a new one takes its place.
    stale: () => (own && !link ? cutShare(store, own.value.share) : null),
    cut: () => cutShare(store, link!.id),
  };
}

export function ShareLinkFacts({ address, link }: { address: string; link: SharedLink }) {
  const copy = useCopy();
  return (
    <>
      <TextField
        label={SHARE.link}
        kind="key"
        readOnly
        value={address}
        onChange={() => {}}
        action={
          <Button variant="secondary" size="sm" icon={ACTS.copy.icon} onClick={() => copy(address)}>
            {ACTS.copy.label}
          </Button>
        }
      />
      {link.held && <Callout tone="warn">{SHARE.heldNote}</Callout>}
      {link.removed && <Callout tone="warn">{SHARE.removedNote}</Callout>}
      <Text variant="note">{`${SHARE.received} ${count(link.received)} · 버전 ${count(link.version)}`}</Text>
    </>
  );
}
