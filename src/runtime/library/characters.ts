import { assetType, blankCard, imageType } from '../../engine/import/card';
import { isVideo, type AssetUse } from '../../engine/assets';
import { add, counted, type Tally } from '../../engine/import/convert';
import { unfiled } from '../../engine/import/status';
import { UNSUPPORTED_KINDS, type Card, type Imported, type Pack, type Picture, type Unsupported } from '../../engine/import/types';
import type { Translation, TranslateSwitches } from '../../model/chat';
import type { IllustrateSwitches, Rung } from '../../model/illustration';
import type { CharacterVoices, SpeechRole, SpeechSwitches, SpeechVoices } from '../../model/speech';
import type { Stored, Values } from '../../model/kinds';
import { readableTexts, STARTER_AVATAR_ID, STARTER_CHARACTER_ID, type Asset, type Avatar, type Backdrop, type Character, type Lore, type Pictures } from '../../model/library';
import { likenessId, type Likeness } from '../../model/likeness';
import type { ToggleValues } from '../../model/prompt';
import { ORDER_ID, putBack, rearrange, toFront } from '../../model/order';
import { stateShownWith, type StateShow } from '../../model/status';
import { ROLES_MOST } from '../../tool-api/limits';
import type { ApiResult } from '../api';
import { saveEach, type Files } from '../files/files';
import { thumbnail } from '../files/picture';
import { markDeleted } from './removal';
import { without } from '../../model/fields';
import type { ObjectStore } from '../store/store';
import { accountSettings, changeSettings } from '../account-settings';
import type { Write } from '../store/object-writes';

export type Progress = (step: { kind: 'picture' } | { kind: 'assets' | 'original' | 'saving'; done: number; total: number }) => void;

type Owned = { avatar: Avatar | null; assets: Asset[]; lore: Lore[]; likeness: Likeness | null };

// Write owned rows, move chat roots, then character: only complete characters become skippable on retry.
// store.commit packs backward so roots share the character request unless count/bytes push them out.
// unheld leaves chat leases/summaries to runtime/import/move until publication; id/chats refer to its staged rows.
export async function addCharacter(store: ObjectStore, character: Character, { avatar, assets, lore, likeness }: Owned, progress: Progress, { id = crypto.randomUUID(), chats = [] }: { id?: string; chats?: Write[] } = {}): Promise<ApiResult<string>> {
  const owned = <K extends 'avatar' | 'asset' | 'lore'>(kind: K, value: Values[K]): Write => ({ type: 'create', kind, id: crypto.randomUUID(), parent: id, value });
  const writes: Write[] = [
    { type: 'create', kind: 'character', id, parent: null, value: { ...character, changed: Date.now() } },
    ...(avatar ? [owned('avatar', avatar)] : []),
    ...assets.map((asset) => owned('asset', asset)),
    ...lore.map((entry) => owned('lore', entry)),
    ...(likeness ? [{ type: 'create' as const, kind: 'likeness' as const, id: likenessId(id), parent: id, value: likeness }] : []),
    ...chats,
  ];
  let done = 0;
  progress({ kind: 'saving', done, total: writes.length });
  const result = await store.batch(writes, () => progress({ kind: 'saving', done: ++done, total: writes.length }), { unheld: true });
  return result.ok ? { ok: true, data: id } : result;
}

// unsupported: the assets not kept, counted by why (engine/import types), the parser's own counts apart.
// Both import entrances use faceless for thumbnail failures and refused uploads, not absent source pictures.
export type ImportedCharacter = { id: string; unsupported: Unsupported; faceless: boolean };

// A background is drawn as a picture only (a CSS background), as Risu draws it.
const typeFor = (use: AssetUse | undefined, typeOf: (bytes: Uint8Array) => string | null) => (use ? imageType : typeOf);

