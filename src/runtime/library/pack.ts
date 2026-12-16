import { NEW_STAGE, PLAIN_LUA, type Listed, type Pack, type RegexScript, type Trigger } from '../../engine/import/types';
import type { ModelRef } from '../../connectors/assignment';
import { without } from '../../model/fields';
import type { PackOwner } from '../../model/library';
import type { ToggleLine, TogglePreset } from '../../model/prompt';
import { callsModels, type ToolUse } from '../../tool-api/manifest';
import type { ApiResult } from '../api';
import { evaluationFailure } from '../evaluation/evaluation';
import type { ObjectStore } from '../store/store';

export type ScriptList = 'regex' | 'triggers';
type Scripts = Pick<Pack, ScriptList>;
type Parts = Pick<Pack, ScriptList | 'toggles' | 'togglePresets'>;

// Own character.card vs module pack access here. Retry changes against the latest copy, preserving unrelated edits.
// Changes must be idempotent; null means target gone, with no write.
function updatePack(store: ObjectStore, { kind, id }: PackOwner, change: (pack: Parts) => Partial<Parts> | null): Promise<ApiResult<unknown>> {
  return kind === 'character'
    ? store.update('character', id, (current) => {
        const pack = change(current.card);
        return pack && { ...current, card: { ...current.card, ...pack } };
      })
    : store.update('module', id, (current) => {
        const pack = change(current);
        return pack && { ...current, ...pack };
      });
}

function updateList(store: ObjectStore, owner: PackOwner, list: ScriptList, change: <S extends Listed>(scripts: S[]) => S[] | null) {
  return updatePack(store, owner, (pack) => {
    if (list === 'regex') {
      const regex = change(pack.regex);
      return regex && { regex };
    }
    const triggers = change(pack.triggers);
    return triggers && { triggers };
  });
}

function patched<S extends Listed>(scripts: S[], id: string, patch: (script: S) => S): S[] | null {
  const at = scripts.findIndex((script) => script.id === id);
  return at === -1 ? null : scripts.with(at, patch(scripts[at]!));
}

const holds = (scripts: Listed[], id: string) => scripts.some((script) => script.id === id);

// id: the caller's, so the screen knows the script before it is stored.
export const addRegex = (store: ObjectStore, owner: PackOwner, id: string) =>
  updatePack(store, owner, ({ regex }) => ({ regex: holds(regex, id) ? regex : [...regex, { id, name: '', find: '', replace: '', stage: NEW_STAGE, flags: null }] }));

export const addLua = (store: ObjectStore, owner: PackOwner, id: string) =>
  updatePack(store, owner, ({ triggers }) => ({ triggers: holds(triggers, id) ? triggers : [...triggers, { kind: 'lua', id, name: '', code: '', ...PLAIN_LUA }] }));

export const editRegex = (store: ObjectStore, owner: PackOwner, id: string, patch: Partial<Omit<RegexScript, 'id' | 'off'>>) =>
  updatePack(store, owner, ({ regex }) => {
    const edited = patched(regex, id, (script) => ({ ...script, ...patch }));
    return edited && { regex: edited };
  });

export const editTrigger = (store: ObjectStore, owner: PackOwner, id: string, patch: Partial<Pick<Extract<Trigger, { kind: 'lua' }>, 'name' | 'code'>>) =>
  updatePack(store, owner, ({ triggers }) => {
    const edited = patched(triggers, id, (trigger) => ({ ...trigger, ...patch }));
    return edited && { triggers: edited };
  });

export const setScriptOff = (store: ObjectStore, owner: PackOwner, list: ScriptList, id: string, off: boolean) =>
  updateList(store, owner, list, (scripts) =>
    patched(scripts, id, (script) => (off ? { ...script, off: true } : without(script, 'off'))),
  );

// Move regex scripts past same-stage neighbours only: cross-stage source order has no effect.
export const neighbour = (pack: Scripts, list: ScriptList, id: string, by: -1 | 1): string | null => {
  const scripts: Listed[] = pack[list];
  const at = scripts.findIndex((script) => script.id === id);
  if (at === -1) return null;
  const stage = list === 'regex' ? pack.regex[at]!.stage : null;
  for (let other = at + by; other >= 0 && other < scripts.length; other += by) if (stage === null || pack.regex[other]!.stage === stage) return scripts[other]!.id;
  return null;
};

// past: the neighbour the move was pressed against, so a move that already stands past it changes nothing.
export const moveScript = (store: ObjectStore, owner: PackOwner, list: ScriptList, id: string, by: -1 | 1, past: string) =>
  updateList(store, owner, list, (scripts) => {
    const at = scripts.findIndex((script) => script.id === id);
    const other = scripts.findIndex((script) => script.id === past);
    if (at === -1 || other === -1) return null;
    return Math.sign(other - at) === by ? scripts.with(at, scripts[other]!).with(other, scripts[at]!) : scripts;
  });

export type RemovedScript = { list: ScriptList; script: Listed; at: number };

// A script has no 휴지통: it goes at once, and the toast's 되돌리기 puts it back where it stood.
export async function removeScript(store: ObjectStore, owner: PackOwner, list: ScriptList, id: string): Promise<ApiResult<RemovedScript>> {
  let taken = null as RemovedScript | null;
  const removed = await updateList(store, owner, list, (scripts) => {
    const at = scripts.findIndex((script) => script.id === id);
    if (at === -1) return taken && scripts;
    taken = { list, script: scripts[at]!, at };
    return scripts.toSpliced(at, 1);
  });
  if (!removed.ok) return removed;
  return taken ? { ok: true, data: taken } : { ok: false, error: 'gone' };
}

