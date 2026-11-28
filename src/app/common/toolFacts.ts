import { grantsOf } from '../../runtime/library/pack';
import type { ToolManifest } from '../../tool-api/manifest';
import type { FactItem } from '../ui';
import { pluginConsent, TOOL_FACTS, toolVersion, USE_TAGS } from './words';

// What a plugin's header says of it before it is installed: its version, its author and what it asks for, with the
// sentence its consent card will say.
export function toolFacts({ version, author, uses }: Pick<ToolManifest, 'version' | 'author' | 'uses'>): FactItem[] {
  const grants = grantsOf(uses);
  return [
    { label: TOOL_FACTS.version, value: toolVersion(version) },
    { label: TOOL_FACTS.author, value: author },
    { label: TOOL_FACTS.uses, value: uses.map((use) => USE_TAGS[use]).join(' · ') || TOOL_FACTS.none, ...(grants.length > 0 && { notes: [pluginConsent(grants)] }) },
  ];
}