// typeOf null skips a file; inlays allow pictures/signatures only.
export async function saveAssets(files: Files, assets: Imported['assets'], progress: Progress, typeOf: (bytes: Uint8Array) => string | null = assetType, signal?: AbortSignal): Promise<ApiResult<{ kept: Asset[]; unsupported: Unsupported }>> {
  const tally: Tally = new Map();
  const saved = await saveEach(files, assets, ({ name, use }, bytes) => {
    const type = bytes && typeFor(use, typeOf)(bytes);
    if (!bytes) add(tally, 'missing-asset');
    else if (!type) add(tally, 'unsupported-file');
    return type ? { name, type, ...(use && { use }) } : null;
  }, (done) => progress({ kind: 'assets', done, total: assets.length }), signal);
  if (!saved.ok) return saved;
  const kept = saved.data.flatMap(({ value, size, file }): Asset[] => {
    if (file) return [{ ...value, size, file }];
    add(tally, isVideo(value.type) ? 'refused-video' : 'refused-picture');
    return [];
  });
  return { ok: true, data: { kept, unsupported: counted(UNSUPPORTED_KINDS, tally) } };
}

// A picture whose thumbnail cannot be made, and one the server refuses: too large, blocked, or past the account's
// picture cap (runtime/files/files Files.save).
const FACELESS = new Set(['picture-unreadable', 'picture-refused']);

async function savedAvatar(files: Files, picture: Picture): Promise<ApiResult<Avatar>> {
  const thumb = await thumbnail(picture).catch(() => null);
  if (thumb === null) return { ok: false, error: 'picture-unreadable' };
  const saved = await files.save([picture.bytes]);
  if (!saved.ok) return saved;
  const [file] = saved.data;
  return file ? { ok: true, data: { type: picture.type, size: picture.bytes.length, thumb, file } } : { ok: false, error: 'picture-refused' };
}

// The old file stays held: a copy (copyCharacter) may still name it, so only the sweep after a removal for good weighs
// it (runtime/files/files).
export type Starter = { name: string; description: string; greeting: string; picture: () => Promise<Uint8Array<ArrayBuffer>> };

// The character a new account starts with. Hers once: an account that held anything before never gets her, and one
// that deleted her keeps her gone. Without her picture she still talks.
export async function addStarter(store: ObjectStore, files: Files, { name, description, greeting, picture }: Starter): Promise<ApiResult<string>> {
  if (store.get('character', STARTER_CHARACTER_ID)) return { ok: true, data: STARTER_CHARACTER_ID };
  const added = await addCharacter(store, { card: { ...blankCard(name), description, greetings: [greeting] }, folder: null, loreFolders: [] }, { avatar: null, assets: [], lore: [], likeness: null }, () => {}, { id: STARTER_CHARACTER_ID });
  if (!added.ok) return added;
  const portrait = async () => {
    const bytes = await picture();
    const type = imageType(bytes);
    const saved = type && (await savedAvatar(files, { bytes, type }));
    if (saved && saved.ok) await store.create('avatar', saved.data, { parent: STARTER_CHARACTER_ID, id: STARTER_AVATAR_ID });
  };
  void portrait().catch(() => {});
  return added;
}

export async function setAvatar(store: ObjectStore, files: Files, id: string, bytes: Uint8Array<ArrayBuffer>): Promise<ApiResult<Stored<'avatar'>>> {
  if (!store.get('character', id)) return { ok: false, error: 'gone' };
  const type = imageType(bytes);
  if (!type) return { ok: false, error: 'picture-unreadable' };
  const saved = await savedAvatar(files, { bytes, type });
  if (!saved.ok) return saved;
  const held = store.children('avatar', id)[0];
  return held ? store.update('avatar', held.id, () => saved.data) : store.create('avatar', saved.data, { parent: id });
}

// A character's own assets as a tool reads them (Hazelle.Card), its backgrounds left out.
export const cardAssets = (store: ObjectStore, character: string) => store.children('asset', character).filter(({ value }) => !value.use);

// owner: the character or module the files join, each named by its file's name without the extension; use: a
// character's backgrounds.
export async function addAssets(store: ObjectStore, files: Files, owner: string, picked: Pick<File, 'name' | 'arrayBuffer'>[], use?: AssetUse): Promise<ApiResult<{ added: number; unsupported: Unsupported }>> {
  const assets = picked.map((file) => ({ name: file.name.replace(/\.[^.]+$/, '') || file.name, read: async () => new Uint8Array(await file.arrayBuffer()), ...(use && { use }) }));
  const saved = await saveAssets(files, assets, () => {});
  if (!saved.ok) return saved;
  const { kept, unsupported } = saved.data;
  if (kept.length) {
    const written = await store.batch(kept.map((asset): Write => ({ type: 'create', kind: 'asset', id: crypto.randomUUID(), parent: owner, value: asset })));
    if (!written.ok) return written;
  }
  return { ok: true, data: { added: kept.length, unsupported } };
}

