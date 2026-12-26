export type PackOwner = { kind: 'character' | 'module'; id: string };
// A lorebook's owner: a pack's, or a chat's own (채팅 로어북), which owns no scripts, so PackOwner leaves it out.
export type LoreOwner = { kind: PackOwner['kind'] | 'chat'; id: string };
import type { ModelRef } from '../connectors/assignment';
import type { FileRef } from '../vault/files';
import { grouped } from './fields';
import { indexFolders, type FolderIndex, type FolderTree } from './folders';
import { arrange, arrangeFolders } from './order';
import type { AssetUse } from '../engine/assets';
import type { Card, LoreEntry, Pack } from '../engine/import/types';
import type { Translation, TranslateSwitches } from './chat';
import type { FeatureSwitches } from './features';
import type { IllustrateSwitches } from './illustration';
import type { CharacterVoices, SpeechSwitches } from './speech';
import type { Stored } from './kinds';
import type { StateShown } from './status';
import type { ToggleValues } from './prompt';

// loreFolders only group its lorebook on screen.
// origin is the character it was copied from, named as it was then, so a gone origin can still be named.
// alias: 별명, the user's own note to tell apart characters (or personas) of one name. It is never sent, unlike the
// card's nickname (부르는 이름), which CCv3 puts in {{char}}'s place.
export type Character = Mark & {
  card: Card;
  // When the user last made, brought in or edited it (runtime/library/characters stamps it), which 최근 ranks with its chats'
  // times; absent on a character untouched since before it was kept.
  changed?: number;
  alias?: string;
  folder: string | null;
  loreFolders: LoreFolder[];
  origin?: { id: string; name: string };
  toggles?: ToggleValues;
  // 고정 페르소나: the persona its chats use in place of the default, unless a chat picks its own.
  persona?: string;
  // 이 캐릭터만 따로: its chats' translation switches in place of the shared Settings.translate.
  ownTranslate?: TranslateSwitches;
  // 번역가의 노트: added to the 전역 one (Settings.translatorNote), never replacing it as the switches do.
  translatorNote?: string;
  // 이 캐릭터만 따로: its chats' 삽화 switches in place of the shared Settings.illustrate.
  ownIllustrate?: IllustrateSwitches;
  // 이 캐릭터만 따로: its chats' 음성 switches in place of the shared Settings.speech.
  ownSpeech?: SpeechSwitches;
  // Its own 목소리, 서술 목소리 and 배역, kept or not its own switches; a voice it picked none of is the shared one.
  voices?: CharacterVoices;
  // 봇 스타일: false shows the chats' messages without the bot's HTML and CSS. Absent is on.
  decor?: boolean;
  // Whether the bot's Lua may call models, which costs the user. Absent: not asked yet, and the first call asks.
  botModels?: boolean;
  // Whether the scripts of its chats, its modules' included, may rewrite its card (setBackgroundEmbedding). Asked once
  // per character, not per script. Absent: not asked yet, and the first write asks.
  cardWrites?: boolean;
  // Whether they may rewrite its regex and Lua scripts, asked apart and after cardWrites: those run with the
  // character's own answers (botModels) and outlive what wrote them. Absent: not asked yet.
  scriptWrites?: boolean;
  pictures?: Pictures;
  // 디스플레이 (design §6.4): the preset, a built-in's fixed id or an own one's saved id, whose colors and 글꼴 its chats'
  // column wears. Absent: the device's look; an id no preset has any more applies nothing.
  look?: string;
  backdrop?: Backdrop;
  // 상태창 (design §6.1) in its chats as the reader left it.
  stateShown?: StateShown;
  // 상태창 지정: the display scripts, by id in card.regex, whose boxes are the character's status window, shown once
  // for the latest message instead of in every one. An id that names no script marks nothing, so a deleted script's
  // 되돌리기 brings its mark back.
  statusScripts?: string[];
  // 추론을 본문에 표시: its replies keep the thinking blocks they write inside the text (connectors/thoughts) where they
  // are, for a bot that draws them itself. Absent: they move to the reply's reasoning.
  keepThoughts?: true;
  // 원문 | 번역 (design F6): translations of the card's readable texts (readableTexts) for reading it in its editor,
  // keyed by the text as the card holds it and the language, so an edited text or a changed language translates anew.
  // Each is of the card's text as written, which is not what a chat displays: no chat shows one.
  cardTranslations?: TextTranslation[];
  // Its greetings as a chat not begun translated them, keyed the same way: every new chat of it opens with them
  // (design §6.3).
  openingTranslations?: TextTranslation[];
  // The Risu chaId of a character brought from Risu: a move skips it, and 이미지만 넣기 finds it.
  risu?: string;
  // The modules on in its chats, in the order they were turned on (design §6.5). One that is gone reads as off.
  modules?: string[];
  // 기능 in its chats, over its chats' prompt's (runtime/tasks/features).
  features?: FeatureSwitches;
  // 에이전트 in its chats, stacked after its chats' prompt's (runtime/tasks/agent-lists agentsOf).
  agents?: string[];
};

