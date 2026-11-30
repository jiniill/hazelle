import { ImagePlus } from 'lucide-react';
import { useState } from 'react';
import { LISTING_LENGTH, LISTING_PICTURES, PLUGIN_PLACES, type PluginPlace } from '../../contracts/plugins';
import { CHANGE_LENGTH, publishTool, readPublished, type Opened } from '../../runtime/export/share';
import { readSharedPicture, unlistPlugin } from '../../runtime/tools/market';
import type { Stored } from '../../model/kinds';
import type { Tool } from '../../model/tool';
import { ACTS } from '../common/acts';
import { CropDialog } from '../common/CropDialog';
import { describeFailure } from '../common/failure';
import { Missing } from '../common/Missing';
import { ShareConsentDialog } from '../common/ShareConsent';
import { ShareLinkFacts, useShareLink } from '../common/ShareLink';
import { counted } from '../common/TextDialog';
import { identityFacts, usesFact } from '../common/toolFacts';
import { useAttempt } from '../common/useAttempt';
import { isDraft, useDraftPictures } from '../common/useDraftPictures';
import { useLoaded } from '../common/useLoaded';
import { useSharedPictures } from '../common/useSharedPictures';
import { accountOnly, CROP, MARKET, moduleName, PLUGIN_PLACE_WORDS, RISU_PLUGIN, SHARE, TOOL, TOOL_FACTS, USE_TAGS } from '../common/words';
import { useAccount, useFiles, useSession, useTool } from '../session';
import { backBar } from '../shell/router';
import type { Back } from '../shell/routes';
import { useToast } from '../toast';
import { Attachments, Beside, Button, Callout, Empty, Facts, FileButton, NavBar, PLUGIN_FACE_SHAPE, PlaceTiles, PluginCard, PluginShelf, Row, Screen, Section, SettingGroup, SettingRow, Stack, Switch, Tag, Text, TextField, type Attached } from '../ui';

const PLACE_OPTIONS = PLUGIN_PLACES.map((value) => ({ value, label: PLUGIN_PLACE_WORDS[value] }));
const SHOT_SHAPES = [{ label: MARKET.shotShape, aspect: PLUGIN_FACE_SHAPE }, { label: CROP.free, aspect: null }];

// 게시: a Hazelle plugin's share link, its file as it is installed now, and whether the link stands on the shelf
// (둘러보기). A link lives on the server, which holds nothing of a guest's (design §6.14).
export function PluginPublishScreen({ stored, back }: { stored: Stored<'module'>; back: Back }) {
  const { guest } = useAccount();
  const tool = useTool(stored.id);
  const top = <NavBar title={SHARE.publish} description={moduleName(stored.value.name)} {...backBar(back)} />;
  if (!tool) return <Missing what="module" back={back} />;
  return (
    <Screen width="page" top={top}>
      {guest ? <Empty>{accountOnly(SHARE.publish)}</Empty> : <Publish module={stored.id} tool={tool.value} />}
    </Screen>
  );
}

type Last = Extract<Opened, { kind: 'plugin' }> | null;

function Publish({ module, tool }: { module: string; tool: Tool }) {
  const { store, username } = useSession();
  const shared = useShareLink(module);
  // The version the link holds now: what 둘러보기 says of it fills the next 게시.
  const last = useLoaded(() => readPublished(store, module), [module]);
  const { manifest } = tool;
  // A RisuAI plugin travels as a file; an update lands on the plugin of the same name and author, so only its author
  // publishes it (runtime/export/share publishTool).
  const refused = manifest.risu ? `${RISU_PLUGIN}은 게시할 수 없어요. 파일로 내보내 주세요.` : manifest.author !== username ? `제작자가 '${username}'인 ${TOOL}만 게시할 수 있어요.` : null;
  const ready = shared.loaded.data && !last.loading && !last.failure;
  return (
    <Stack gap="section">
      <Facts items={[{ label: TOOL_FACTS.name, value: manifest.displayName }, ...identityFacts(manifest), usesFact(manifest.uses)]} />
      {refused && <Callout tone="warn">{refused}</Callout>}
      {!refused && shared.loaded.failure}
      {!refused && last.loading}
      {!refused && last.failure}
      {!refused && ready && (
        <PublishForm
          // Made again from each version published, with what that version says.
          key={last.data?.at ?? 0}
          module={module}
          tool={tool}
          shared={shared}
          last={last.data}
          onPublished={() => {
            shared.loaded.reload();
            last.reload();
          }}
        />
      )}
    </Stack>
  );
}