// The name stays, so what the bot's text shows by it becomes the new file. The old file stays held, as for setAvatar.
export async function replaceAsset(store: ObjectStore, files: Files, id: string, bytes: Uint8Array<ArrayBuffer>): Promise<ApiResult<Stored<'asset'>>> {
  const type = typeFor(store.get('asset', id)?.value.use, assetType)(bytes);
  if (!type) return { ok: false, error: 'picture-unreadable' };
  const saved = await files.save([bytes]);
  if (!saved.ok) return saved;
  const [file] = saved.data;
  return file ? store.update('asset', id, (current) => ({ ...current, type, size: bytes.length, file })) : { ok: false, error: 'picture-refused' };
}

export const renameAsset = (store: ObjectStore, id: string, name: string) => store.update('asset', id, (current) => ({ ...current, name }));
// The files stay held, as for setAvatar. removed: what restoreAssets brings back.
export async function removeAssets(store: ObjectStore, ids: readonly string[]): Promise<ApiResult<Stored<'asset'>[]>> {
  const removed = ids.flatMap((id) => store.get('asset', id) ?? []);
  const written = await store.batch(removed.map(({ id }): Write => ({ type: 'remove', id })));
  return written.ok ? { ok: true, data: removed } : written;
}

export const restoreAssets = (store: ObjectStore, removed: readonly Stored<'asset'>[]) =>
  store.batch(removed.map(({ id, kind, parent, value }): Write => ({ type: 'restore', id, kind, parent, value })));

// A moved character's id is already named by its staged entries; chats: their roots (runtime/chat/chat-log chatWrites) and
// their folders.
type Brought = { id: string; folder: string | null; risu: string; toggles: ToggleValues; chats: Write[] };

// modules: those on for it: a moved character's, the ids its Risu modules were moved to (runtime/import/move), or a card file's
// bundled ones, saved before it (runtime/export/card-file).
export async function importCharacter(
  store: ObjectStore,
  files: Files,
  { card, lore, loreFolders, assets, own = null }: Pick<Imported, 'card' | 'lore' | 'loreFolders' | 'assets'> & Partial<Pick<Imported, 'own'>>,
  picture: Picture | null,
  progress: Progress,
  brought?: Brought,
  modules: string[] = [],
): Promise<ApiResult<ImportedCharacter>> {
  let avatar: Avatar | null = null;
  if (picture) {
    progress({ kind: 'picture' });
    const saved = await savedAvatar(files, picture);
    if (!saved.ok && !FACELESS.has(saved.error)) return saved;
    if (saved.ok) avatar = saved.data;
  }
  const stored = await saveAssets(files, assets, progress);
  if (!stored.ok) return stored;
  const { kept, unsupported } = stored.data;
  const folders = loreFolders.map((name) => ({ id: crypto.randomUUID(), name }));
  const entries = lore.map((entry) => ({ ...entry, folder: entry.folder === null ? null : folders[entry.folder]!.id }));
  const character: Character = { card: unfiled(card, folders.map(({ id }) => id)), folder: brought?.folder ?? null, loreFolders: folders, ...own?.character, ...(brought && { risu: brought.risu }), ...(modules.length > 0 && { modules }), ...(brought && Object.keys(brought.toggles).length > 0 && { toggles: brought.toggles }) };
  const likeness = own?.likeness ? { ...own.likeness, receipt: null } : null;
  const added = await addCharacter(store, character, { avatar, assets: kept, lore: entries, likeness }, progress, brought && { id: brought.id, chats: brought.chats });
  return added.ok ? { ok: true, data: { id: added.data, unsupported, faceless: picture !== null && avatar === null } } : added;
}

// Copies share stored files/profiles but leave chats and alias with the original; never pay to regenerate copied profiles.
export async function copyCharacter(store: ObjectStore, id: string, name: string, progress: Progress): Promise<ApiResult<string>> {
  const failed = await store.pull();
  if (failed) return failed;
  const original = store.get('character', id)?.value;
  if (!original) return { ok: false, error: 'gone' };
  const owned = {
    avatar: store.children('avatar', id)[0]?.value ?? null,
    assets: store.children('asset', id).map((asset) => asset.value),
    lore: store.children('lore', id).map((entry) => entry.value),
    likeness: store.get('likeness', likenessId(id))?.value ?? null,
  };
  return addCharacter(store, { ...without(original, 'alias'), card: { ...original.card, name }, origin: { id, name: original.card.name } }, owned, progress);
}