// Lore/assets remain owned children. namespace serves {{moduleenabled}}; risu keeps exported identity for move/charx pairing.
// takesMemory replaces built-in memory; takesIllustrate hands its chats' 삽화 to its plugin; network covers relay fetches and frame pictures/fonts;
// readsChats lets its plugin read the account's chats past the one open; readsRequests the model calls the app made in a
// chat it is on, as 요청 원문 shows them; rewritesBodies lets it rewrite the body of a chat's reply request (wiring);
// makesModules lets it make modules of its own;
// talksPlugins lets it send words to the plugins it names and hear theirs.
// madeBy: the module whose plugin made this one (runtime/tools/made), which alone rewrites it; risu is then the id the
// plugin's file gave it.
// Absent consent fields mean not asked, never implicitly allowed.
// model: its own model for the 보조 calls its scripts and plugin make; absent, the chat's 보조 모델.
// models: the model picked for each of its plugin's own (//@model, //@image-model, //@decide-model), by id; a //@model one
// without a pick runs as a 보조 call.
export type Module = Pack & Mark & {
  botModels?: boolean;
  takesMemory?: boolean;
  takesIllustrate?: boolean;
  network?: boolean;
  readsChats?: boolean;
  readsRequests?: boolean;
  rewritesBodies?: boolean;
  makesModules?: boolean;
  talksPlugins?: boolean;
  savesInlays?: boolean;
  editsTranslations?: boolean;
  madeBy?: string;
  model?: ModelRef;
  models?: Record<string, ModelRef>;
  name: string;
  description: string;
  namespace: string | null;
  loreFolders: LoreFolder[];
  risu?: string;
  folder?: string;
};
// fold false shows such a picture whole instead of its top until opened. peek is the height its top shows at, in percent
// of the screen's height; widest the width no such picture is drawn wider than, in percent of the text's width.
export type Pictures = { fold?: false; peek?: number; widest?: number };
export const PICTURE_PERCENT = { min: 10, max: 100 };
// How its background picture is drawn (design §6.4). off keeps the picture but draws none; veil and blur name a step
// (app/ui Shade), read by name, absent its default.
export type Backdrop = { off?: true; veil?: string; blur?: string };
export type TextTranslation = { source: string; language: string; translation: Translation };
export type LoreFolder = { id: string; name: string };

const DAY = 24 * 60 * 60 * 1000;

// Binned objects stay recoverable for KEEP_DELETED; characters own their chats, and binned modules are inactive.
// purging makes removal irreversible; purgeExpired resumes interrupted purges (runtime/library/characters).
export const REMOVABLE = ['character', 'module', 'chat', 'prompt', 'persona', 'profile'] as const;
export type Removable = (typeof REMOVABLE)[number];
export type Mark = { deleted?: number; purging?: true };

// Whether it is out of 휴지통, and whether 휴지통 shows it: one being removed for good (purging) is neither.
// The starter character's rows. Fixed, as the default prompts' are: a restore and a guest's upload know them as what
// opening added, and two pages opening one new account make one of her.
export const STARTER_CHARACTER_ID = '00000000-0000-4000-8000-00000000000a';
export const STARTER_AVATAR_ID = '00000000-0000-4000-8000-00000000000b';

export const isLive = ({ deleted }: Mark) => deleted === undefined;
export const isBinned = ({ deleted, purging }: Mark) => deleted !== undefined && !purging;

// A stored object as every reader but its removal and its undo sees it: null while it is in 휴지통.
export const live = <T extends { value: Mark }>(stored: T | null): T | null => (stored && isLive(stored.value) ? stored : null);

export const binned = <T extends { value: Mark }>(items: T[]): T[] => items.filter(({ value }) => isBinned(value)).sort((a, b) => b.value.deleted! - a.value.deleted!);

// One of a deleted character is not listed: it goes or comes back with its character.
export const binsChat = (chat: { character: string | null } & Mark, characterLive: (id: string) => boolean) =>
  isBinned(chat) && (chat.character === null || characterLive(chat.character));

export const KEEP_DELETED = 7 * DAY;
export const KEEP_DAYS = KEEP_DELETED / DAY;

const translationIn = (held: TextTranslation[] | undefined, source: string, language: string) =>
  held?.find((each) => each.source === source && each.language === language)?.translation;

export const cardTranslation = ({ cardTranslations }: Character, source: string, language: string) => translationIn(cardTranslations, source, language);

export const openingTranslation = ({ openingTranslations }: Character, source: string, language: string) => translationIn(openingTranslations, source, language);

