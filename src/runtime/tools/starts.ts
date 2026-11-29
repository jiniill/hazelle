import { readTool } from '../../engine/import/tool';
import badge from '../../tool-api/starts/badge.js?raw';
import composer from '../../tool-api/starts/composer.js?raw';
import slot from '../../tool-api/starts/slot.js?raw';
import state from '../../tool-api/starts/state.js?raw';
import type { ApiResult } from '../api';
import type { ObjectStore } from '../store/store';
import { copyDraft } from './drafts';

// One working file per place a Hazelle plugin reaches (docs roadmap plugin-studio, "Start from a place"): what 시작
// 파일로 열기 opens, and what the studio's AI reads beside the API.
export const STARTS = { badge, slot, composer, state };
export type Start = keyof typeof STARTS;

export function startDraft(store: ObjectStore, author: string, start: Start): Promise<ApiResult<string>> {
  const read = readTool(new TextEncoder().encode(STARTS[start]));
  if (!read.ok) throw new Error(`start file ${start}: ${read.failure.kind}`);
  return copyDraft(store, author, read.tool, read.tool.manifest.displayName);
}