export const createCharacter = (store: ObjectStore, name: string, id: string) =>
  addCharacter(store, { card: blankCard(name), folder: null, loreFolders: [] }, { avatar: null, assets: [], lore: [], likeness: null }, () => {}, { id });

export const setDeleted = (store: ObjectStore, id: string, at: number | null) => markDeleted(store, 'character', id, at);

export type CharacterText = Omit<Card, keyof Pack> & { alias: string };

// Only the fields given, the card's merged into the current card, so an edit to another field on another device
// survives.
export function editCharacter(store: ObjectStore, id: string, { alias, ...card }: Partial<CharacterText>): Promise<ApiResult<Stored<'character'>>> {
  return store.update('character', id, (current) => ({ ...current, ...(alias === undefined ? {} : { alias }), card: { ...current.card, ...card }, changed: Date.now() }));
}

// Only the fields given; undefined removes one, back to its default, and a record left empty goes.
function patched<K extends 'pictures' | 'backdrop'>(current: Character, field: K, patch: Partial<NonNullable<Character[K]>>): Character {
  const merged = Object.fromEntries(Object.entries({ ...current[field], ...patch }).filter(([, value]) => value !== undefined));
  return Object.keys(merged).length ? { ...current, [field]: merged } : without(current, field);
}

export const setPictures = (store: ObjectStore, id: string, patch: Partial<Pictures>): Promise<ApiResult<Stored<'character'>>> => store.update('character', id, (current) => patched(current, 'pictures', patch));

export const setBackdrop = (store: ObjectStore, id: string, patch: Partial<Backdrop>): Promise<ApiResult<Stored<'character'>>> => store.update('character', id, (current) => patched(current, 'backdrop', patch));

// null: back to the device's look.
export const setLook = (store: ObjectStore, id: string, look: string | null): Promise<ApiResult<Stored<'character'>>> =>
  store.update('character', id, (current) => (look === null ? without(current, 'look') : { ...current, look }));

export function setDecor(store: ObjectStore, id: string, decor: boolean): Promise<ApiResult<Stored<'character'>>> {
  return store.update('character', id, (current) => ({ ...current, decor }));
}

// 상태창 folded, pinned or switched to another view in one of its chats holds in all of them.
export const showState = (store: ObjectStore, id: string, change: StateShow): Promise<ApiResult<Stored<'character'>>> =>
  store.update('character', id, (current) => ({ ...current, stateShown: stateShownWith(current.stateShown ?? {}, change) }));

export function setStatusScript(store: ObjectStore, id: string, script: string, on: boolean): Promise<ApiResult<Stored<'character'>>> {
  return store.update('character', id, (current) => {
    const rest = (current.statusScripts ?? []).filter((each) => each !== script);
    return { ...current, statusScripts: on ? [...rest, script] : rest };
  });
}

export const setWrites = (field: 'cardWrites' | 'scriptWrites') => (store: ObjectStore, id: string, on: boolean): Promise<ApiResult<Stored<'character'>>> =>
  store.update('character', id, (current) => (current.deleted === undefined ? { ...current, [field]: on } : null));

export function setKeepThoughts(store: ObjectStore, id: string, keep: boolean): Promise<ApiResult<Stored<'character'>>> {
  return store.update('character', id, (current) => (keep ? { ...current, keepThoughts: true } : without(current, 'keepThoughts')));
}

// Toggle values for a character's chats, or with character null for 캐릭터 없이's, over the ones held.
export function setToggleValues(store: ObjectStore, character: string | null, values: ToggleValues): Promise<ApiResult<Stored<'character'> | Stored<'settings'>>> {
  if (character === null) return changeSettings(store, (current) => ({ ...current, toggles: { ...current.toggles, ...values } }));
  return store.update('character', character, (current) => ({ ...current, toggles: { ...current.toggles, ...values } }));
}

