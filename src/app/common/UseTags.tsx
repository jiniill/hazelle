import type { ToolUse } from '../../tool-api/manifest';
import { Row, Tag } from '../ui';
import { USE_TAGS } from './words';

export function UseTags({ uses }: { uses: readonly ToolUse[] }) {
  return <Row kind="tags">{uses.map((use) => <Tag key={use} tone="accent">{USE_TAGS[use]}</Tag>)}</Row>;
}
