import { useState } from 'react';
import type { ApiFailure } from '../../runtime/api';
import { countReceived, shareLink } from '../../runtime/export/share-link';
import { openListed, readListed } from '../../runtime/tools/market';
import { ACTS } from '../common/acts';
import { REPORT_SENT, ReportShare } from '../common/ReportShare';
import { SharePreview } from '../common/SharePreview';
import { useCopy } from '../common/useCopy';
import { useLoad } from '../common/useLoaded';
import { LOADING, MARKET } from '../common/words';
import { backBar } from '../shell/router';
import type { Back } from '../shell/routes';
import { useToast } from '../toast';
import { Button, NavBar, Row, Screen, Text } from '../ui';
import { listedFailure, TakeAct, useTake } from './useTake';

// A listed plugin's page, opened from the shelf or by its address there.
export function MarketPluginScreen({ share, back }: { share: string; back: Back }) {
  const toast = useToast();
  const copy = useCopy();
  const take = useTake();
  const [reporting, setReporting] = useState(false);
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
              <Button variant="link" size="md" icon={ACTS.copy.icon} onClick={() => copy(shareLink(location.origin, share, data.listed.key))}>
                {MARKET.copyLink}
              </Button>
              <Button variant="link" size="md" icon={ACTS.report.icon} onClick={() => setReporting(true)}>
                {ACTS.report.label}
              </Button>
            </Row>
          }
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