// Seed the pre-existing displayed order once so shipping manual order does not move the rail.
// A concurrent device's seed wins.
export async function seedOrder(store: ObjectStore, ids: string[]): Promise<void> {
  if (store.get('order', ORDER_ID)) return;
  await store.upsert('order', (current) => current ?? { ids });
}

export const setOrder = (store: ObjectStore, sequence: string[]) => store.upsert('order', (current) => ({ ids: rearrange(current?.ids ?? [], sequence) }));

export const orderFirst = (store: ObjectStore, ids: string[]) => store.upsert('order', (current) => ({ ids: toFront(current?.ids ?? [], ids) }));

// orderFirst taken back: before, the order as it stood.
export const orderBack = (store: ObjectStore, before: readonly string[], ids: string[]) => store.upsert('order', (current) => ({ ids: putBack(current?.ids ?? [], before, ids) }));

function listInSettings(store: ObjectStore, list: 'pinnedToggles' | 'hiddenTools', key: string, listed: boolean): Promise<ApiResult<Stored<'settings'>>> {
  return changeSettings(store, (current) => {
    const keys = (current[list] ?? []).filter((each) => each !== key);
    if (listed) keys.push(key);
    return keys.length ? { ...current, [list]: keys } : without(current, list);
  });
}

export const pinToggle = (store: ObjectStore, key: string, pinned: boolean) => listInSettings(store, 'pinnedToggles', key, pinned);

export const setPinnedTogglesSpread = (store: ObjectStore, spread: boolean) =>
  changeSettings(store, (current) => (spread ? { ...current, pinnedTogglesSpread: true } : without(current, 'pinnedTogglesSpread')));

export const hideTool = (store: ObjectStore, key: string, hidden: boolean) => listInSettings(store, 'hiddenTools', key, hidden);

// sequence: this chat's tools; a plugin only other chats have keeps its slot.
export const setToolOrder = (store: ObjectStore, sequence: string[]) =>
  changeSettings(store, (current) => ({ ...current, toolOrder: rearrange(current.toolOrder ?? [], sequence) }));

// What a switch not stored reads as. Switches stored before 반전 모드, the languages, the prompt choice and ofSource
// existed hold none of those, and read as these.
const TRANSLATE_DEFAULTS = { replies: false, input: false, reverse: false, original: false, ofSource: false, replyLanguage: 'Korean', inputLanguage: 'English' };

// 번역's and 삽화's switches: shared by every chat (Settings), or a character's own copy in their place (캐릭터별 설정).
const OWN = { translate: 'ownTranslate', illustrate: 'ownIllustrate', speech: 'ownSpeech' } as const;
type Scoped = keyof typeof OWN;
type SwitchesOf = { translate: TranslateSwitches; illustrate: IllustrateSwitches; speech: SpeechSwitches };
const FILL: { [S in Scoped]: (saved: SwitchesOf[S] | undefined, change?: Partial<SwitchesOf[S]>) => SwitchesOf[S] } = {
  translate: (saved, change = {}) => ({ replies: TRANSLATE_DEFAULTS.replies, input: TRANSLATE_DEFAULTS.input, ...saved, ...change }),
  illustrate: (saved, change = {}) => ({ ...saved, ...change }),
  speech: (saved, change = {}) => ({ ...saved, ...change }),
};

// What a character's own switches start from: the shared ones, but for the voices, which stay the character's own
// whether or not it keeps its switches (Character.voices).
const OWN_FROM: { [S in Scoped]: (shared: SwitchesOf[S]) => SwitchesOf[S] } = {
  translate: (shared) => shared,
  illustrate: (shared) => shared,
  speech: (shared) => without(without(shared as SwitchesOf['speech'] & SpeechVoices, 'voice'), 'narrator'),
};

function scoped<S extends Scoped>(store: Pick<ObjectStore, 'get'>, character: string | null, scope: S): { switches: SwitchesOf[S] | undefined; own: boolean } {
  const own = character === null ? undefined : (store.get('character', character)?.value[OWN[scope]] as SwitchesOf[S] | undefined);
  return { switches: own ?? (accountSettings(store)[scope] as SwitchesOf[S] | undefined), own: own !== undefined };
}

