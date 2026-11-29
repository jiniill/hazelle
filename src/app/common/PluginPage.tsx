import type { ReactNode } from 'react';
import type { Opened, ShareSource } from '../../runtime/export/share';
import { Beside, Callout, Disclosure, FaceRow, Facts, Gallery, Intro, List, ListItem, PlaceMark, Row, Section, Stack, Tag, Text } from '../ui';
import { ago, monthDay } from './time';
import { identityFacts, usesFact } from './toolFacts';
import { count } from './typedNumber';
import { useSharedPictures } from './useSharedPictures';
import { MARKET, PLUGIN_PLACE_WORDS, SHARE, TOOL_FACTS, toolVersion } from './words';

type Props = {
  source: ShareSource;
  opened: Extract<Opened, { kind: 'plugin' }>;
  // The operator's own, as the shelf says it; a link opened by itself says nothing.
  official?: boolean;
  received?: number;
  // 받기 and what else is done with it, at the head of the side column; more: quieter acts under its facts.
  acts: ReactNode;
  more?: ReactNode;
  // The last of what is read, under the versions.
  after?: ReactNode;
};

// A shared plugin before it is taken, on its link's page and the shelf's: what its header says and its author's line for
// this version, and for one shelved, where it shows, its screenshots, its introduction and its earlier versions.
export function PluginPage({ source, opened: { tool, change, at, shelved, history }, official = false, received, acts, more, after }: Props) {
  const { manifest } = tool;
  const shots = shelved?.pictures ?? [];
  const pictures = useSharedPictures(shots.map((ref) => ({ source, ref })));
  const shown = shots.flatMap((ref, index) => (pictures.urls.has(ref.id) ? [{ key: ref.id, url: pictures.urls.get(ref.id)!, label: `${MARKET.shots} ${index + 1}` }] : []));
  const side = (
    <>
      {acts}
      {/* What the press grants, read with it. */}
      <Facts variant="row" items={[usesFact(manifest.uses)]} />
      <Facts
        items={[
          ...identityFacts(manifest),
          ...(received === undefined ? [] : [{ label: SHARE.received, value: count(received) }]),
          ...(at ? [{ label: MARKET.published, value: ago(at) }] : []),
          ...(shelved ? [{ label: MARKET.place, value: PLUGIN_PLACE_WORDS[shelved.place] }] : []),
        ]}
      />
      {more}
    </>
  );
  const body = [
    shots.length > 0 && (
      <Stack key="shots" gap="related">
        <Gallery label={MARKET.shots} pictures={shown} />
        {pictures.failed && <Callout tone="warn">{MARKET.shotsFailed}</Callout>}
      </Stack>
    ),
    shelved?.intro && (
      <Section key="intro" title={MARKET.about}>
        <Text variant="prose">{shelved.intro}</Text>
      </Section>
    ),
    (change || history.length > 0) && (
      <Section key="change" title={TOOL_FACTS.change}>
        <Stack gap="related">
          {change && <Text>{change}</Text>}
          {history.length > 0 && (
            <Disclosure label={`${MARKET.history} ${count(history.length)}개`}>
              <List label={MARKET.history}>
                {history.map((past, index) => (
                  <ListItem key={index} title={toolVersion(past.label)} description={past.change || undefined} note={past.at ? monthDay(past.at) : undefined} />
                ))}
              </List>
            </Disclosure>
          )}
        </Stack>
      </Section>
    ),
  ].filter(Boolean);
  return (
    <Stack gap="section">
      {shelved ? (
        <FaceRow face={<PlaceMark place={shelved.place} size="mark" />}>
          <Intro title={manifest.displayName}>{shelved.line}</Intro>
          {official && (
            <Row kind="tags">
              <Tag tone="accent">{MARKET.official}</Tag>
            </Row>
          )}
        </FaceRow>
      ) : (
        <Intro title={manifest.displayName}>{manifest.description}</Intro>
      )}
      {body.length > 0 ? (
        <Beside sideFirst follow side={side}>
          {body}
          {after}
        </Beside>
      ) : (
        <Stack gap="group">
          {side}
          {after}
        </Stack>
      )}
    </Stack>
  );
}
