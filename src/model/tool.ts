import type { Cost } from '../connectors/types';
import type { ModelRef } from '../connectors/assignment';
import type { Json, Settings, ToolManifest } from '../tool-api/manifest';
import type { FileRef } from '../vault/files';
import { firstInverted } from './memory';

// source: the share link a plugin was taken from, the whole of its subscription (runtime/tools/source); absent for one
// from a file or the studio, which has no updates. file: the id the taken version named, so code changed here is told.
export type ToolSource = { share: string; key: string; version: number; file: string };
export type Tool = { manifest: ToolManifest; file: FileRef; size: number; settings: Settings; source?: ToolSource };
export type DraftAsk = { ask: string; note: string; model: ModelRef; cost: Cost | null; at: number };
export type ToolIdentity = { name: string; author: string; displayName: string; version: string; description: string };
// applied: the whole file as last applied, identity lines included.
export type ToolDraft = { identity: ToolIdentity; body: string; module: string | null; applied: string | null; asks: DraftAsk[]; at: number };
export type ToolData = { key: string; value: Json };
// Keys live in either tool or toolfile, never both; oversized JSON uses a file (tool-api/manifest TOOL_ROW_BYTES).
export type ToolFile = { key: string; size: number; file: FileRef };
// key null stores host-owned Badges rather than tool chat data.
export type ToolChatData = { module: string; key: string | null; value: Json };
export type Badges = Record<string, { version: string; text: string }>;
export const badgesOf = ({ key, value }: ToolChatData): Badges | null => (key === null ? (value as Badges) : null);
export type ToolUnit = { module: string; tool: Tool };
export const toolId = firstInverted;