// Only the switches given, merged into the ones a chat of character reads: its own, or else the shared ones. A field
// given as undefined goes back to its default.
function setScoped<S extends Scoped>(store: ObjectStore, character: string | null, scope: S, change: Partial<SwitchesOf[S]>): Promise<ApiResult<Stored<'character'> | Stored<'settings'>>> {
  const fill = FILL[scope] as (saved: SwitchesOf[S] | undefined, change?: Partial<SwitchesOf[S]>) => SwitchesOf[S];
  const own = OWN[scope];
  if (character !== null && store.get('character', character)?.value[own]) {
    return store.update('character', character, (current) => ({ ...current, [own]: fill(current[own] as SwitchesOf[S], change) }));
  }
  return changeSettings(store, (current) => ({ ...current, [scope]: fill(current[scope] as SwitchesOf[S] | undefined, change) }));
}

// A scoped editor's first change takes the shared values and applies the edit in a single character write.
// null removes the override, so a later shared change reaches this character again.
export function setCharacterTask<S extends Scoped>(store: ObjectStore, character: string, scope: S, change: Partial<SwitchesOf[S]> | null): Promise<ApiResult<Stored<'character'>>> {
  const key = OWN[scope];
  if (change === null) return store.update('character', character, (current) => without(current, key));
  const fill = FILL[scope] as (saved: SwitchesOf[S] | undefined, change?: Partial<SwitchesOf[S]>) => SwitchesOf[S];
  const shared = fill(accountSettings(store)[scope] as SwitchesOf[S] | undefined);
  const copy = (OWN_FROM[scope] as (shared: SwitchesOf[S]) => SwitchesOf[S])(shared);
  return store.update('character', character, (current) => ({ ...current, [key]: fill((current[key] as SwitchesOf[S] | undefined) ?? copy, change) }));
}

// Reverse disables input translation regardless of saved input. Absent prompt follows the account translation default,
// absent model the chat's 보조 모델. Readers must still apply the feature switch (runtime/tasks/features chatTranslate).
export type TranslateSetup = typeof TRANSLATE_DEFAULTS & Pick<TranslateSwitches, 'prompt' | 'model'> & { own: boolean };

export function translateSwitches(store: Pick<ObjectStore, 'get'>, character: string | null): TranslateSetup {
  const { switches: held, own } = scoped(store, character, 'translate');
  const switches = { ...TRANSLATE_DEFAULTS, ...held };
  return { ...switches, input: switches.input && !switches.reverse, own };
}

export const setTranslate = (store: ObjectStore, character: string | null, change: Partial<TranslateSwitches>) => setScoped(store, character, 'translate', change);

export const setOwnTranslate = (store: ObjectStore, character: string, own: boolean) => setCharacterTask(store, character, 'translate', own ? {} : null);

// Absent auto, spend, pov and comic are off; an absent ladder draws one picture. A chat reads them through 기능 (runtime/tasks/features chatIllustrate).
export type IllustrateSetup = Omit<IllustrateSwitches, 'auto' | 'spend' | 'ladder' | 'pov' | 'comic'> & { auto: boolean; spend: boolean; ladder: Rung[]; pov: boolean; comic: boolean; own: boolean };

export function illustrateSwitches(store: Pick<ObjectStore, 'get'>, character: string | null): IllustrateSetup {
  const { switches, own } = scoped(store, character, 'illustrate');
  return { ...switches, auto: switches?.auto ?? false, spend: switches?.spend ?? false, ladder: switches?.ladder ?? [], pov: switches?.pov ?? false, comic: switches?.comic ?? false, own };
}

export const setIllustrate = (store: ObjectStore, character: string | null, change: Partial<IllustrateSwitches>) => setScoped(store, character, 'illustrate', change);

export const setOwnIllustrate = (store: ObjectStore, character: string, own: boolean) => setCharacterTask(store, character, 'illustrate', own ? {} : null);

// A chat reads them through 기능 (runtime/tasks/features chatSpeech). voice and narrator: what its readings take, the
// character's own over the shared ones, where voices holds both as picked; roles: the character's 배역.
export type SpeechSetup = Omit<SpeechSwitches, 'auto'> & CharacterVoices & { auto: boolean; own: boolean; voices: Voicing };
// picked: the character's own voices, or with no character the shared ones; defaults: the shared ones under a
// character's, null with none.
export type Voicing = { picked: CharacterVoices; defaults: SpeechVoices | null };

