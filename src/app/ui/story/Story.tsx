import DOMPurify from 'dompurify';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import { useRowState } from '../collections/row-memory';
import { scrollbarKind } from '../foundation/scrollbar';
import { MEDIA, mediaQuery } from '../foundation/media';
import { tokenMotion, tokenMs } from '../foundation/tokenPx';
import { useQuoteShape } from '../foundation/quotes';
import { unread, useVeil, useVeilTaps, type Veil } from '../foundation/veil';
import { inkable, inkOn, inkSheet, LIT, WAIT, type StoryInk } from './ink';
import { inlaid } from './inlay';
import { useMarginRoom } from '../layout/ChatFrame';
import { MarginPictures } from './MarginPictures';
import type { SelectionEnd } from './SelectionButton';
import { useCode } from './code';
import { useMath } from './math';
import styles from './Story.module.css';
import shadowCss from './Story.shadow.css?inline';
import backdropCss from './StoryBackdrop.shadow.css?inline';

// One of the bot's buttons, as its HTML names it: risu-trigger names a function of its script, risu-btn carries data to it,
// and a submit of a <form risu-form> carries its fields, a name given more than once as a list, to onFormSubmit.
// id: the trigger's element's risu-id, which {{triggerid}} reads; '' when it has none.
export type BotButton = { trigger: string; id: string } | { data: string } | { form: string; fields: Record<string, string | string[]> };

// 시작 전 설문's page (Risu's onboarding html): an element naming a variable sets it when pressed, a control as it
// changes. values: the answers so far, which mark the element holding a variable's value selected for the page's CSS.
type Bind = { values: ReadonlyMap<string, string>; onChange: (name: string, value: string) => void };

type Inlay = { mark: string | null; node: ReactNode };

type Props = {
  html: string;
  css?: string;
  cursor?: boolean;
  // The text under a cursor comes in by ink (ink.ts) where the browser can draw it; false: whole to its cursor.
  inked?: boolean;
  tone?: 'plain' | 'faded';
  buttons?: 'live' | 'inert';
  // A press on one of the bot's buttons; null for a plain button, which names nothing to run.
  onPress?: (button: BotButton | null) => void;
  // Lit wherever a text node holds it; lower case and NFC, as the caller's search folds it. '' for none.
  term?: string;
  // Every picture open, for a page drawn once where nothing can be tapped open (snapshot).
  whole?: boolean;
  // Each put where its mark stands in html (inlaid), or at the end for a mark null, such as a part being edited.
  inlays?: Inlay[];
  // The message's 삽화, each by its mark as an inlay is, or on the stage beside the story where the chat has room for it.
  illustrations?: Inlay[];
  // The element storySelection reads.
  ref?: Ref<HTMLDivElement>;
  bind?: Bind;
};

const NAMED = '[risu-trigger], [risu-btn]';
// Read only where a Story is given bind; in a message they set nothing.
const VAR_NAME = 'risu-change-var-name';
const VAR_VALUE = 'risu-change-var-value';
const BOUND = `[${VAR_NAME}]`;
// Named in Story.shadow.css.
const PICTURE = 'data-picture';
// Opened by a tap, and kept open (pictures); opened while the pointer is over it.
const OPEN = 'data-open';
const HOVER = 'data-hover';
// Named in Story.shadow.css: on a picture's line whose picture is wider than tall, which CSS cannot tell.
const WIDE = 'data-wide';
const PICTURES = Symbol('pictures');
// Named in Story.shadow.css. Holds the source of the picture or video it stands in for.
const VEILED = 'data-veiled';
// Named in Story.shadow.css. Holds the source of the picture or video tapped open that it covers again.
const COVER = 'data-cover';
// Named in Story.shadow.css and snapshot.ts, which leaves it out of an export. A code block's copy button: its words are
// the attribute's value, drawn by CSS, so they are no text of the story's (search, selection).
const COPY = 'data-copy';
// Named in Story.shadow.css and in engine/assets.ts (inlayMissing), whose mark stands where a chat's inlay is missing.
const INLAY_MISSING = 'data-inlay-missing';
// Named in Story.shadow.css and in engine/assets.ts (placeTextFiles): a text file's name, empty for one the chat lacks.
const TEXTFILE = 'data-textfile';
// Named in Story.shadow.css and in engine/render.ts (foldThoughts): a thinking block, its summary left for these words.
const THOUGHTS = 'data-thoughts';
// Named in Story.shadow.css. chat/withOriginal ends each line of an original shown under its translation with the mark,
// last so a line's own markdown (# , - , a bot's <div) still reads; the block it ends takes the attribute.
const ORIGINAL = 'data-original';
export const ORIGINAL_MARK = '';
const ORIGINAL_BLOCK = 'p, li, h1, h2, h3, h4, h5, h6';
const pictureKey = (picture: Element) => `${picture.getAttribute(PICTURE)}:${picture.querySelector('img')!.getAttribute('src')}`;
// Sent from a message when the reader opens or closes one of its pictures, so the chat keeps its view where it is.
export const READER_RESIZED = 'readerresized';
// Rename style attributes before DOMPurify parse; hooks run too late for CSP. Apply via CSSOM afterward.
// A tag is read as the parser reads it: a quoted value ends at its own quote, so a '>' or a 'style=' inside one is the
// value's, and a name stands wherever a value ended. Each pattern ends at '>' or EOF whatever it met, an open quote
// included, so nothing is scanned twice; a lazy scan for the closer would be quadratic.
const TAG = /<[a-z](?:[^>=]+|=\s*"[^"]*(?:"|$)|=\s*'[^']*(?:'|$)|=)*(?:>|$)/gi;
const TAG_PART = /=\s*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^\s>]*)|[^\s/=>]+(?=(\s*=)?)/g;
const STYLE_NAME = /style/i;
const SET_ASIDE = 'data-style';
export const setStylesAside = (html: string) => html.replace(TAG, (tag) => (STYLE_NAME.test(tag) ? tag.replace(TAG_PART, (part: string, assigned?: string) => (assigned && part.toLowerCase() === 'style' ? SET_ASIDE : part)) : tag));
// A form never leaves the page: it keeps no address (DOMPurify keeps no formaction either), every submit is cancelled
// (Story, StoryBackdrop) and the page's CSP says form-action 'none'. No popover/command (top layer escapes containment).
// Allow MathML semantics/annotation so DOMPurify does not unwrap TeX beside rendered formulas.
// Add blob: to URL parsing; sanitize later restricts to app-owned sources and web links.
// The kit's own marks are forbidden: one a bot wrote would stand where the code below reads what it set itself.
const CONFIG = {
  RETURN_DOM_FRAGMENT: true as const,
  ADD_TAGS: ['semantics', 'annotation'],
  FORBID_TAGS: ['style'],
  FORBID_ATTR: ['style', 'action', 'popover', 'popovertarget', 'popovertargetaction', 'command', 'commandfor', PICTURE, OPEN, HOVER, WIDE, VEILED, COVER, COPY, WAIT, LIT],
  ADD_ATTR: ['risu-btn', 'risu-trigger', 'risu-id', 'risu-mark', 'risu-form', VAR_NAME, VAR_VALUE],
  ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
};
const VOID = new Set(['BR', 'HR', 'IMG', 'INPUT', 'WBR']);
const HTML = 'http://www.w3.org/1999/xhtml';
// Consume unterminated url( to EOF to avoid quadratic rescans. Consume whitespace in lookahead too:
// backtracking must not let quoted blob URLs bypass filtering.
const OUTSIDE_URL = /url\((?![\s'"]*(?:data|blob):)[^)]*(?:\)|$)/gi;
const ANY_URL = /url\([^)]*(?:\)|$)/gi;
// data: pictures, and blob: ones, which only the app itself can make: the chat puts its bots' pictures there.
const OWN_SOURCE = /^(?:data|blob):/;
const XLINK = 'http://www.w3.org/1999/xlink';
// Named in Story.shadow.css. One registry entry, which every mounted story adds its own ranges to.
const FOUND_TERM = 'found-term';
let foundTerm: Highlight | null = null;

// A term split across elements (he<em>llo</em>) is not lit, nor one in a node whose folding changes its length, where
// the offsets would lie; the message's own mark still shows it.
function termRanges(shadow: ShadowRoot, term: string): Range[] {
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(shadow, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const text = node.data.normalize('NFC').toLowerCase();
    if (text.length !== node.data.length) continue;
    for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + term.length)) {
      const range = new Range();
      range.setStart(node, at);
      range.setEnd(node, at + term.length);
      ranges.push(range);
    }
  }
  return ranges;
}

