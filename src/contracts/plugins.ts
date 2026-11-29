import type { Paged } from './http';

// The plugin shelf (둘러보기): a share link its author chose to list. Listing hands the server the link's key and the
// card's plain text, which the list route gives to anyone; an unlisted link stays sealed (contracts/shares).

// Where a listed plugin shows in the app, picked by its author at 게시: the card's words and picture, the shelf's chips.
export const PLUGIN_PLACES = ['badge', 'menu', 'composer', 'illustration', 'memory', 'page', 'background'] as const;
export type PluginPlace = (typeof PLUGIN_PLACES)[number];

// line: the card's one line (the share's cover line, shorter here). intro: the plugin page's body, sealed in the
// manifest. label: the version as the plugin's header writes it.
export const LISTING_LENGTH = { line: 60, intro: 1000, label: 32 } as const;
export const LISTING_PICTURES = 4;
export const LISTING_USES = 16;
// The server stores a key and a use's word without reading either; these only bound what it keeps.
const KEY_TEXT = /^[A-Za-z0-9+/_=-]{1,64}$/;
const USE_WORD = /^[a-z]{1,16}$/;

// A stored file as the vault names it: its content id and the key that opens it.
export type ListedPicture = { id: string; key: string };

// What a publish says of a listed plugin. key: the link's. uses: the header's, as the publisher's client read them;
// the install dialog reads the real header again. picture: the card's face, one of the version's files.
export type Listing = { key: string; place: PluginPlace; uses: string[]; label: string; picture: ListedPicture | null };

// null for anything a publish may not carry as a listing.
export function readListing(value: unknown, isFile: (id: unknown) => id is string): Listing | null {
  if (typeof value !== 'object' || value === null) return null;
  const { key, place, uses, label, picture } = value as Record<string, unknown>;
  if (typeof key !== 'string' || !KEY_TEXT.test(key) || !PLUGIN_PLACES.includes(place as PluginPlace)) return null;
  if (!Array.isArray(uses) || uses.length > LISTING_USES || !uses.every((use): use is string => typeof use === 'string' && USE_WORD.test(use))) return null;
  if (typeof label !== 'string' || !label.trim() || label.trim().length > LISTING_LENGTH.label) return null;
  if (picture === null) return { key, place: place as PluginPlace, uses: [...new Set(uses)], label: label.trim(), picture };
  if (typeof picture !== 'object' || picture === undefined) return null;
  const { id, key: opens } = picture as Record<string, unknown>;
  if (!isFile(id) || typeof opens !== 'string' || !KEY_TEXT.test(opens)) return null;
  return { key, place: place as PluginPlace, uses: [...new Set(uses)], label: label.trim(), picture: { id, key: opens } };
}

// A card on the shelf. id: the share's. author: the publishing account's username, never the body's. official: the
// operator's own. version: the link's newest, which a holder compares with the one it took.
export type ListedPlugin = Listing & { id: string; name: string; line: string; author: string; official: boolean; received: number; version: number; publishedAt: number };

// received: 공식 first, then 받은 횟수. newest: by the last publish alone.
export const MARKET_SORTS = ['received', 'newest'] as const;
export type MarketSort = (typeof MARKET_SORTS)[number];
export const MARKET_PAGE = 24;
export const MARKET_SEARCH = 60;
// plain: only plugins that ask for no use.
export type MarketAsk = { q?: string; place?: PluginPlace; plain?: boolean; author?: string; sort: MarketSort; limit?: number };
// next: the rows already read, as the following page's after.
export type Market = Paged<'plugins', ListedPlugin>;
