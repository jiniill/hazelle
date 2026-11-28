import { Link2 } from 'lucide-react';
import { useState } from 'react';
import { publishShare, setShareCover } from '../../runtime/export/share';
import { ACTS } from '../common/acts';
import { describeFailure } from '../common/failure';
import { ShareConsentDialog } from '../common/ShareConsent';
import { ShareLinkFacts, useShareLink } from '../common/ShareLink';
import { useAttempt } from '../common/useAttempt';
import { SHARE, TOOL } from '../common/words';
import { useFiles, useStore } from '../session';
import { useToast } from '../toast';
import { Button, Callout, Dialog, SettingRow, Stack, Switch } from '../ui';

// Character ⋯ › 링크로 공유: the consent once per account, then the character's one link.
export function ShareDialog({ character, name, onClose }: { character: string; name: string; onClose: () => void }) {
  const shared = useShareLink(character);
  const [agreed, setAgreed] = useState(false);
  if (!shared.loaded.data) {
    return (
      <Dialog title={SHARE.act} note={name} onClose={onClose}>
        {shared.loaded.loading}
        {shared.loaded.failure}
      </Dialog>
    );
  }
  if (!shared.consented && !agreed) return <ShareConsentDialog onAgreed={() => setAgreed(true)} onClose={onClose} />;
  return <LinkDialog character={character} name={name} shared={shared} onClose={onClose} />;
}

function LinkDialog({ character, name, shared, onClose }: { character: string; name: string; shared: ReturnType<typeof useShareLink>; onClose: () => void }) {
  const store = useStore();
  const files = useFiles();
  const toast = useToast();
  const { own, link, address, loaded } = shared;
  const [covered, setCovered] = useState(false);
  const { busy, failure, run } = useAttempt();
  // Which press is under way, for its spinner; every control waits while one is.
  const [pressed, setPressed] = useState<'publish' | 'cut' | 'cover'>('publish');
  const spins = (press: typeof pressed) => busy && pressed === press;

  const publish = () => {
    setPressed('publish');
    void run(async (signal) => {
      const stale = await shared.stale();
      if (stale && !stale.ok) return describeFailure(stale);
      const published = await publishShare(store, files, character, link ? link.covered : covered, signal);
      if (!published.ok) return describeFailure(published);
      const tools = published.data.tools ? { detail: `${TOOL} ${published.data.tools}개는 빼고 공유했어요.` } : undefined;
      toast.show(link ? '새 버전으로 바꿨어요.' : '공유 링크를 만들었어요.', tools);
      loaded.reload();
      return null;
    });
  };

  const cut = () => {
    setPressed('cut');
    void run(async () => {
      const done = await shared.cut();
      if (!done.ok) return describeFailure(done);
      toast.show('공유 링크를 끊었어요.');
      onClose();
      return null;
    });
  };

  function cover(checked: boolean) {
    if (!own || !link) return setCovered(checked);
    setPressed('cover');
    void run(async () => {
      const done = await setShareCover(store, own, checked);
      if (!done.ok) return describeFailure(done);
      loaded.reload();
      return null;
    });
  }

  return (
    <Dialog
      title={SHARE.act}
      note={name}
      onClose={onClose}
      actions={
        link ? (
          <>
            <Button variant="danger" icon={ACTS.unlink.icon} busy={spins('cut')} disabled={busy} onClick={cut}>
              {ACTS.unlink.label}
            </Button>
            <Button variant="secondary" busy={spins('publish')} disabled={busy || link.held || link.removed} onClick={publish}>
              {SHARE.update}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              취소
            </Button>
            <Button icon={Link2} busy={spins('publish')} onClick={publish}>
              링크 만들기
            </Button>
          </>
        )
      }
    >
      <Stack gap="related">
        {address && link && <ShareLinkFacts address={address} link={link} />}
        <SettingRow
          label={SHARE.cover}
          help={SHARE.coverHelp}
          control={<Switch label={SHARE.cover} checked={link ? link.covered : covered} disabled={busy || Boolean(link?.removed)} onChange={cover} />}
        />
        {failure && <Callout tone="warn" alert>{failure}</Callout>}
      </Stack>
    </Dialog>
  );
}