// Strip Risu's x-risu- prefix in HTML and CSS alike. Only app-owned URLs survive, and veiling removes those too.
// Let constructed stylesheets drop @import: splitting at semicolons breaks quoted font URLs (wght@600;700).
// Normalize selector NBSPs as Risu's parser does, but preserve strings and skip comments, including their quotes.
// Unterminated strings end at the line, comments at EOF, to avoid rescanning.
const NBSP_OUTSIDE_STRINGS = /(\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?)|\u00a0/g;
export const cleanCss = (css: string, veiled: boolean) => css.replace(NBSP_OUTSIDE_STRINGS, (_, quoted?: string) => quoted ?? ' ').replaceAll('.x-risu-', '.').replace(veiled ? ANY_URL : OUTSIDE_URL, 'none');

// Fixed boxes are clipped by message containment (Story.module.css). Returned to the flow, one keeps no place on the
// screen: a move such as translate(-50%, -50%) is dropped, and its offsets are set back over whatever rule of the
// bot's gives them, which may name the box by another class than the rule that fixes it. A transform that only turns
// or scales (a button's :hover) stays.
const SIDES = ['top', 'right', 'bottom', 'left'];
function unmove(style: Declarations) {
  style.removeProperty('translate');
  if (style.getPropertyValue('transform').includes('translate')) style.removeProperty('transform');
}
function unplace(style: Declarations) {
  for (const property of [...SIDES, 'inset']) style.removeProperty(property);
}
// The screen's whole width or height: a backdrop over Risu's page would stand as a screen-sized block in the message.
const SCREEN_SIZE = ['width', 'height'];
// vw and vh, and the small, large and dynamic screens' (100dvh).
const SCREEN_UNIT = '[dsl]?v[wh]';
const WHOLE_SCREEN = new RegExp(`^100${SCREEN_UNIT}$`);
const WHOLE = { width: /^100(?:[dsl]?vw|%)$/, height: /^100(?:[dsl]?vh|%)$/ };
// Full-screen backdrops cover only the message so outside-drawer clicks still close it.
// A sized element pinned on all four sides is a centered dialog, not a backdrop.
const OVER_MESSAGE = { position: 'absolute', top: '0', left: '0', width: '100%', height: '100%' };
function covers(style: Declarations) {
  const [width, height] = SCREEN_SIZE.map((property) => style.getPropertyValue(property).trim());
  if (WHOLE.width.test(width!) && WHOLE.height.test(height!)) return true;
  return !width && !height && SIDES.every((side) => /^0(?:px)?$/.test(style.getPropertyValue(side).trim()));
}
// Ruling tripwire (user, 2026-10-18): vw is read against the message's width (Story.module.css), in widths only. A
// font or a gap sized in vw keeps the screen's, as the bot was drawn on Risu's.
const WIDTHS = ['width', 'min-width', 'max-width', 'flex-basis'];
// A number standing alone, not the end of a name (--width-100vw).
const VW = /(?<![\w-])(\d*\.?\d+)[dsl]?vw\b/g;
// Removing offsets must not expose parked drawers, and one unseen where it stands must not hold its room in the
// message: both leave the flow until the rule that opens them applies. Only fully off-screen drawers are parked
// (right: -33% with width: 33%, or a slide by its own size); partially visible tabs stay shown.
const EXTENT = { top: 'height', right: 'width', bottom: 'height', left: 'width' } as const;
type Side = keyof typeof EXTENT;
const LENGTH = /^(-?\d*\.?\d+)([a-z%]*)$/;
const OF_SCREEN = new RegExp(`^(?:%|${SCREEN_UNIT})$`);
const SLID_AWAY = new RegExp(`translate(?:[XY]|3d)?\\([^)]*?(?<![\\d.])\\d{3,}(?:\\.\\d+)?(?:%|${SCREEN_UNIT})`);
type Declarations = Pick<CSSStyleDeclaration, 'getPropertyValue' | 'getPropertyPriority' | 'setProperty' | 'removeProperty'>;
type StyleRule = { selectorText: string; style: Declarations };