export function speechSwitches(store: Pick<ObjectStore, 'get'>, character: string | null): SpeechSetup {
  const { switches, own } = scoped(store, character, 'speech');
  const { voice, narrator } = accountSettings(store).speech ?? {};
  const shared = { voice, narrator };
  const voices: Voicing = character === null ? { picked: shared, defaults: null } : { picked: store.get('character', character)?.value.voices ?? {}, defaults: shared };
  return { ...switches, auto: switches?.auto ?? false, own, voices, voice: voices.picked.voice ?? voices.defaults?.voice, narrator: voices.picked.narrator ?? voices.defaults?.narrator, roles: voices.picked.roles };
}

export const setSpeech = (store: ObjectStore, character: string | null, change: Partial<SpeechSwitches>) => setScoped(store, character, 'speech', change);

// A character's own voices, or with none the shared ones. A field given as undefined follows again: the shared voice, or
// for the shared 서술 목소리 the 대사's.
export function setVoices(store: ObjectStore, character: string | null, change: Partial<SpeechVoices>): Promise<ApiResult<Stored<'character'> | Stored<'settings'>>> {
  if (character === null) return changeSettings(store, (current) => ({ ...current, speech: { ...current.speech, ...change } }));
  return store.update('character', character, (current) => ({ ...current, voices: { ...current.voices, ...change } }));
}

export type RolesRefusal = 'unnamed' | 'named-twice' | 'too-many';

// A character's 배역, whole and in its order, names trimmed. Refused: a name left empty, two alike, or more than ROLES_MOST.
export async function setRoles(store: ObjectStore, character: string, roles: readonly SpeechRole[]) {
  const named = roles.map((role) => ({ ...role, name: role.name.trim() }));
  if (named.some(({ name }) => name === '')) return { ok: false, error: 'unnamed' } as const;
  if (new Set(named.map(({ name }) => name)).size < named.length) return { ok: false, error: 'named-twice' } as const;
  if (named.length > ROLES_MOST) return { ok: false, error: 'too-many' } as const;
  return store.update('character', character, (current) => ({ ...current, voices: named.length ? { ...current.voices, roles: named } : without(current.voices ?? {}, 'roles') }));
}

export const setOwnSpeech = (store: ObjectStore, character: string, own: boolean) => setCharacterTask(store, character, 'speech', own ? {} : null);

// Append global then character note. Trim only on read: autosave trimming would eat a newline still being typed.
export function translatorNotes(store: ObjectStore, character: string | null): string {
  const global = accountSettings(store).translatorNote;
  const own = character === null ? undefined : store.get('character', character)?.value.translatorNote;
  return [global, own].map((note) => note?.trim() ?? '').filter(Boolean).join('\n\n');
}

// character null is the 전역 note, unlike setTranslate's null, which is 캐릭터 없이's switches. Blank removes the note.
export function setTranslatorNote(store: ObjectStore, character: string | null, text: string): Promise<ApiResult<Stored<'character'> | Stored<'settings'>>> {
  const noted = <T extends { translatorNote?: string }>(current: T): T => (text.trim() ? { ...current, translatorNote: text } : without(current, 'translatorNote'));
  if (character === null) return changeSettings(store, noted);
  return store.update('character', character, noted);
}

export function setTextTranslation(store: ObjectStore, character: string, source: string, language: string, translation: Translation) {
  return store.update('character', character, (current) => {
    const held = readableTexts(current.card);
    return {
      ...current,
      translations: [...(current.translations ?? []).filter((each) => held.includes(each.source) && !(each.source === source && each.language === language)), { source, language, translation }],
    };
  });
}

// One value let go, so the toggle follows its declared default from here on.
export function dropToggleValue(store: ObjectStore, character: string | null, key: string): Promise<ApiResult<Stored<'character'> | Stored<'settings'>>> {
  const drop = <T extends { toggles?: ToggleValues }>(current: T): T => ({ ...current, toggles: without(current.toggles ?? {}, key) });
  if (character === null) return changeSettings(store, drop);
  return store.update('character', character, drop);
}

export function resetToggles(store: ObjectStore, character: string | null): Promise<ApiResult<Stored<'character'> | Stored<'settings'>>> {
  if (character === null) return changeSettings(store, (current) => without(current, 'toggles'));
  return store.update('character', character, (current) => without(current, 'toggles'));
}