export const restoreScript = (store: ObjectStore, owner: PackOwner, { list, script, at }: RemovedScript) =>
  updateList(store, owner, list, (scripts) => (holds(scripts, script.id) ? scripts : scripts.toSpliced(Math.min(at, scripts.length), 0, script as (typeof scripts)[number])));

// The whole list, as the prompt's is written (runtime/library/prompts editPrompt): its lines have no ids to merge by.
// A blank one leaves the pack without a background, as an import of one without does.
export const setBackground = (store: ObjectStore, { kind, id }: PackOwner, html: string): Promise<ApiResult<unknown>> =>
  kind === 'character' ? store.update('character', id, (current) => ({ ...current, card: withBackground(current.card, html) })) : store.update('module', id, (current) => withBackground(current, html));
export const withBackground = <P extends Pack>(pack: P, html: string): P => (html.trim() ? { ...pack, background: html } : without(pack, 'background'));

export const setToggles = (store: ObjectStore, owner: PackOwner, toggles: ToggleLine[]) => updatePack(store, owner, () => ({ toggles }));

// The lines as they stand now, changed; null writes nothing, as for a pack that is gone.
export const changeToggles = (store: ObjectStore, owner: PackOwner, change: (toggles: ToggleLine[]) => ToggleLine[] | null) =>
  updatePack(store, owner, ({ toggles }) => {
    const changed = change(toggles);
    return changed && { toggles: changed };
  });

export const changePackPresets = (store: ObjectStore, owner: PackOwner, change: (presets: TogglePreset[]) => TogglePreset[]) =>
  updatePack(store, owner, (pack) => ({ togglePresets: change(pack.togglePresets ?? []) }));

// Run samples in the watchdog-protected evaluation worker; newer samples replace pending ones of the same script.
export const sampleScript = (store: ObjectStore, owner: PackOwner, script: RegexScript, text: string, signal: AbortSignal): Promise<ApiResult<string>> =>
  store.evaluation.sample(`sample:${owner.id}:${script.id}`, script, text, signal).then((data) => ({ ok: true, data }), evaluationFailure);

// A grant's own switch on the plugin's page.
export const setGrant = (store: ObjectStore, module: string, grant: Grant, on: boolean): Promise<ApiResult<unknown>> =>
  store.update('module', module, (current) => current.deleted === undefined ? { ...current, [GRANTS[grant]]: on } : null);

export const setModels = (store: ObjectStore, { kind, id }: PackOwner, botModels: boolean): Promise<ApiResult<unknown>> =>
  store.update(kind, id, (current) => current.deleted === undefined ? { ...current, botModels } : null);

// of: one of its plugin's own models (//@model); without it, the model of the module's 보조 calls. null unpicks.
export const setModuleModel = (store: ObjectStore, module: string, model: ModelRef | null, of?: string): Promise<ApiResult<unknown>> =>
  store.update('module', module, (current) => {
    if (current.deleted !== undefined) return null;
    if (of === undefined) return { ...without(current, 'model'), ...(model && { model }) };
    return { ...current, models: { ...without(current.models ?? {}, of), ...(model && { [of]: model }) } };
  });

// What a plugin's one card answers (design §6.10), each kept in its own field, which its switch edits alone.
export const GRANTS = { network: 'network', model: 'botModels', memory: 'takesMemory', illustrate: 'takesIllustrate', chats: 'readsChats', requests: 'readsRequests', body: 'rewritesBodies', modules: 'makesModules', plugins: 'talksPlugins', inlay: 'savesInlays', translation: 'editsTranslations' } as const;
export type Grant = keyof typeof GRANTS;
// What a plugin's uses ask of the card, in the card's order: the network first.
export const grantsOf = (uses: readonly ToolUse[]): Grant[] => [
  ...(uses.includes('network') ? ['network' as const] : []),
  ...(callsModels(uses) ? ['model' as const] : []),
  ...(uses.includes('memory') ? ['memory' as const] : []),
  ...(uses.includes('illustrate') ? ['illustrate' as const] : []),
  ...(uses.includes('chats') ? ['chats' as const] : []),
  ...(uses.includes('requests') ? ['requests' as const] : []),
  ...(uses.includes('body') ? ['body' as const] : []),
  ...(uses.includes('modules') ? ['modules' as const] : []),
  ...(uses.includes('plugins') ? ['plugins' as const] : []),
  ...(uses.includes('inlay') ? ['inlay' as const] : []),
  ...(uses.includes('translation') ? ['translation' as const] : []),
];

// What a plugin's card or an install's dialog answered, a grant each.
export type Answers = Partial<Record<Grant, boolean>>;
export const answersOf = (grants: readonly Grant[], yes: boolean): Answers => Object.fromEntries(grants.map((grant) => [grant, yes]));
type GrantFields = Partial<Record<(typeof GRANTS)[Grant], boolean>>;
// The module's fields for answers, but for a grant held already has an answer to.
export const grantFields = (answers: Answers, held: GrantFields = {}): GrantFields =>
  Object.fromEntries((Object.keys(answers) as Grant[]).flatMap((grant) => (held[GRANTS[grant]] === undefined ? [[GRANTS[grant], answers[grant]]] : [])));

// A switch answered while the card or the dialog waited keeps its answer.
export const answerGrants = (store: ObjectStore, module: string, answers: Answers): Promise<ApiResult<unknown>> =>
  store.update('module', module, (current) => current.deleted === undefined ? { ...current, ...grantFields(answers, current) } : null);