function parkedSide(style: Declarations): Side | null {
  for (const side of Object.keys(EXTENT) as Side[]) {
    const offset = LENGTH.exec(style.getPropertyValue(side).trim());
    if (!offset || Number(offset[1]) >= 0) continue;
    const away = -Number(offset[1]);
    if (away >= 100 && OF_SCREEN.test(offset[2]!)) return side;
    // A box is no larger than its max: width: 33% under max-width: 520px, parked at right: -560px.
    for (const property of [EXTENT[side], `max-${EXTENT[side]}`]) {
      const extent = LENGTH.exec(style.getPropertyValue(property).trim());
      if (extent && extent[2] === offset[2] && away >= Number(extent[1])) return side;
    }
  }
  return null;
}

// by: the properties a rule closes a fixed box with, which the rule that opens it sets again. away: off the screen,
// where the box stays out of sight whether or not a rule opens it; one only unseen may be shown by an animation.
type Closed = { by: string[]; side: Side | null; away: boolean };
function closedBy(style: Declarations): Closed | null {
  const side = parkedSide(style);
  const slid = SLID_AWAY.test(style.getPropertyValue('transform'));
  const by = [
    ...(side ? [side] : []),
    ...(slid ? ['transform'] : []),
    ...(style.getPropertyValue('visibility').trim() === 'hidden' ? ['visibility'] : []),
    ...(Number(style.getPropertyValue('opacity') || 1) === 0 ? ['opacity'] : []),
  ];
  return by.length > 0 ? { by, side, away: side !== null || slid } : null;
}

