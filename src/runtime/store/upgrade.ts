import { unavailableCalibration } from '../../model/token-calibration';
import { CONNECTION_TYPES } from '../../connectors/registry';
import { isRecord } from '../../record';
import { reparsed, type BlockEffect } from '../../engine/import/blocks';
import { stampIds } from '../../engine/import/convert';
import { readToggles } from '../../engine/import/toggles';
import { PLAIN_LUA } from '../../engine/import/types';
import { without } from '../../model/fields';
import { KINDS, isValue, type Kind, type Stored } from '../../model/kinds';
import { firstTurns } from '../../model/turns';
import { STARTER_PRESETS } from '../../model/settings';
import type { ModelRef } from '../../connectors/assignment';
import { OPENING_MESSAGES, type TranslateSwitches } from '../../model/chat';
import type { IllustrateSwitches } from '../../model/illustration';
import type { Prompt, PromptSort } from '../../model/prompt';
import type { ApiResult } from '../api';
import { setAccountTaskModel } from '../models/assignment';
import { accountSettings } from '../account-settings';
import { setIllustrate, setTranslate } from '../library/characters';
import type { ObjectStore } from './store';

// Fixed, so every device, and every read of an old backup, upgrades one connection to the same value: a restore
// carried on after a stop compares what it wrote with the backup's copy.
const ACCOUNT = 'account-1';
const GROUP = 'group-1';

// Upgrade every decrypted value/backup row before reading. Null means current.
// Never retire steps: E2E data can keep any old shape until a client opens it.
export function upgradeValue(kind: string, value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  if (kind === 'connection') return upgradeConnection(value);
  if (kind === 'character') return upgradeCharacter(value);
  if (kind === 'module') return upgradeModule(value);
  if (kind === 'memory') return upgradeMemory(value);
  // Older summaries know the last line alone. Only a full display can supply its speaker and the line before it.
  if (kind === 'summary' && typeof value.count === 'number' && value.count >= OPENING_MESSAGES && !('opening' in value)) return { ...value, opening: null };
  if (kind === 'stream' && !('calibration' in value)) return { ...value, calibration: unavailableCalibration('historical') };
  if (kind === 'toolfile' && !('format' in value)) return { ...value, format: 'json' };
  if (kind === 'ledger') return upgradeLedger(value);
  if (kind === 'settings') return upgradeSettings(value);
  return null;
}

// A row from outside, a backup's line or a chat file's, upgraded and checked; null for one that is not a stored object.
export function readRow(line: unknown): Stored<Kind> | null {
  if (!isRecord(line) || typeof line.kind !== 'string' || !Object.hasOwn(KINDS, line.kind)) return null;
  const value = upgradeValue(line.kind, line.value) ?? line.value;
  const { id, parent, rev } = line;
  if (typeof id !== 'string' || (parent !== null && typeof parent !== 'string') || typeof rev !== 'number' || !Number.isFinite(rev) || !isValue(line.kind as Kind, value)) return null;
  return { ...line, id, kind: line.kind as Kind, parent, rev, value };
}

function upgradeSettings(value: Record<string, unknown>) {
  let upgraded: Record<string, unknown> | null = null;
  for (const step of [presetsHoldAll, presetsNameMode, callsNameRoute, speechParts('speech')]) upgraded = step(upgraded ?? value) ?? upgraded;
  return upgraded;
}

// Until 2026-11-30 음성 read the whole message or, with quotes on, its dialogue alone; parts now names what is read.
// An app from before still writes quotes.
const speechParts = (field: 'speech' | 'ownSpeech') => (value: Record<string, unknown>) => {
  const switches = value[field];
  if (!isRecord(switches) || !('quotes' in switches)) return null;
  return { ...value, [field]: { ...without(switches, 'quotes'), ...(switches.quotes === true && { parts: ['dialogue'] }) } };
};

// Until 2026-11-22 직접 요청 was a switch of its own; with the proxy, where calls leave from became one choice.
// An app from before still writes the switch, and one it turned on is the later word.
function callsNameRoute(value: Record<string, unknown>) {
  return 'browserCalls' in value ? { ...without(value, 'browserCalls'), calls: 'browser' } : null;
}

