import type { Receipt } from './chat';
import { secondInverted } from './memory';

// One profile per pack at likenessId(owner); regenerate only on explicit request, not per picture.

// metadata: read from NovelAI's own prompt kept in the pack's pictures; vision: a model looked at them; text: written
// from the description and lorebook alone; user: added or edited by hand; tool: written by a plugin (Chat.editPortraits).
// 다시 만들기 keeps the last two, which the app did not build.
export type BuiltSource = 'metadata' | 'vision' | 'text';
export type PortraitSource = BuiltSource | 'user' | 'tool';
export type Outfit = { name: string; tags: string };

// Match aliases like names; resolve scene outfit names to tags, defaulting to the first outfit.
// artist contains only known tags from the bot's pictures.
export type Portrait = { name: string; aliases: string[]; look: string; outfits: Outfit[]; artist: string; source: PortraitSource };

// receipt: the call that wrote it. portraits empty: the pack describes no one's looks, which is kept so no draw asks again.
export type Likeness = { portraits: Portrait[]; at: number; receipt: Receipt | null };

// How many the app's own build writes of a pack. Ruled 2026-11-09: the characters past this are written per scene, as
// before profiles.
export const BUILT_MOST = 24;
// How many a pack holds, the user's and a plugin's among them. A likeness is one row: this many of the usual size
// (about 1 KB of tags each) stay well inside one row's sealed body (contracts/objects BATCH_LIMITS.body), and a write
// past that body is refused whatever the count.
export const PORTRAITS_MOST = 500;

// Deterministic id makes concurrent creation conflict instead of duplicating profiles; same scheme as memoryId.
export const likenessId = secondInverted;