const lastCompounds = ({ selectorText }: StyleRule) => selectorText.split(',').map((selector) => /[^\s>+~]+$/.exec(selector.trim())?.[0] ?? '').filter(Boolean);
// A rule speaks of a fixed rule's element when its last compound goes on from that rule's (.panel.open and
// :checked ~ .panel, of .panel). A pseudo-element is a box of its own.
const speaksOf = (rule: StyleRule, names: readonly string[]) =>
  lastCompounds(rule).some((compound) => names.some((name) => compound.startsWith(name) && /^(?:$|[[.#]|:(?!:|before\b|after\b))/.test(compound.slice(name.length))));
const styleRules = (rules: Iterable<object>): StyleRule[] =>
  [...rules].flatMap((rule) => [...('selectorText' in rule && 'style' in rule ? [rule as StyleRule] : []), ...('cssRules' in rule ? styleRules(rule.cssRules as Iterable<object>) : [])]);

// Every value is read before any is changed: a rule that slides a drawer in may itself be fixed, and lose its offset.
// Answers whether it changed any rule.
export function groundRules(rules: Iterable<object>): boolean {
  const all = styleRules(rules);
  const position = ({ style }: StyleRule) => style.getPropertyValue('position').trim();
  const fixed = all.filter((rule) => position(rule) === 'fixed');
  let changed = fixed.length > 0;
  // A bare tag names too many elements to say which one is fixed.
  const names = fixed.flatMap(lastCompounds).filter((name) => /[.#[]/.test(name));
  // A bot writes a fixed box's moves, size and closed state in rules apart from the one that fixes it. One that
  // positions the box itself (a phone's static layout) keeps what it says.
  const grounded = [...fixed, ...(names.length > 0 ? all.filter((rule) => !position(rule) && speaksOf(rule, names)) : [])];
  const about = (rule: StyleRule) => names.filter((name) => speaksOf(rule, [name]));
  const closers = grounded.flatMap((rule) => {
    const closed = closedBy(rule.style);
    return closed ? [{ rule, ...closed, of: about(rule) }] : [];
  });
  const closing = new Set(closers.map(({ rule }) => rule));
  const openers = grounded.flatMap((rule) => {
    if (closing.has(rule)) return [];
    const of = about(rule);
    const opened = closers.filter((closer) => closer.of.some((name) => of.includes(name)) && closer.by.some((property) => rule.style.getPropertyValue(property)));
    return opened.length > 0 ? [{ rule, of, away: opened.some(({ away }) => away), opened }] : [];
  });
  const opened = new Set(openers.flatMap((opener) => opener.opened));
  // A drawer parked off the screen opens across the message (below), not over it.
  const covering = new Set(fixed.filter((rule) => covers(rule.style) && !closers.some((closer) => closer.rule === rule && closer.away)));
  const covered = new Set([...covering].flatMap(lastCompounds));
  // What lies over the message is outside the flow already, and stays there when its rule opens it.
  const over = ({ rule, of }: { rule: StyleRule; of: string[] }) => covering.has(rule) || of.some((name) => covered.has(name));
  for (const rule of grounded) {
    const { style } = rule;
    unmove(style);
    if (covering.has(rule)) {
      unplace(style);
      for (const [property, value] of Object.entries(OVER_MESSAGE)) style.setProperty(property, value);
      continue;
    }
    if (position(rule)) {
      unplace(style);
      style.setProperty('inset', 'auto', 'important');
      style.setProperty('position', 'relative');
    }
    for (const property of SCREEN_SIZE) if (WHOLE_SCREEN.test(style.getPropertyValue(property).trim())) style.removeProperty(property);
  }
  // Out of the flow rather than display: none, which a display written on the element itself would beat.
  for (const closer of closers) {
    const { style } = closer.rule;
    if (!closer.away && !opened.has(closer)) continue;
    if (closer.away) style.setProperty('visibility', 'hidden');
    if (over(closer)) continue;
    style.setProperty('position', 'absolute');
    if (closer.side) style.removeProperty(EXTENT[closer.side]);
  }
  for (const opener of openers) {
    const { style } = opener.rule;
    if (opener.away) style.setProperty('visibility', 'visible');
    if (!over(opener)) style.setProperty('position', 'relative');
  }
  for (const { style } of all) {
    for (const property of WIDTHS) {
      const value = style.getPropertyValue(property);
      const read = value.replace(VW, '$1cqw');
      if (read === value) continue;
      style.setProperty(property, read, style.getPropertyPriority(property));
      changed = true;
    }
  }
  return changed;
}

// Made on first use, not on import, and shared by every root that adopts it.
function sheetOnce(css: string) {
  let sheet: CSSStyleSheet | undefined;
  return () => {
    if (!sheet) (sheet = new CSSStyleSheet()).replaceSync(css);
    return sheet;
  };
}
const baseSheet = sheetOnce(shadowCss);
const backdropSheet = sheetOnce(backdropCss);
// The sheets made of a bot's CSS (sheetFor), which stay a bot's after the cache lets them go.
const botMade = new WeakSet<CSSStyleSheet>();
export const botSheets = (shadow: ShadowRoot) => shadow.adoptedStyleSheets.filter((sheet) => botMade.has(sheet));

const BREAKS = /^(?:P|DIV|LI|TR|BLOCKQUOTE|PRE|H[1-6]|SECTION|ARTICLE|HEADER|FOOTER|UL|OL|TABLE|DETAILS|SUMMARY)$/;
// Use inert DOMPurify parsing, not raw DOMParser strings (Trusted Types), with styles set aside as a draw's are: the
// parse alone asks the page's CSP for each style attribute.
// Return undrawn text with block/br breaks and never load pictures (Hazelle.Rendered).
export function storyText(html: string): string {
  let text = '';
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent;
    if (!(node instanceof Element) || node.matches('style, template')) return;
    if (node.tagName === 'BR') text += '\n';
    node.childNodes.forEach(walk);
    if (BREAKS.test(node.tagName)) text += '\n';
  };
  DOMPurify.sanitize(setStylesAside(html), { RETURN_DOM_FRAGMENT: true }).childNodes.forEach(walk);
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
const sheets = new Map<string, CSSStyleSheet>();
function sheetFor(css: string, veiled: boolean): CSSStyleSheet {
  const key = `${veiled}:${css}`;
  let sheet = sheets.get(key);
  if (!sheet) {
    sheet = new CSSStyleSheet();
    botMade.add(sheet);
    sheet.replaceSync(cleanCss(css, veiled));
    groundRules(sheet.cssRules);
    sheets.set(key, sheet);
    if (sheets.size > 8) sheets.delete(sheets.keys().next().value!);
  }
  return sheet;
}

type Veiled = '이미지' | '영상';

function veilFor(source: string, what: Veiled): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute(VEILED, source);
  button.textContent = `${what} 보기`;
  return button;
}

function coverFor(source: string, what: Veiled): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute(COVER, source);
  button.setAttribute('aria-label', `${what} 가리기`);
  button.textContent = '가리기';
  return button;
}

const COPIED_MS = 1500;
const COPY_WORDS = { ready: '복사', done: '복사했어요', failed: '복사하지 못했어요' };
function copyButton(): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute(COPY, COPY_WORDS.ready);
  button.setAttribute('aria-label', '코드 복사');
  return button;
}

const videoSource = (video: Element) => [video, ...video.querySelectorAll('source')].map((element) => element.getAttribute('src') ?? '').find((source) => OWN_SOURCE.test(source)) ?? null;

// Replace a standalone inlay-mark paragraph, otherwise insert within bot HTML. Sanitized-away marks fall back to the end.
function placeInlay(fragment: DocumentFragment, mark: string | null, name: string) {
  const slot = document.createElement('slot');
  slot.name = name;
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node && mark; node = walker.nextNode() as Text | null) {
    const at = node.data.indexOf(mark);
    if (at === -1) continue;
    const block = node.parentElement;
    if (block?.tagName === 'P' && block.textContent === mark) return block.replaceWith(slot);
    const rest = node.splitText(at);
    rest.data = rest.data.slice(mark.length);
    return rest.before(slot);
  }
  fragment.append(slot);
}

const inlayName = (index: number) => `inlay-${index}`;

// Configured once: sanitize(html, CONFIG) parses CONFIG anew on every call, since DOMPurify keeps a copy of it and
// compares the next call's object with that copy. Once set, a call's own config is ignored; storyText's stays on the
// shared instance.
let purifier: typeof DOMPurify | null = null;
// Sanitized fragments by their input, so a message scrolled back into view skips DOMPurify. Kept in a document with no
// window, where a picture loads nothing and holds no memory; each draw takes its own copy, since the draw moves the
// copy's nodes into the story.
let shelf: Document | null = null;
const shelved = new Map<string, DocumentFragment>();
let shelvedLength = 0;
const SHELVED_LENGTH = 1_000_000;

// A streaming reply changes its HTML with every chunk, so its drafts are not kept.
function purify(html: string, keep: boolean): DocumentFragment {
  const kept = shelved.get(html);
  if (kept) {
    shelved.delete(html);
    shelved.set(html, kept);
    return document.importNode(kept, true);
  }
  if (!purifier) {
    purifier = DOMPurify(window);
    purifier.setConfig(CONFIG);
  }
  const fragment = purifier.sanitize(setStylesAside(html), CONFIG);
  if (!keep || html.length > SHELVED_LENGTH) return fragment;
  shelf ??= document.implementation.createHTMLDocument('');
  shelved.set(html, shelf.importNode(fragment, true));
  shelvedLength += html.length;
  for (const [oldest] of shelved) {
    if (shelvedLength <= SHELVED_LENGTH) break;
    shelved.delete(oldest);
    shelvedLength -= oldest.length;
  }
  return fragment;
}

// The cleaned CSS of each inline style that grounding leaves alone, by the style a bot wrote: its templates write the
// same one on every line.
const plainStyles = new Map<string, string>();
const PLAIN_STYLES = 512;

export function groundStyle(element: HTMLElement | SVGElement, veiled: boolean) {
  const written = element.getAttribute(SET_ASIDE)!;
  element.removeAttribute(SET_ASIDE);
  const key = `${veiled}:${written}`;
  const plain = plainStyles.get(key);
  if (plain !== undefined) return void (element.style.cssText = plain);
  const css = cleanCss(written, veiled);
  element.style.cssText = css;
  if (groundRules([{ selectorText: '', style: element.style }])) return;
  plainStyles.set(key, css);
  if (plainStyles.size > PLAIN_STYLES) plainStyles.delete(plainStyles.keys().next().value!);
}

function sanitize(html: string, cursor: boolean, veil: Veil | null): DocumentFragment {
  const fragment = purify(html, !cursor);
  for (const element of fragment.querySelectorAll<HTMLElement | SVGElement>(`[${SET_ASIDE}]`)) groundStyle(element, veil !== null);
  for (const element of fragment.querySelectorAll('[class]')) element.setAttribute('class', element.getAttribute('class')!.replace(/(^|\s)x-risu-/g, '$1'));
  // Normalize HTML/SVG link addresses into href; existing href wins over xlink:href. Include area elements.
  for (const link of fragment.querySelectorAll('a, area')) {
    const href = link.getAttribute('href') ?? link.getAttributeNS(XLINK, 'href');
    link.removeAttributeNS(XLINK, 'href');
    if (href === null) continue;
    if (!/^https?:/i.test(href)) {
      link.removeAttribute('href');
    } else {
      link.setAttribute('href', href);
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    }
  }
  const revealed: { element: Element; source: string; what: Veiled }[] = [];
  // A video is veiled whole: one tapped open keeps the sources inside it.
  const opened = new Set<Element>();
  // One tapped open stays covered until it is read.
  const covered = (source: string) => !veil!.shows(source) || unread(source);
  if (veil) {
    for (const video of fragment.querySelectorAll('video')) {
      const source = videoSource(video);
      if (source === null) continue;
      if (covered(source)) video.replaceWith(veilFor(source, '영상'));
      else {
        opened.add(video);
        revealed.push({ element: video, source, what: '영상' });
      }
    }
  }
  const inOpened = (element: Element) => {
    const video = element.closest('video');
    return video !== null && opened.has(video);
  };
  for (const element of fragment.querySelectorAll('[src], [srcset]')) {
    const source = element.getAttribute('src') ?? '';
    const own = OWN_SOURCE.test(source);
    if (element.tagName !== 'IMG') {
      if (!own || unread(source) || (veil && !inOpened(element))) element.removeAttribute('src');
    } else if (!own) {
      element.remove();
    } else if (veil && covered(source)) {
      element.replaceWith(veilFor(source, '이미지'));
    } else if (veil) {
      revealed.push({ element, source, what: '이미지' });
    }
    element.removeAttribute('srcset');
  }
  // Sound starts only from the reader's own press: what would play aloud by itself waits for its
  // controls. A muted one may play; muted is set as the property too, since the attribute is only its default.
  for (const media of fragment.querySelectorAll<HTMLMediaElement>('video[autoplay], audio[autoplay]')) {
    if (media.hasAttribute('muted')) {
      media.muted = true;
    } else {
      media.removeAttribute('autoplay');
      media.controls = true;
    }
  }
  // Veil non-openable image paths too: SVG image/feImage, video poster and background attributes.
  // An SVG local #part reference is not an external picture.
  if (veil) {
    for (const element of fragment.querySelectorAll('[*|href]:not(a, area)')) {
      if (!OWN_SOURCE.test(element.getAttribute('href') ?? element.getAttributeNS(XLINK, 'href') ?? '')) continue;
      element.removeAttribute('href');
      element.removeAttributeNS(XLINK, 'href');
    }
    for (const element of fragment.querySelectorAll('[background], [poster]')) {
      element.removeAttribute('background');
      element.removeAttribute('poster');
    }
  }
  // A script reads a form's fields as text: a file picked would reach it as nothing, so none is offered.
  for (const input of fragment.querySelectorAll('input[type=file i]')) input.remove();
  for (const missing of fragment.querySelectorAll(`[${INLAY_MISSING}]`)) missing.textContent = '옮기지 못한 이미지';
  for (const missing of fragment.querySelectorAll(`[${TEXTFILE}]:empty`)) missing.textContent = '찾을 수 없는 파일';
  for (const summary of fragment.querySelectorAll(`[${THOUGHTS}] > summary`)) summary.textContent = '추론';
  const texts = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode() as Text | null; node; node = texts.nextNode() as Text | null) {
    if (!node.data.includes(ORIGINAL_MARK)) continue;
    node.data = node.data.replaceAll(ORIGINAL_MARK, '');
    node.parentElement?.closest(ORIGINAL_BLOCK)?.setAttribute(ORIGINAL, '');
  }
  for (const [index, block] of [...fragment.children].entries()) {
    const only = block.childElementCount === 1 && block.firstElementChild!.tagName === 'IMG' && !block.textContent!.trim();
    if (only && block.matches('p, .risu-inlay-image')) block.setAttribute(PICTURE, String(index));
  }
  if (cursor) {
    const last = (node: ParentNode) => {
      let child = node.lastChild;
      while (child instanceof Text && !child.data.trim()) child = child.previousSibling;
      return child;
    };
    let at: ParentNode = fragment;
    // Not into SVG or MathML, where an HTML slot draws nothing.
    for (let child = last(at); child instanceof Element && child.namespaceURI === HTML && !VOID.has(child.tagName); child = last(at)) at = child;
    if (at === fragment) at = fragment.appendChild(document.createElement('p'));
    const slot = document.createElement('slot');
    slot.name = 'cursor';
    at.append(slot);
  }
  // Last: a control inside a picture's line would cost it its data-picture, and the cursor would go into the control.
  for (const { element, source, what } of revealed) element.after(coverFor(source, what));
  for (const pre of fragment.querySelectorAll('pre')) if (pre.querySelector(':scope > code')) pre.append(copyButton());
  return fragment;
}

const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th, div';

// What a selector finds in the stories drawn within an element: each is drawn in a shadow root of its own, which no
// selector crosses.
export const inStories = <E extends Element = Element>(within: Element, selector: string): E[] =>
  [...within.querySelectorAll('*')].flatMap((host) => (host.shadowRoot ? [...host.shadowRoot.querySelectorAll<E>(selector)] : []));

// Select first/last block text separately: Range.toString joins block text without usable boundaries.
// Null when either endpoint is outside the story.
// before: the drawn text of the selection's first block ahead of where it starts.
export function storySelection(story: HTMLElement): { pieces: string[]; end: SelectionEnd; before: string } | null {
  const root = story.firstElementChild?.shadowRoot;
  const selection = document.getSelection();
  if (!root || !selection || !('getComposedRanges' in selection)) return null;
  const [range] = selection.getComposedRanges({ shadowRoots: [root] });
  if (!range || range.collapsed || !root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const block = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest(BLOCK) ?? root;
  const text = (start: Node, startOffset: number, end: Node, endOffset: number) => {
    const part = document.createRange();
    part.setStart(start, startOffset);
    part.setEnd(end, endOffset);
    return part.toString();
  };
  const whole = document.createRange();
  whole.setStart(range.startContainer, range.startOffset);
  whole.setEnd(range.endContainer, range.endOffset);
  const line = [...whole.getClientRects()].at(-1) ?? whole.getBoundingClientRect();
  const end = { x: line.right, top: line.top, bottom: line.bottom };
  const [first, last] = [block(range.startContainer), block(range.endContainer)];
  const before = text(first, 0, range.startContainer, range.startOffset);
  if (first === last) return { pieces: [whole.toString()], end, before };
  return { pieces: [text(range.startContainer, range.startOffset, first, first.childNodes.length), text(last, 0, range.endContainer, range.endOffset)], end, before };
}

// A picture removed before it loaded has no line left to mark.
const mark = (picture: HTMLImageElement) => picture.parentElement?.toggleAttribute(WIDE, picture.naturalWidth > picture.naturalHeight);
const markLoaded = (event: Event) => mark(event.target as HTMLImageElement);
// A picture's line easing open or shut (Story's reshape), so a turn midway takes over from it.
const running = new WeakMap<Element, Animation>();

// Override bot-provided picture-line marks before paint for loaded images.
// Use one shared listener so repeated draws cannot accumulate handlers.
function markWide(picture: HTMLImageElement) {
  if (picture.complete) mark(picture);
  else picture.addEventListener('load', markLoaded, { once: true });
}

// Morph in place to keep picture/video/animation nodes alive across streamed chunks.
// Match by position (replies append); move new nodes instead of copying them.
function morph(live: ParentNode, want: ParentNode) {
  let at = live.firstChild;
  for (const node of [...want.childNodes]) {
    if (!at) {
      live.append(node);
      continue;
    }
    const next = at.nextSibling;
    if (!at.isEqualNode(node)) fit(at, node);
    at = next;
  }
  while (at) {
    const next = at.nextSibling;
    at.remove();
    at = next;
  }
}

const isStyle = (namespaceURI: string | null, localName: string) => namespaceURI === null && localName === 'style';

function fit(at: ChildNode, node: ChildNode) {
  if (at instanceof Element && node instanceof Element && at.namespaceURI === node.namespaceURI && at.localName === node.localName) {
    // An input once pressed stops following its checked attribute, and a bot's variable writes that attribute.
    if (at instanceof HTMLInputElement && at.hasAttribute('checked') !== node.hasAttribute('checked')) at.checked = node.hasAttribute('checked');
    for (const { namespaceURI, localName } of [...at.attributes]) if (!isStyle(namespaceURI, localName) && !node.hasAttributeNS(namespaceURI, localName)) at.removeAttributeNS(namespaceURI, localName);
    for (const { namespaceURI, localName, name, value } of node.attributes) if (!isStyle(namespaceURI, localName) && at.getAttributeNS(namespaceURI, localName) !== value) at.setAttributeNS(namespaceURI, name, value);
    // Through CSSOM, as the draw applies it: a style attribute set by script changes the attribute and, under the CSP,
    // not the declarations, so a backdrop that gained its picture kept drawing none.
    const style = (at as HTMLElement).style;
    if (style.cssText !== (node as HTMLElement).style.cssText) style.cssText = (node as HTMLElement).style.cssText;
    morph(at, node);
  } else if (at instanceof CharacterData && at.nodeType === node.nodeType) {
    at.data = (node as CharacterData).data;
  } else {
    at.replaceWith(node);
  }
}

// As Risu reads a submit's FormData, the submitter's field among them: a name given again is a list. File inputs are
// taken out when drawn, so each value is text. A Map first, so a field named __proto__ is a field.
export function formFields(entries: Iterable<[string, FormDataEntryValue]>): Record<string, string | string[]> {
  const fields = new Map<string, string | string[]>();
  for (const [name, value] of entries) {
    const held = fields.get(name);
    fields.set(name, held === undefined ? (value as string) : [...(Array.isArray(held) ? held : [held]), value as string]);
  }
  return Object.fromEntries(fields);
}

const isControl = (element: Element): element is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
  element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement;

const isToggle = (element: Element): element is HTMLInputElement => element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio');

// What choosing a bound toggle or a pressable sets: its own value, else a checkbox's 1, a radio's value or nothing.
const boundValue = (element: Element) => element.getAttribute(VAR_VALUE) ?? (element instanceof HTMLInputElement ? (element.type === 'checkbox' ? '1' : element.value) : '');

// A control shows the answer it holds when drawn, as Risu fills it, and is the reader's from then on. Any other bound
// element is Risu's x-risu-selected, which a page's .selected reads once the prefix is taken off (cleanCss).
function showBound(shadow: ShadowRoot, values: ReadonlyMap<string, string>, drawn: boolean) {
  for (const element of shadow.querySelectorAll(BOUND)) {
    const value = values.get(element.getAttribute(VAR_NAME)!);
    if (!isControl(element)) element.classList.toggle('selected', value !== undefined && value === boundValue(element));
    else if (drawn && value !== undefined) {
      if (isToggle(element)) element.checked = value === boundValue(element);
      else element.value = value;
    }
  }
}

// How a story's words are set, given by what draws around them (StoryMessage) and named in Story.shadow.css: on the
// ground; in a box of their own size; or each of the story's own blocks a bubble of its size.
export type Words = 'ground' | 'box' | 'each';
export const WordsContext = createContext<Words>('ground');
// Told what the last block drawn leaves of the words' width, where each block is a bubble: what stands beside the
// words (StoryMessage's Speech) stands beside the last bubble by it.
export const SlackContext = createContext<((room: number) => void) | null>(null);

// A message's text, drawn in a shadow root so a bot's HTML and CSS can never restyle or cover the app.
export function Story({ html, css = '', cursor = false, inked = false, tone = 'plain', buttons = 'inert', onPress, term = '', whole = false, inlays = [], illustrations = [], ref, bind }: Props) {
  const room = useMarginRoom();
  const beside = illustrations.length > 0 && room;
  // Beside, each picture's slot stands empty where its mark is, which MarginPictures levels the picture with.
  const anchors = useRef<(HTMLElement | null)[]>([]);
  const slotted = [...illustrations, ...inlays];
  const pictures = useRowState(PICTURES, () => new Set<string>());
  // The picture the pointer holds open, kept over a draw as a tapped one is.
  const hovered = useRef<string | null>(null);
  const { veil, taps: veilTaps } = useVeilTaps();
  const quotes = useQuoteShape();
  const words = useContext(WordsContext);
  const host = useRef<HTMLDivElement>(null);
  const root = () => host.current!.shadowRoot ?? host.current!.attachShadow({ mode: 'open' });

  const marks = slotted.map(({ mark }) => mark);
  // A dependency that changes only when a mark does.
  const placed = JSON.stringify(marks);
  const math = useMath(html);
  const code = useCode(html);
  // A reply being written comes in by ink (ink.ts), from its first draw with a cursor on.
  const ink = useRef<StoryInk | null>(null);
  const drawnBefore = useRef(false);
  useLayoutEffect(() => {
    const marked = marks.reduce((text: string, mark) => (mark ? inlaid(text, mark, mark) : text), html);
    const fragment = sanitize([math, code].reduce((text, draw) => (draw ? draw(text) : text), marked), cursor, veil);
    for (const picture of fragment.querySelectorAll(`[${PICTURE}]`)) {
      if (whole || pictures?.has(pictureKey(picture))) picture.setAttribute(OPEN, '');
      else if (pictureKey(picture) === hovered.current) picture.setAttribute(HOVER, '');
    }
    // After the cursor, which would otherwise go into the slot.
    for (const [index, mark] of marks.entries()) placeInlay(fragment, mark, inlayName(index));
    morph(root(), fragment);
    for (const picture of root().querySelectorAll<HTMLImageElement>(`[${PICTURE}] > img`)) markWide(picture);
    if (bind) showBound(root(), bind.values, true);
    if (cursor && inked && !ink.current && inkable()) ink.current = inkOn(host.current!, root(), !drawnBefore.current);
    drawnBefore.current = true;
    ink.current?.drawn(cursor);
  }, [html, cursor, inked, pictures, veil, veilTaps, whole, placed, math, code]);
  useEffect(() => () => ink.current?.end(), []);

  // After every draw too, which takes back what the last marked.
  useLayoutEffect(() => {
    if (bind) showBound(root(), bind.values, false);
  });

  const slack = useContext(SlackContext);
  useLayoutEffect(() => {
    if (words !== 'each' || !slack) return;
    // A slot has no box of its own.
    const last = [...root().children].findLast((block) => (block as HTMLElement).offsetWidth > 0) as HTMLElement | undefined;
    if (!last) return;
    const measure = () => slack(host.current!.offsetWidth - last.offsetWidth);
    const sizes = new ResizeObserver(measure);
    sizes.observe(host.current!);
    sizes.observe(last);
    measure();
    // Told none again when this story no longer says: its words set another way, or something else in its place.
    return () => {
      sizes.disconnect();
      slack(0);
    };
  }, [words, slack, html, cursor, pictures, veil, veilTaps, whole, placed, math, code]);

  const bound = bind?.onChange;
  useEffect(() => {
    if (!bound) return;
    const shadow = root();
    const press = (event: Event) => {
      const target = (event.target as Element).closest(BOUND);
      if (!target || isControl(target)) return;
      event.preventDefault();
      bound(target.getAttribute(VAR_NAME)!, boundValue(target));
    };
    const change = (event: Event) => {
      const target = event.target as Element;
      if (!isControl(target) || !target.hasAttribute(VAR_NAME)) return;
      const name = target.getAttribute(VAR_NAME)!;
      if (!isToggle(target)) bound(name, target.value);
      else if (target.checked) bound(name, boundValue(target));
      else if (target.type === 'checkbox') bound(name, '0');
    };
    shadow.addEventListener('click', press);
    shadow.addEventListener('input', change);
    shadow.addEventListener('change', change);
    return () => {
      shadow.removeEventListener('click', press);
      shadow.removeEventListener('input', change);
      shadow.removeEventListener('change', change);
    };
  }, [bound]);

  // After the text is drawn, so the ranges lie over the nodes it now holds. Without the API, nothing is lit.
  useEffect(() => {
    if (!term || !('highlights' in CSS)) return;
    if (!foundTerm) CSS.highlights.set(FOUND_TERM, (foundTerm = new Highlight()));
    const lit = foundTerm;
    const ranges = termRanges(root(), term);
    for (const range of ranges) lit.add(range);
    return () => {
      for (const range of ranges) lit.delete(range);
    };
  }, [html, cursor, pictures, veil, veilTaps, term, placed, math, code]);

  useLayoutEffect(() => {
    root().adoptedStyleSheets = [baseSheet(), inkSheet(), ...(css ? [sheetFor(css, veil !== null)] : [])];
  }, [css, veil]);

  useEffect(() => {
    const shadow = root();
    // Animate from current drawn content height so reversal continues smoothly mid-transition.
    // Use content heights regardless of bot box-sizing, matching max-height.
    const reshape = (line: HTMLElement, change: () => void) => {
      const height = () => getComputedStyle(line).height;
      const from = height();
      running.get(line)?.cancel();
      change();
      const to = height();
      if (from === to) return;
      const animation = line.animate({ maxHeight: [from, to] }, mediaQuery(MEDIA.reducedMotion).read() ? { duration: tokenMs('--duration-instant') } : tokenMotion('--motion-move', host.current!));
      running.set(line, animation);
      host.current!.dispatchEvent(new Event(READER_RESIZED, { bubbles: true }));
    };
    // Unpinned by a tap while the pointer is still over it: it stays shut until the pointer leaves.
    const resting = new WeakSet<Element>();
    const clipped = (line: Element) => line.scrollHeight > line.clientHeight;
    // Only a pointer moved over it: a picture the story scrolls under a still pointer opens nothing.
    const enter = (event: Event) => {
      const { pointerType, movementX, movementY } = event as PointerEvent;
      if (pointerType !== 'mouse' || (!movementX && !movementY)) return;
      const line = (event.target as Element).closest<HTMLElement>(`[${PICTURE}]`);
      if (!line || line.hasAttribute(OPEN) || line.hasAttribute(HOVER) || resting.has(line) || !clipped(line)) return;
      hovered.current = pictureKey(line);
      reshape(line, () => line.setAttribute(HOVER, ''));
    };
    const leave = (event: Event) => {
      const line = (event.target as Element).closest<HTMLElement>(`[${PICTURE}]`);
      if (!line || line.contains((event as PointerEvent).relatedTarget as Node | null)) return;
      resting.delete(line);
      if (!line.hasAttribute(HOVER)) return;
      hovered.current = null;
      reshape(line, () => line.removeAttribute(HOVER));
    };
    const press = (event: Event) => {
      // The inlay's own controls are the app's, slotted in from outside the root, and never a bot's button.
      if (!shadow.contains(event.target as Node)) return;
      const copy = (event.target as Element).closest<HTMLElement>(`[${COPY}]`);
      if (copy) {
        event.preventDefault();
        const said = (words: string) => {
          copy.setAttribute(COPY, words);
          setTimeout(() => copy.setAttribute(COPY, COPY_WORDS.ready), COPIED_MS);
        };
        navigator.clipboard.writeText(copy.parentElement!.querySelector(':scope > code')!.textContent!).then(() => said(COPY_WORDS.done), () => said(COPY_WORDS.failed));
        return;
      }
      const veiled = (event.target as Element).closest(`[${VEILED}]`);
      if (veiled && veil) {
        veil.open(veiled.getAttribute(VEILED)!);
        event.preventDefault();
        return;
      }
      // Before the picture's line, which holds it and would fold instead.
      const cover = (event.target as Element).closest(`[${COVER}]`);
      if (cover && veil) {
        veil.cover(cover.getAttribute(COVER)!);
        event.preventDefault();
        return;
      }
      const picture = (event.target as Element).closest<HTMLElement>(`[${PICTURE}]`);
      // A short picture, or one its character shows whole, has nothing to open, and a tap on it is the message's.
      if (picture && (picture.hasAttribute(OPEN) || picture.hasAttribute(HOVER) || clipped(picture))) {
        const pin = !picture.hasAttribute(OPEN);
        const source = pictureKey(picture);
        if (hovered.current === source) hovered.current = null;
        reshape(picture, () => {
          picture.toggleAttribute(OPEN, pin);
          picture.removeAttribute(HOVER);
        });
        if (pin) pictures?.add(source);
        else {
          pictures?.delete(source);
          resting.add(picture);
        }
        event.preventDefault();
        return;
      }
      // The nearest element that names what to run: a plain button inside one is that one's press.
      const named = (event.target as Element).closest(NAMED);
      const button = (event.target as Element).closest('button');
      if (!named && !button) return;
      // Its form's submit, which the form answers.
      if (!named && button!.type === 'submit' && button!.form) return;
      // An element with both is its trigger, as in Risu.
      const trigger = named?.getAttribute('risu-trigger') ?? null;
      onPress?.(trigger !== null ? { trigger, id: named!.getAttribute('risu-id') ?? '' } : named ? { data: named.getAttribute('risu-btn')! } : null);
    };
    // Every submit is cancelled, so a form without risu-form is a plain button's press.
    const submit = (event: Event) => {
      event.preventDefault();
      const form = event.target as HTMLFormElement;
      const name = form.getAttribute('risu-form');
      onPress?.(name ? { form: name, fields: formFields(new FormData(form, (event as SubmitEvent).submitter)) } : null);
    };
    shadow.addEventListener('click', press);
    shadow.addEventListener('submit', submit);
    shadow.addEventListener('pointermove', enter);
    shadow.addEventListener('pointerout', leave);
    return () => {
      shadow.removeEventListener('click', press);
      shadow.removeEventListener('submit', submit);
      shadow.removeEventListener('pointermove', enter);
      shadow.removeEventListener('pointerout', leave);
    };
  }, [onPress, pictures, veil]);

  // The stage is laid out against the message, outside the story's containment, which would clip it.
  return (
    <>
      <div ref={ref} className={tone === 'faded' ? `${styles.story} ${styles.faded}` : styles.story}>
        <div ref={host} data-buttons={buttons} data-quotes={quotes} data-fits={words !== 'ground' || undefined} data-bubbles={words === 'each' || undefined} data-scrollbars={scrollbarKind()}>
          {cursor && <span slot="cursor" className={styles.cursor} aria-hidden />}
          {slotted.map(({ node }, index) =>
            beside && index < illustrations.length ? (
              <div
                key={index}
                slot={inlayName(index)}
                ref={(element) => {
                  anchors.current[index] = element;
                }}
              />
            ) : (
              <div key={index} slot={inlayName(index)}>
                {node}
              </div>
            ),
          )}
        </div>
      </div>
      {beside && (
        <MarginPictures anchors={anchors} side={beside}>
          {illustrations.map(({ node }) => node)}
        </MarginPictures>
      )}
    </>
  );
}

// A bot's background (Risu's backgroundHTML), drawn as Risu draws it: sanitized as a message is, without markdown or
// the story's look, and with none of the bot's CSS, whose rules Risu scopes to its messages. It stands behind the
// story, where nothing can be pressed: what 이미지 가리기 covers is left out rather than offered.
export function StoryBackdrop({ html }: { html: string }) {
  const veil = useVeil();
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [backdropSheet()];
    const fragment = sanitize(html, false, veil);
    for (const control of fragment.querySelectorAll(`[${VEILED}], [${COVER}]`)) control.remove();
    morph(root, fragment);
  }, [html, veil]);
  useEffect(() => {
    const root = host.current!.shadowRoot!;
    const cancel = (event: Event) => event.preventDefault();
    root.addEventListener('submit', cancel);
    return () => root.removeEventListener('submit', cancel);
  }, []);
  return <div ref={host} className={styles.backdrop} aria-hidden />;
}
