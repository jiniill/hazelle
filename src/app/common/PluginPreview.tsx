import type { ReactNode } from 'react';
import type { Opened } from '../../runtime/export/share';
import { Facts, Intro, Stack } from '../ui';
import { toolFacts } from './toolFacts';
import { count } from './typedNumber';
import { SHARE, TOOL_FACTS } from './words';

// A shared plugin before it is taken (SharePreview): what its header says, and its author's line for this version.
export function PluginPreview({ opened: { tool, change }, received, acts }: { opened: Extract<Opened, { kind: 'plugin' }>; received?: number; acts: ReactNode }) {
  const { manifest } = tool;
  return (
    <Stack gap="group">
      <Intro title={manifest.displayName}>{manifest.description}</Intro>
      <Facts
        items={[
          ...toolFacts(manifest),
          ...(received === undefined ? [] : [{ label: SHARE.received, value: count(received) }]),
          ...(change ? [{ label: TOOL_FACTS.change, value: change }] : []),
        ]}
      />
      {acts}
    </Stack>
  );
}
