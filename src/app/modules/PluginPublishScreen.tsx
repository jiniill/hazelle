import { useState } from 'react';
import { CHANGE_LENGTH, publishTool } from '../../runtime/export/share';
import type { Stored } from '../../model/kinds';
import type { Tool } from '../../model/tool';
import { ACTS } from '../common/acts';
import { describeFailure } from '../common/failure';
import { Missing } from '../common/Missing';
import { ShareConsentDialog } from '../common/ShareConsent';
import { ShareLinkFacts, useShareLink } from '../common/ShareLink';
import { counted } from '../common/TextDialog';
import { toolFacts } from '../common/toolFacts';
import { useAttempt } from '../common/useAttempt';
import { accountOnly, moduleName, SHARE, TOOL, TOOL_FACTS } from '../common/words';
import { useAccount, useFiles, useSession, useTool } from '../session';
import { backBar } from '../shell/router';
import type { Back } from '../shell/routes';
import { useToast } from '../toast';
import { Button, Callout, Empty, Facts, NavBar, Row, Screen, Section, Stack, TextField } from '../ui';

// 게시: a Hazelle plugin's share link, its file as it is installed now. A link lives on the server, which holds nothing
// of a guest's (design §6.14).
export function PluginPublishScreen({ stored, back }: { stored: Stored<'module'>; back: Back }) {
  const { guest } = useAccount();
  const tool = useTool(stored.id);
  const top = <NavBar title={SHARE.publish} description={moduleName(stored.value.name)} {...backBar(back)} />;
  if (!tool) return <Missing what="module" back={back} />;
  return (
    <Screen width="form" top={top}>
      {guest ? <Empty>{accountOnly(SHARE.publish)}</Empty> : <Publish module={stored.id} tool={tool.value} />}
    </Screen>
  );
}

function Publish({ module, tool }: { module: string; tool: Tool }) {
  const { store, username } = useSession();
  const files = useFiles();
  const toast = useToast();
  const shared = useShareLink(module);
  const { link, address, loaded } = shared;
  const [change, setChange] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [asking, setAsking] = useState(false);
  const { busy, failure, run } = useAttempt();
  const [pressed, setPressed] = useState<'publish' | 'cut'>('publish');
  const spins = (press: typeof pressed) => busy && pressed === press;
  const { manifest } = tool;
  const length = counted(change, CHANGE_LENGTH);
  // A RisuAI plugin travels as a file; an update lands on the plugin of the same name and author, so only its author
  // publishes it (runtime/export/share publishTool).
  const refused = manifest.risu ? `RisuAI ${TOOL}은 게시할 수 없어요. 파일로 내보내 주세요.` : manifest.author !== username ? `제작자가 '${username}'인 ${TOOL}만 게시할 수 있어요.` : null;

  const publish = () => {
    setPressed('publish');
    void run(async (signal) => {
      const stale = await shared.stale();
      if (stale && !stale.ok) return describeFailure(stale);
      const published = await publishTool(store, files, module, { change, shelved: null }, username, signal);
      if (!published.ok) return describeFailure(published);
      toast.show(link ? '새 버전을 게시했어요.' : '게시했어요.');
      setChange('');
      loaded.reload();
      return null;
    });
  };
  const press = () => (shared.consented || agreed ? publish() : setAsking(true));

  const cut = () => {
    setPressed('cut');
    void run(async () => {
      const done = await shared.cut();
      if (!done.ok) return describeFailure(done);
      toast.show(SHARE.cutDone);
      loaded.reload();
      return null;
    });
  };

  return (
    <Stack gap="section">
      <Facts items={[{ label: TOOL_FACTS.name, value: manifest.displayName }, ...toolFacts(manifest)]} />
      {refused ? (
        <Callout tone="warn">{refused}</Callout>
      ) : (
        <Stack gap="group">
          {loaded.failure}
          <TextField label={TOOL_FACTS.change} lines={2} value={change} onChange={setChange} hint={length.hint} error={length.error} />
          <Row kind="actions">
            <Button variant="primary" busy={spins('publish')} disabled={!loaded.data || busy || length.over || Boolean(link?.held || link?.removed)} onClick={press}>
              {link ? SHARE.publishAgain : SHARE.publish}
            </Button>
          </Row>
        </Stack>
      )}
      {address && link && (
        <Section
          title={SHARE.link}
          action={
            <Button variant="danger" icon={ACTS.unlink.icon} busy={spins('cut')} disabled={busy} onClick={cut}>
              {ACTS.unlink.label}
            </Button>
          }
        >
          <Stack gap="related">
            <ShareLinkFacts address={address} link={link} />
          </Stack>
        </Section>
      )}
      {failure && <Callout tone="warn" alert>{failure}</Callout>}
      {asking && (
        <ShareConsentDialog
          onAgreed={() => {
            setAsking(false);
            setAgreed(true);
            publish();
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </Stack>
  );
}