export const readableTexts = (card: Card) =>
  [card.creatorNotes, card.description, card.personality, card.scenario, card.exampleDialogue, ...card.greetings].filter((text) => text.trim());

export const daysLeft = ({ deleted }: Mark, now: number) => Math.ceil((deleted! + KEEP_DELETED - now) / DAY);

export const characterTexts = ({ card, alias }: Character) => [card.name, card.nickname ?? '', alias ?? ''];

export type Lore = Omit<LoreEntry, 'folder'> & { folder: string | null };

// thumb: a small copy that syncs with the objects, so lists need no file fetch.
export type Avatar = { type: string; size: number; thumb: string; file: FileRef };

// Kind `asset`, whose parent is the character or module (design §6.4). type is what the bytes are, read from them. use:
// only a character's, for one of its backgrounds.
export type Asset = { name: string; type: string; size: number; file: FileRef; use?: AssetUse };

// Kind `original`, one piece of the file a character, module or prompt was imported from, kept for a later parser to
// read again (engine/import/original). name: the file's name, which says how it is read; path: the piece's place in it.
export type Original = { name: string; path: string; size: number; file: FileRef };

// Kind `inlay`, a chat's own picture, which its messages name by name ({{inlay::name}}). attached: the user put it in
// the composer, so it goes to a model that sees pictures. Imported and plugin-created pictures go only where
// movedPictures is on. label: the original name given by createInlay, independent of the id used by message tags.
export type Inlay = Omit<Asset, 'use'> & { attached?: true; label?: string };

// Kind `textfile`, a text file the user put in the composer, which its message names by name ({{textfile::name}}) and
// which goes to the model with that message (engine/pipeline). title: the file's own name.
export type TextFile = { name: string; title: string; text: string };

// A character with its chats, or (id null) the chats that have no character: 캐릭터 없이. face: the avatar's thumbnail;
// avatar: its id, whose file is the picture at full size.
export type Shelf<C> = { id: string | null; character: Character | null; face: string | null; avatar: string | null; chats: C[] };
export type CharacterShelf<C> = Shelf<C> & { id: string; character: Character };

// The starter character nobody has talked to yet: a library holding only her is still the empty home's, and a guest's
// copy into another account leaves her out (runtime/account/guest-transfer).
export const isUntouchedStarter = <C>({ id, chats }: Pick<Shelf<C>, 'id' | 'chats'>) => id === STARTER_CHARACTER_ID && chats.length === 0;

type ChatLike = { chat: { character: string | null } & Mark; order: number; at: number | null };

// The shelf in the user's own order (직접): characters and folders each where the order places them (arrange), the
// folders nested as the library nests them. of: the character an item is.
export function ownOrder<T extends { id: string }>(order: readonly string[], items: readonly T[], folders: readonly FolderTree[], of: (item: T) => Character): { characters: T[] } & FolderIndex<T> {
  const characters = arrange(order, items, ({ id }) => id, (item) => of(item).card.name);
  return { characters, ...indexFolders(characters, arrangeFolders(order, folders), (item) => of(item).folder) };
}

// chats must arrive newest first. Rank characters by the latest of their chats' times and their own changed, never by
// a rev, which any write moves; those with neither follow by name (user rulings, 2026-10-08 and 2026-11-03). Purging
// objects must stay out of all lists.
export function shelve<C extends ChatLike>(
  characters: Stored<'character'>[],
  avatars: Stored<'avatar'>[],
  chats: C[],
  binned: C[],
): { characters: CharacterShelf<C>[]; none: Shelf<C>; deleted: CharacterShelf<C>[]; deletedChats: C[] } {
  const avatarOf = new Map(avatars.map((avatar) => [avatar.parent, avatar]));
  const byCharacter = grouped(chats, (item) => item.chat.character);
  const shelves = characters.map(({ id, value }) => ({ id, character: value, face: avatarOf.get(id)?.value.thumb ?? null, avatar: avatarOf.get(id)?.id ?? null, chats: byCharacter.get(id) ?? [] }));
  const loose = byCharacter.get(null) ?? [];
  const live = shelves.filter((shelf) => isLive(shelf.character));
  const liveIds = new Set(live.map((shelf) => shelf.id));
  const latest = ({ character, chats }: CharacterShelf<C>) => Math.max(character.changed ?? 0, ...chats.map(({ at }) => at ?? 0));
  return {
    characters: live.sort((a, b) => latest(b) - latest(a) || a.character.card.name.localeCompare(b.character.card.name, 'ko')),
    none: { id: null, character: null, face: null, avatar: null, chats: loose },
    deleted: shelves.filter((shelf) => isBinned(shelf.character)).sort((a, b) => b.character.deleted! - a.character.deleted!),
    deletedChats: binned
      .filter(({ chat }) => binsChat(chat, (id) => liveIds.has(id)))
      .sort((a, b) => b.chat.deleted! - a.chat.deleted!),
  };
}