function PublishForm({ module, tool: { manifest }, shared, last, onPublished }: { module: string; tool: Tool; shared: ReturnType<typeof useShareLink>; last: Last; onPublished: () => void }) {
  const { store, username } = useSession();
  const files = useFiles();
  const toast = useToast();
  const { link, address } = shared;
  const shelved = last?.shelved ?? null;
  const [change, setChange] = useState('');
  const [listing, setListing] = useState(link?.listed ?? false);
  const [place, setPlace] = useState<PluginPlace | null>(shelved?.place ?? null);
  const [line, setLine] = useState(shelved?.line ?? manifest.description.slice(0, LISTING_LENGTH.line));
  const [intro, setIntro] = useState(shelved?.intro ?? '');
  const pictures = useDraftPictures(LISTING_PICTURES, (shelved?.pictures ?? []).map((ref) => ({ key: ref.id, ref })));
  // Where a picture kept from the last 게시 is read from.
  const source = link && { id: link.id, operator: false };
  const keptShown = useSharedPictures(source ? pictures.items.flatMap((item) => (isDraft(item) ? [] : [{ source, ref: item.ref }])) : []);
  // The pictures still to stand in the cutting frame, the first one in it now.
  const [cutting, setCutting] = useState<{ key: string; picture: Blob }[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [asking, setAsking] = useState(false);
  const { busy, failure, run } = useAttempt();
  const [pressed, setPressed] = useState<'publish' | 'cut' | 'unlist'>('publish');
  const spins = (press: typeof pressed) => busy && pressed === press;
  const length = counted(change, CHANGE_LENGTH);
  const lineLength = counted(line, LISTING_LENGTH.line);
  const introLength = counted(intro, LISTING_LENGTH.intro);
  const missing = !listing ? null : place === null ? MARKET.needsPlace : !line.trim() ? MARKET.needsLine : null;
  const shots = pictures.items.flatMap((item, index): Attached[] => {
    const url = isDraft(item) ? item.url : keptShown.urls.get(item.key);
    return url ? [{ key: item.key, url, label: `${MARKET.shots} ${index + 1}`, kind: 'picture', state: 'saved' }] : [];
  });
  const pick = async (picked: File[]) => {
    const added = await pictures.add(picked);
    setCutting(added.map(({ key, bytes, type }) => ({ key, picture: new Blob([bytes], { type }) })));
  };
  const recut = async (key: string) => {
    const item = pictures.items.find((held) => held.key === key)!;
    if (isDraft(item)) return setCutting([{ key, picture: new Blob([item.bytes], { type: item.type }) }]);
    const read = await readSharedPicture(source!, item.ref);
    if (!read.ok) return toast.error(describeFailure(read));
    if (!read.data) return toast.error(MARKET.shotsFailed);
    setCutting([{ key, picture: read.data }]);
  };

  const publish = () => {
    setPressed('publish');
    void run(async (signal) => {
      const stale = await shared.stale();
      if (stale && !stale.ok) return describeFailure(stale);
      const onShelf = listing && place !== null ? { place, line, intro, pictures: pictures.items.map((item) => (isDraft(item) ? item.bytes : item.ref)) } : null;
      const published = await publishTool(store, files, module, { change, shelved: onShelf }, username, signal);
      if (!published.ok) return describeFailure(published);
      toast.show(link ? '새 버전을 게시했어요.' : '게시했어요.');
      onPublished();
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
      onPublished();
      return null;
    });
  };

  const unlist = () => {
    setPressed('unlist');
    void run(async () => {
      const done = await unlistPlugin(link!.id);
      if (!done.ok) return describeFailure(done);
      toast.show(MARKET.unlisted);
      setListing(false);
      onPublished();
      return null;
    });
  };

  const form = (
    <Stack gap="group">
      <TextField label={TOOL_FACTS.change} lines={2} value={change} onChange={setChange} hint={length.hint} error={length.error} />
      <SettingGroup label={MARKET.list}>
        <SettingRow label={MARKET.list} help={MARKET.listHelp} control={<Switch label={MARKET.list} checked={listing} onChange={setListing} />} />
      </SettingGroup>
      {listing && (
        <>
          <Section title={MARKET.place} level={3}>
            <PlaceTiles label={MARKET.place} options={PLACE_OPTIONS} value={place} onChange={setPlace} />
          </Section>
          <TextField label={MARKET.line} value={line} onChange={setLine} hint={lineLength.hint} error={lineLength.error} />
          <TextField label={MARKET.intro} lines={6} value={intro} onChange={setIntro} hint={introLength.hint} error={introLength.error} />
          <Section title={MARKET.shots} level={3} note={MARKET.shotsHint}>
            <Stack gap="related">
              <Attachments opens items={shots} onRemove={pictures.remove} act={{ ...ACTS.crop, onPress: (key) => void recut(key) }} />
              <Row kind="toolbar">
                <FileButton accept="image/*" multiple size="sm" icon={ImagePlus} disabled={pictures.items.length >= LISTING_PICTURES} onFiles={(picked) => void pick(picked)}>
                  {MARKET.addShot}
                </FileButton>
              </Row>
              {pictures.failure && <Callout tone="warn">{pictures.failure}</Callout>}
              {keptShown.failed && <Callout tone="warn">{MARKET.shotsFailed}</Callout>}
            </Stack>
          </Section>
        </>
      )}
      {missing && <Text variant="note">{missing}</Text>}
      <Row kind="actions">
        <Button variant="primary" busy={spins('publish')} disabled={busy || length.over || lineLength.over || introLength.over || missing !== null || Boolean(link?.held || link?.removed)} onClick={press}>
          {link ? SHARE.publishAgain : SHARE.publish}
        </Button>
      </Row>
    </Stack>
  );

  return (
    <Stack gap="section">
      {listing && place !== null ? (
        <Beside
          follow
          side={
            <Section title={MARKET.card} level={3}>
              <PluginShelf label={MARKET.card}>
                <PluginCard
                  name={manifest.displayName}
                  line={line.trim()}
                  place={place}
                  placeLabel={PLUGIN_PLACE_WORDS[place]}
                  picture={shots[0]?.kind === 'picture' ? shots[0].url : null}
                  tags={manifest.uses.length > 0 ? manifest.uses.map((use) => <Tag key={use}>{USE_TAGS[use]}</Tag>) : <Tag tone="faint">{TOOL_FACTS.none}</Tag>}
                  author={username}
                  act={
                    <Button variant="secondary" size="sm" disabled>
                      {SHARE.take}
                    </Button>
                  }
                />
              </PluginShelf>
            </Section>
          }
        >
          {form}
        </Beside>
      ) : (
        form
      )}
      {address && link && (
        <Section
          title={SHARE.link}
          action={
            <Row kind="actions">
              {link.listed && (
                <Button variant="secondary" busy={spins('unlist')} disabled={busy} onClick={unlist}>
                  {MARKET.unlist}
                </Button>
              )}
              <Button variant="danger" icon={ACTS.unlink.icon} busy={spins('cut')} disabled={busy} onClick={cut}>
                {ACTS.unlink.label}
              </Button>
            </Row>
          }
        >
          <Stack gap="related">
            <ShareLinkFacts address={address} link={link} />
          </Stack>
        </Section>
      )}
      {failure && (
        <Callout tone="warn" alert>
          {failure}
        </Callout>
      )}
      {cutting[0] && (
        <CropDialog
          key={cutting[0].key}
          picture={cutting[0].picture}
          label={shots.find(({ key }) => key === cutting[0]!.key)!.label}
          shapes={SHOT_SHAPES}
          onCut={(cut) => {
            pictures.replace(cutting[0]!.key, cut);
            setCutting(cutting.slice(1));
          }}
          onClose={() => setCutting(cutting.slice(1))}
        />
      )}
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