// Until 2026-11-13 the starter presets were the app's and looks held only the account's own; presets now hold them all.
// An app from before still writes looks beside presets, so what it adds joins them.
function presetsHoldAll(value: Record<string, unknown>) {
  if (!Array.isArray(value.looks)) return null;
  const { looks, ...rest } = value;
  const kept = (Array.isArray(rest.presets) ? rest.presets : STARTER_PRESETS) as { id: unknown }[];
  return { ...rest, presets: [...kept, ...(looks as { id: unknown }[]).filter((look) => !kept.some(({ id }) => id === look.id))] };
}

// Until 2026-11-13 a look's light or dark was its theme; theme came to mean the app's whole look, and that its mode.
// An app from before still writes theme.
function presetsNameMode(value: Record<string, unknown>) {
  const old = (preset: unknown): preset is { look: Record<string, unknown> } => isRecord(preset) && isRecord(preset.look) && 'theme' in preset.look;
  if (!Array.isArray(value.presets) || !value.presets.some(old)) return null;
  return { ...value, presets: value.presets.map((preset: unknown) => (old(preset) ? { ...preset, look: { mode: preset.look.theme, ...without(preset.look, 'theme') } } : preset)) };
}

// A connection saved before pools held one secret, and the name of who signed in.
function upgradeConnection(value: Record<string, unknown>) {
  if (typeof value.secret !== 'string' || 'accounts' in value) return null;
  const { secret, account, ...rest } = value;
  const pool = CONNECTION_TYPES.some((type) => type.id === rest.type && type.pool);
  return { ...rest, accounts: [{ id: ACCOUNT, secret, ...(typeof account === 'string' && { name: account }) }], turns: pool ? firstTurns(GROUP, ACCOUNT) : null };
}

// A character's pack is its card.
const onCard = (step: (pack: Record<string, unknown>) => Record<string, unknown> | null) => (value: Record<string, unknown>) => {
  const card = isRecord(value.card) ? step(value.card) : null;
  return card && { ...value, card };
};

// Each in turn, so a character stored before several upgrades takes them all. statusIds reads the ids scriptIds
// gives.
function upgradeCharacter(value: Record<string, unknown>) {
  let upgraded: Record<string, unknown> | null = null;
  for (const step of [dropTranslate, translationsByText, translationsApart, onCard(scriptIds), statusIds, dropKeepStatus, onCard(luaSteps), onCard(effectsRead), onCard(togglesRead), dropPictureHeight, onCard(additionalText), speechParts('ownSpeech'), ownVoice]) upgraded = step(upgraded ?? value) ?? upgraded;
  return upgraded;
}

// Until 2026-11-30 a character's voice was one of its own switches, read only while it kept them; it is now the
// character's own. An app from before still writes it there, and one it wrote is the later word.
function ownVoice(value: Record<string, unknown>) {
  const switches = value.ownSpeech;
  if (!isRecord(switches) || !('voice' in switches)) return null;
  return { ...value, ownSpeech: without(switches, 'voice'), voices: { ...(isRecord(value.voices) ? value.voices : {}), voice: switches.voice } };
}

function upgradeModule(value: Record<string, unknown>) {
  let upgraded: Record<string, unknown> | null = null;
  for (const step of [scriptIds, luaSteps, effectsRead, togglesRead]) upgraded = step(upgraded ?? value) ?? upgraded;
  return upgraded;
}

// Until 2026-10-06 every character kept its own translation switches in translate; the shared ones replaced them
// (design §6.3).
function dropTranslate(value: Record<string, unknown>) {
  return 'translate' in value ? without(value, 'translate') : null;
}

// Until 2026-10-07 only greetings were translated on the character, in greetingTranslations by greeting.
function translationsByText(value: Record<string, unknown>) {
  if (!Array.isArray(value.greetingTranslations)) return null;
  const { greetingTranslations, ...rest } = value;
  return { ...rest, translations: greetingTranslations.map(({ greeting, ...each }: { greeting: string }) => ({ source: greeting, ...each })) };
}

