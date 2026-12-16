import type { Cost } from '../connectors/types';
import type { ModelRef } from '../connectors/assignment';
import type { Json, Settings, ToolManifest } from '../tool-api/manifest';
import type { FileRef } from '../vault/files';
import { firstInverted } from './memory';

// source: the share link a plugin was taken from, the whole of its subscription (runtime/tools/source); absent for one
// from a file or the studio, which has no updates. file: the installed file as it was taken, so code changed here since
// is told from it.
// removed: the operator blocked the link, and the plugin was put in 휴지통 for it once.
export type ToolSource = { share: string; key: string; version: number; file: string; removed?: true };
// reader: the reader revision (engine/import/risu-plugin TOOL_READER) whose reading of file manifest is; absent, one
// before revisions were kept.
export type Tool = { manifest: ToolManifest; file: FileRef; size: number; settings: Settings; source?: ToolSource; reader?: number };
export type DraftAsk = { ask: string; note: string; model: ModelRef; cost: Cost | null; at: number };
export type ToolIdentity = { name: string; author: string; displayName: string; version: string; description: string };
// applied: the whole file as last applied, identity lines included.
export type ToolDraft = { identity: ToolIdentity; body: string; module: string | null; applied: string | null; asks: DraftAsk[]; at: number };
export type ToolData = { key: string; value: Json };
// Keys live in either tooldata or toolfile. Binary and oversized JSON values are encrypted files.
export type ToolFile = { key: string; size: number; file: FileRef; format: 'json' | 'buffer' | 'bytes' | { blob: string } };
// key null stores host-owned Badges rather than tool chat data.
export type ToolChatData = { module: string; key: string | null; value: Json };
export type Badges = Record<string, { version: string; text: string }>;
export const badgesOf = ({ key, value }: ToolChatData): Badges | null => (key === null ? (value as Badges) : null);
export type ToolUnit = { module: string; tool: Tool };
export const toolId = firstInverted;
