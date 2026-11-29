import type { ImportedTool } from '../../engine/import/tool';
import { autoDiagnose, noteStep, shareFailed } from '../diagnostics/auto-diagnosis';
import { saveTool } from '../import/save';
import type { ModulePlace } from '../library/modules';
import type { Answers } from '../library/pack';
import type { Stored } from '../../model/kinds';
import { live } from '../../model/library';
import { toolId, type ToolSource } from '../../model/tool';
import type { ApiFailure, ApiResult } from '../api';
import { openVersion } from '../export/share';
import { readShareState } from '../export/share-link';
import type { Files } from '../files/files';
import { setModuleDeleted } from '../library/modules';
import type { ObjectStore } from '../store/store';
import { importTool, sameTool, type ToolImport } from './store';

// A plugin taken from a share link (Tool.source): what the link says of it now, and the update it offers. The server
// keeps no list of takers; each check is the anonymous read the link's page makes.

type Taken = Stored<'tool'> & { value: { source: ToolSource } };
const takenOf = (store: Pick<ObjectStore, 'get'>, module: string): Taken | null => {
  const tool = live(store.get('module', module)) && store.get('tool', toolId(module));
  return tool && tool.value.source ? (tool as Taken) : null;
};

// The installed plugin a link's file would land on although it was not taken from that link: one from a file, the
// studio or another link, which taking this one replaces.
export function heldElsewhere(store: Pick<ObjectStore, 'list' | 'get'>, { manifest }: ImportedTool, share: string): Stored<'tool'> | null {
  const same = sameTool(store, manifest);
  return same && live(store.get('module', same.parent!)) && same.value.source?.share !== share ? same : null;
}

// changed: the installed code is no longer what was taken, so an update replaces what was changed here.
// cut: its author cut the link or left; the plugin stays and gets no more updates.
export type Update =
  | { kind: 'current' }
  | { kind: 'newer'; version: number; tool: ImportedTool; change: string; changed: boolean }
  | { kind: 'held' }
  | { kind: 'cut' }
  | { kind: 'removed' }
  | { kind: 'failed'; failure: ApiFailure };

// null for a plugin that was not taken from a link. A link the operator blocked puts the plugin in 휴지통, once: it
// stops running everywhere, keeps its settings and data, and restoring it is the user's own choice.
export async function readUpdate(store: ObjectStore, module: string): Promise<Update | null> {
  const taken = takenOf(store, module);
  if (!taken) return null;
  const { source } = taken.value;
  const state = await readShareState(source.share);
  if (!state.ok) return { kind: 'failed', failure: state };
  if (state.data.state === 'held') return { kind: 'held' };
  if (state.data.state === 'gone') {
    if (!state.data.removed) return { kind: 'cut' };
    if (source.removed) return { kind: 'removed' };
    const marked = await store.update('tool', taken.id, (current) => (current.source ? { ...current, source: { ...current.source, removed: true } } : null));
    if (!marked.ok) return { kind: 'failed', failure: marked };
    const binned = await setModuleDeleted(store, module, Date.now());
    if (!binned.ok) return { kind: 'failed', failure: binned };
    noteStep('share:removed');
    autoDiagnose({ event: 'plugin-removed', id: module });
    return { kind: 'removed' };
  }
  if (state.data.version <= source.version) return { kind: 'current' };
  const opened = await openVersion({ id: source.share, operator: false }, state.data.manifest, source.key);
  if (!opened.ok) return { kind: 'failed', failure: opened };
  const { name, author } = taken.value.manifest;
  // The link is this plugin's: a version that names another could only install beside it.
  if (opened.data.kind !== 'plugin' || opened.data.tool.manifest.name !== name || opened.data.tool.manifest.author !== author) return { kind: 'failed', failure: { ok: false, error: 'unreadable' } };
  return { kind: 'newer', version: state.data.version, tool: opened.data.tool, change: opened.data.change, changed: taken.value.file.id !== source.file };
}

// 업데이트: the version readUpdate found, through the one import path. Its 이전 버전으로 is undoToolImport with previous.
export async function updateTool(store: ObjectStore, files: Files, module: string, { version, tool }: Extract<Update, { kind: 'newer' }>, answers?: Answers): Promise<ApiResult<ToolImport>> {
  noteStep('share:update');
  const taken = takenOf(store, module);
  const updated: ApiResult<ToolImport> = taken ? await importTool(store, files, tool, { share: taken.value.source.share, key: taken.value.source.key, version }, answers) : { ok: false, error: 'gone' };
  if (!updated.ok) shareFailed('plugin-update-failed', updated.error, module);
  return updated;
}

// 받기 from a link's page: the one import path, the version's link kept as the plugin's source.
export async function takeTool(sink: { store: ObjectStore; files: Files }, tool: ImportedTool, place: ModulePlace | null, from: Omit<ToolSource, 'file'>, answers?: Answers) {
  noteStep('share:take');
  const saved = await saveTool(sink, tool, place, from, answers);
  if (!saved.ok) shareFailed('plugin-take-failed', saved.error, from.share);
  return saved;
}