// Until 2026-12-21 one list, translations, held both the card's texts as its editor translated them and its greetings
// as a new chat did, and a new chat showed either as its greeting's translation: the editor's, made of the card's text
// as written, as if it were of the greeting displayed. The editor translated every text of the card at once, so a list
// of the card's greetings alone came from its chats and stays theirs; any other holds the editor's, and none of it is
// shown by a chat again. An app from before still writes translations, and what it writes is the later word.
function translationsApart(value: Record<string, unknown>) {
  if (!Array.isArray(value.translations)) return null;
  const { translations, ...rest } = value;
  const made = translations as { source: string; language: string }[];
  if (made.length === 0) return rest;
  const greetings: unknown[] = isRecord(value.card) && Array.isArray(value.card.greetings) ? value.card.greetings : [];
  const field = made.every(({ source }) => greetings.includes(source)) ? 'openingTranslations' : 'cardTranslations';
  const held = (Array.isArray(rest[field]) ? rest[field] : []) as typeof made;
  return { ...rest, [field]: [...held.filter((each) => !made.some((later) => later.source === each.source && later.language === each.language)), ...made] };
}

// Until 2026-10-08 a pack's scripts had no ids.
function scriptIds(pack: Record<string, unknown>) {
  const { regex, triggers } = pack;
  if (!Array.isArray(regex) || !Array.isArray(triggers)) return null;
  const stamped = stampIds({ regex, triggers });
  const same = stamped.regex.every((script, place) => script === regex[place]) && stamped.triggers.every((trigger, place) => trigger === triggers[place]);
  return same ? null : { ...pack, ...stamped };
}

// A block effect this app did not run was stored opaque with its source, which is read again once the app runs it.
function effectsRead(pack: Record<string, unknown>) {
  if (!Array.isArray(pack.triggers)) return null;
  let changed = false;
  const triggers = pack.triggers.map((trigger: unknown) => {
    if (!isRecord(trigger) || !Array.isArray(trigger.effects)) return trigger;
    const effects = reparsed(trigger.effects as BlockEffect[]);
    if (!effects) return trigger;
    changed = true;
    return { ...trigger, effects };
  });
  return changed ? { ...pack, triggers } : null;
}

// Until 2026-11-09 a Lua trigger kept only its code: its type, conditions and later effects were lost at import.
function luaSteps(pack: Record<string, unknown>) {
  const bare = (trigger: unknown) => isRecord(trigger) && trigger.kind === 'lua' && !('effects' in trigger);
  if (!Array.isArray(pack.triggers) || !pack.triggers.some(bare)) return null;
  return { ...pack, triggers: pack.triggers.map((trigger: unknown) => (bare(trigger) ? { ...(trigger as Record<string, unknown>), ...PLAIN_LUA } : trigger)) };
}

// Until 2026-10-15 a pack kept its toggles as Risu's text, read on every use.
function togglesRead(pack: Record<string, unknown>) {
  return typeof pack.toggles === 'string' ? { ...pack, toggles: readToggles(pack.toggles) } : null;
}

// Until 2026-10-08 상태창 지정 named display scripts by their place in card.regex. A tab still on that build may add a
// place to ids already upgraded, so each is read alone, through the card as it stands now.
function statusIds(value: Record<string, unknown>) {
  const marks = value.statusScripts;
  if (!Array.isArray(marks) || !marks.some((mark) => typeof mark === 'number')) return null;
  const regex: unknown[] = isRecord(value.card) && Array.isArray(value.card.regex) ? value.card.regex : [];
  const ids = marks.flatMap((mark: unknown) => {
    if (typeof mark !== 'number') return [mark];
    const script = regex[mark];
    return isRecord(script) && typeof script.id === 'string' ? [script.id] : [];
  });
  return { ...value, statusScripts: [...new Set(ids)] };
}

// Until 2026-10-09 옆에 두기 could keep 상태 in the story's margin.
function dropKeepStatus(value: Record<string, unknown>) {
  return 'keepStatus' in value ? without(value, 'keepStatus') : null;
}

// Until 2026-10-17 이미지 크기 capped a picture's height (pictures.most), which says nothing about the width cap that
// replaced it.
function dropPictureHeight(value: Record<string, unknown>) {
  if (!isRecord(value.pictures) || !('most' in value.pictures)) return null;
  const pictures = without(value.pictures, 'most');
  return Object.keys(pictures).length ? { ...value, pictures } : without(value, 'pictures');
}

// Until 2026-11-09 a card dropped Risu's additionalText.
function additionalText(card: Record<string, unknown>) {
  return typeof card.additionalText !== 'string' ? { ...card, additionalText: '' } : null;
}

