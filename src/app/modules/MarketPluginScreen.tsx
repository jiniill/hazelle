import { useState } from 'react';
import type { ListedPlugin } from '../../contracts/plugins';
import type { ApiFailure } from '../../runtime/api';
import { countReceived, shareLink } from '../../runtime/export/share-link';
import { copyDraft } from '../../runtime/tools/drafts';
import { openListed, readListed, readMarket } from '../../runtime/tools/market';
import { ACTS } from '../common/acts';
import { REPORT_SENT, ReportShare } from '../common/ReportShare';
import { SharePreview } from '../common/SharePreview';
import { useCopy } from '../common/useCopy';
import { describeFailure } from '../common/failure';
import { useLoad, useLoaded } from '../common/useLoaded';
import { copyName, LOADING, MARKET } from '../common/words';
import { useSession } from '../session';
import { backBar, navigate } from '../shell/router';
import type { Back } from '../shell/routes';
import { useToast } from '../toast';
import { Button, NavBar, Row, Screen, Section, Text } from '../ui';
import { MarketShelf } from './MarketShelf';
import { listedFailure, TakeAct, useTake } from './useTake';

// As many of an author's other plugins as the page shows.
const OTHERS = 4;

// A listed plugin's page, opened from the shelf or by its address there.
export function MarketPluginScreen({ share, back }: { share: string; back: Back }) {
  const toast = useToast();
  const copy = useCopy();
  const take = useTake();
  const { store, username } = useSession();
  const [reporting, setReporting] = useState(false);
  const [copying, setCopying] = useState(false);
  const loaded = useLoad(
    async () => {
      const listed = await readListed(share);
      if (!listed.ok) throw listed;
      const open = await openListed(listed.data);
      if (!open.ok) throw open;
      return { listed: listed.data, ...open.data };
    },
    [share],
    { describe: (failure) => listedFailure(failure as ApiFailure) },
  );
  const { data } = loaded;
  async function duplicate(tool: NonNullable<typeof data>['opened']['tool']) {
    setCopying(true);
    const copied = await copyDraft(store, username, tool, copyName(tool.manifest.displayName));
    setCopying(false);
    if (!copied.ok) return toast.error(describeFailure(copied));
    navigate({ kind: 'plugin-draft', id: copied.data });
  }
  return (
    <Screen width="page" top={<NavBar title={MARKET.title} {...backBar(back)} />}>
      {loaded.loading && <Text variant="note">{LOADING}</Text>}
      {loaded.failure}
      {data && (
        <SharePreview
          source={{ id: share, operator: false }}
          opened={data.opened}
          official={data.listed.official}
          received={data.received}
          first={<TakeAct share={share} version={data.version} onTake={() => take.begin({ share, key: data.listed.key, tool: data.opened.tool, version: data.version })} />}
          more={
            <Row kind="actions">
              <Button variant="link" size="md" icon={ACTS.duplicate.icon} busy={copying} onClick={() => void duplicate(data.opened.tool)}>
                {ACTS.duplicate.label}
              </Button>
              <Button variant="link" size="md" icon={ACTS.copy.icon} onClick={() => copy(shareLink(location.origin, share, data.listed.key))}>
                {MARKET.copyLink}
              </Button>
              <Button variant="link" size="md" icon={ACTS.report.icon} onClick={() => setReporting(true)}>
                {ACTS.report.label}
              </Button>
            </Row>
          }
          after={<Others key="others" listed={data.listed} take={take} />}
          onDownloaded={() => void countReceived(share)}
          failed={toast.error}
        />
      )}
      {take.dialog}
      {reporting && data && (
        <ReportShare
          id={share}
          shareKey={data.listed.key}
          version={data.version}
          onClose={() => setReporting(false)}
          onDone={() => {
            setReporting(false);
            toast.show(REPORT_SENT);
            loaded.reload();
          }}
        />
      )}
    </Screen>
  );
}

// The author's other listed plugins, the most taken first; absent when there are none.
function Others({ listed, take }: { listed: ListedPlugin; take: ReturnType<typeof useTake> }) {
  const others = useLoaded(() => readMarket(null, { author: listed.author, sort: 'received', limit: OTHERS + 1 }));
  const plugins = (others.data?.rows ?? []).filter((plugin) => plugin.id !== listed.id).slice(0, OTHERS);
  const title = MARKET.others(listed.author);
  if (others.failure) return <Section title={title}>{others.failure}</Section>;
  if (plugins.length === 0) return null;
  return (
    <Section title={title}>
      <MarketShelf kind="tiles" label={title} plugins={plugins} take={take} />
    </Section>
  );
}