function upgradeLedger(value: Record<string, unknown>) {
  let upgraded: Record<string, unknown> | null = null;
  for (const step of [ledgerCalibration, ledgerPurpose]) upgraded = step(upgraded ?? value) ?? upgraded;
  return upgraded;
}

function ledgerCalibration(value: Record<string, unknown>) {
  return value.type === 'call' && isRecord(value.call) && !('calibration' in value.call) ? { ...value, call: { ...value.call, calibration: unavailableCalibration('historical') } } : null;
}

// Until 2026-11-12 a call's row kept no purpose; a purpose found later is booked in a row of its own (model/usage Ledger).
function ledgerPurpose(value: Record<string, unknown>) {
  return (value.type === 'call' || value.type === 'input-refusal') && !('purpose' in value) ? { ...value, purpose: null } : null;
}

// Until 2026-10-08 a chat's memory held no chapters.
function upgradeMemory(value: Record<string, unknown>) {
  return 'chapters' in value ? null : { ...value, chapters: [] };
}

// Until 2026-11-08 a task's model was chosen in its task prompt; now its feature's settings hold it (an agent's stays
// in its prompt). Every layer running a prompt that holds one takes that model where the layer has none: 공용's
// switches and settings through the prompt they choose, else the task's default prompt, and each character's own 번역
// and 삽화 the same way. Then the prompt loses it, used or not. Run again, after a stop between its writes too, it
// lands the same; a write that fails ends it until the next run. upgradeValue has no prompt step: this is the move's
// one owner, run on held objects.
export async function moveTaskModels(store: ObjectStore): Promise<void> {
  const held = new Map(
    store.list('prompt').flatMap(({ id, value }) => {
      const { model } = value as { model?: ModelRef };
      return value.task !== undefined && value.task !== 'agent' && model ? [[id, { task: value.task, model }] as const] : [];
    }),
  );
  if (!held.size) return;
  const modelOf = (task: PromptSort, prompt: string | undefined) => {
    const found = prompt === undefined ? undefined : held.get(prompt);
    return found?.task === task ? found.model : undefined;
  };
  const settings = accountSettings(store);
  const translate = (switches: TranslateSwitches | undefined) => (switches?.model ? undefined : modelOf('translate', switches?.prompt ?? settings.translatePrompt));
  const illustrate = (switches: IllustrateSwitches | undefined) => (switches?.sceneModel ? undefined : modelOf('illustrate', switches?.prompt ?? settings.illustratePrompt));
  const writes: (() => Promise<ApiResult<unknown>>)[] = [];
  const shared = { translate: translate(settings.translate), illustrate: illustrate(settings.illustrate) };
  if (shared.translate) writes.push(() => setTranslate(store, null, { model: shared.translate }));
  if (shared.illustrate) writes.push(() => setIllustrate(store, null, { sceneModel: shared.illustrate }));
  for (const [task, prompt, model] of [['memory', settings.memoryPrompt, settings.memoryModel], ['mascot', settings.mascotPrompt, settings.mascotModel], ['preread', settings.prereadPrompt, settings.prereadModel]] as const) {
    const moved = model ? undefined : modelOf(task, prompt);
    if (moved) writes.push(() => setAccountTaskModel(store, task, moved));
  }
  for (const { id, value } of store.list('character')) {
    const own = { translate: value.ownTranslate && translate(value.ownTranslate), illustrate: value.ownIllustrate && illustrate(value.ownIllustrate) };
    if (own.translate) writes.push(() => setTranslate(store, id, { model: own.translate }));
    if (own.illustrate) writes.push(() => setIllustrate(store, id, { sceneModel: own.illustrate }));
  }
  for (const id of held.keys()) writes.push(() => store.update('prompt', id, (current) => without(current as Prompt & { model?: ModelRef }, 'model')));
  for (const write of writes) if (!(await write()).ok) return;
}

// Batch write back upgraded held copies, merging with current values so concurrent edits survive.
// Later-loaded memory upgrades persist on their next change. Failures stay silent: the next read upgrades again.
export async function saveUpgraded(store: ObjectStore): Promise<void> {
  // A summary is regenerated on opening its chat. Rewriting every old one here would upload empty previews.
  const rewrites = store.takeUpgraded().filter(({ kind }) => kind !== 'ledger' && kind !== 'summary').map(({ id }) => ({ type: 'rewrite' as const, id }));
  if (rewrites.length) await store.batch(rewrites);
}
