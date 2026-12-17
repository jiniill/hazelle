import { assetsOf, assetUrl, mainOf } from './assets';
import { unescapeCbs } from './cbs/escape';
import { evaluate, Runaway } from './cbs/evaluate';
import { BACKGROUND } from './cbs/tags';
import type { RanAway } from './pipeline';
import { progressed } from './progress';
import type { Box } from './regex/scripts';
import { contexts, passKey, renderChat, type ChatScope, type LuaDisplay, type Missed } from './render';

// Extract styles from texts, status boxes and pack backgroundHTML into chat-wide css, as Risu does.
// drawn indexes pack regex per message; boxes are the extracted 상태창 지정 output. unfound includes background assets.
// translated: each message's translation as shown, with the boxes its own display drew, null without one; read through
// readingOf.
// picture: the character's background asset, which Risu keeps but never draws, for the app to draw under background;
// null when it has none. background: the packs' backgroundHTML past CBS and the display regex, its styles taken out,
// which Risu draws behind the chat; '' when only styles stand there.
// pass means Lua editDisplay has pending messages; stopped records a Runaway, with runaway backgroundHTML omitted.
// sized: some text of it read the screen's size ({{screenwidth}}, {{screenheight}}), so it is another display at
// another size; one that read none stands as it is whatever the window does.
export type Display = { texts: string[]; translated: ({ text: string; boxes: Box[] } | null)[]; css: string; picture: string | null; background: string; drawn: number[][]; boxes: Box[][]; pass: boolean; unfound: string[]; sized: boolean; stopped: Runaway | null };

export type DisplayWork = { items: Missed[]; staged: string[]; start: [string, string][] };
// translated: the row is the message's translation, which has no drawn of its own.
export type DisplayPatch = { rows: { index: number; text: string; drawn: number[]; boxes: Box[]; translated?: true }[]; css: string; pass: boolean; unfound: string[]; sized: boolean; stopped: Runaway | null };

// What the reader reads of a message: its translation, unless it has none or its original is asked for. A script
// whose box the translation's display did not draw (its words no longer match) keeps the message's own box, so the
// status window never goes back to an older message's.
export function readingOf({ texts, boxes, translated }: Pick<Display, 'texts' | 'boxes' | 'translated'>, index: number, original: boolean): { text: string; boxes: Box[] } {
  const translation = original ? null : translated[index];
  if (!translation) return { text: texts[index]!, boxes: boxes[index]! };
  const own = boxes[index]!.filter(({ script }) => !translation.boxes.some((box) => box.script === script));
  return { text: translation.text, boxes: own.length ? [...translation.boxes, ...own] : translation.boxes };
}

export const display = (scope: ChatScope, take: ReadonlySet<number> = new Set(), lua?: LuaDisplay): Display => new DisplayPass(scope, take, lua).value;

export class DisplayPass {
  readonly value: Display;
  readonly work: DisplayWork | null;
  private readonly rendered: ReturnType<typeof renderChat>;
  private readonly byVersion: Map<string, number>;
  private readonly missing: Set<string>;
  private readonly backgroundStyles: string[] = [];
  private readonly textStyles: string[][];
  private readonly boxStyles: string[][];
  private readonly translatedStyles: string[][];
  // The CBS the display runs outside any message: the backgroundHTML's and a <risu-style>'s.
  private readonly cbs: (text: string) => string;
  // A <risu-style>'s CSS as its CBS reads it, by that CSS: everything the read takes is fixed for the pass.
  private readonly styles = new Map<string, string>();
  private ownStop: Runaway | null = null;

  constructor(scope: ChatScope, take: ReadonlySet<number>, lua?: LuaDisplay) {
    const rendered = renderChat('display', scope, take, lua);
    this.rendered = rendered;
    this.byVersion = new Map(scope.messages.map(({ id }, index) => [id, index]));
    this.missing = new Set(rendered.missed.map(({ version, translated }) => passKey(version, translated)));
    this.work = rendered.missed.length ? { items: rendered.missed, staged: rendered.staged, start: rendered.start } : null;
    // Read with the variables as the last message left them, as Risu reads it with the chat's current ones, and passed
    // through the display scripts as Risu passes it: bots fill placeholders in their CSS ({border}, <<PCFont>>) there.
    // A <risu-style>'s CSS is read the same way, outside any message, as Risu reads it when it draws one.
    this.cbs = outside(scope, rendered, BACKGROUND);
    const main = mainOf(assetsOf(scope.assets, 'background'));
    const background: string[] = [];
    for (const pack of scope.packs) {
      if (!pack.background) continue;
      try {
        background.push(this.stripStyles(unescapeCbs(rendered.scripts.apply('display', pack.background, { index: -1, cbs: this.cbs }).text), this.backgroundStyles));
      } catch (error) {
        if (!(error instanceof Runaway)) throw error;
        this.ownStop ??= error;
      }
    }
    this.textStyles = rendered.texts.map(() => []);
    this.boxStyles = rendered.boxes.map(() => []);
    this.translatedStyles = rendered.translated.map(() => []);
    progressed('styles');
    const texts = rendered.texts.map((text, index) => this.stripStyles(text, this.textStyles[index]!));
    const boxes = rendered.boxes.map((rows, index) => rows.map((box) => ({ ...box, html: this.stripStyles(box.html, this.boxStyles[index]!) })));
    // One that did not pass the display stage is shown as it is, its styles where they stand.
    const translated = rendered.translated.map((each, index) => each && (each.passed ? this.styled(each.text, each.boxes, this.translatedStyles[index]!) : { text: each.text, boxes: each.boxes }));
    // Joined as Risu joins the character's to the modules'.
    this.value = { texts, translated, boxes, drawn: rendered.drawn, css: this.css(), picture: main ? assetUrl(main.id) : null, background: background.join('\n').trim(), pass: this.missing.size > 0, unfound: [...rendered.unfound!], sized: rendered.sized!.read, stopped: rendered.stopped ?? this.ownStop };
  }

  patch(items: { version: string; text: string; wrote: [string, string][]; translated?: true }[]): DisplayPatch {
    const rows: DisplayPatch['rows'] = [];
    for (const { version, text, wrote, translated } of items) {
      const index = this.byVersion.get(version);
      if (index === undefined) continue;
      const next = this.rendered.finish!(index, text, wrote);
      const failures = this.rendered.failures[translated ? 'translated' : 'display'];
      if (next.stopped) failures.set(index, next.stopped);
      else failures.delete(index);
      this.missing.delete(passKey(version, translated));
      if (translated) {
        this.translatedStyles[index] = [];
        const row = this.styled(next.text, next.boxes, this.translatedStyles[index]!);
        rows.push({ index, ...row, drawn: [], translated });
        this.value.translated[index] = row;
        continue;
      }
      this.textStyles[index] = [];
      this.boxStyles[index] = [];
      const row = { index, text: this.stripStyles(next.text, this.textStyles[index]!), drawn: next.drawn, boxes: next.boxes.map((box) => ({ ...box, html: this.stripStyles(box.html, this.boxStyles[index]!) })) };
      rows.push(row);
      this.value.texts[index] = row.text;
      this.value.drawn[index] = row.drawn;
      this.value.boxes[index] = row.boxes;
    }
    progressed('styles');
    let first = Infinity;
    let stopped: Runaway | null = null;
    for (const errors of Object.values(this.rendered.failures)) for (const [index, error] of errors) {
      if (index < first) { first = index; stopped = error; }
    }
    const patch = { rows, css: this.css(), pass: this.missing.size > 0, unfound: [...this.rendered.unfound!], sized: this.rendered.sized!.read, stopped: stopped ?? this.ownStop };
    this.value.css = patch.css;
    this.value.unfound = patch.unfound;
    this.value.sized = patch.sized;
    this.value.pass = patch.pass;
    this.value.stopped = patch.stopped;
    return patch;
  }

  private styled(text: string, boxes: Box[], blocks: string[]) {
    return { text: this.stripStyles(text, blocks), boxes: boxes.map((box) => ({ ...box, html: this.stripStyles(box.html, blocks) })) };
  }

  // A <risu-style> whose CBS runs away is left empty, and the display says it stopped.
  private stripStyles(text: string, blocks: string[]): string {
    return stripStyles(text, blocks, (css) => {
      let read = this.styles.get(css);
      if (read !== undefined) return read;
      try {
        read = unescapeCbs(this.cbs(css));
      } catch (error) {
        if (!(error instanceof Runaway)) throw error;
        this.ownStop ??= error;
        read = '';
      }
      this.styles.set(css, read);
      return read;
    });
  }

  private css(): string {
    // Styles cascade in the original order: backgrounds, every text, then every taken box, not text/box pairs. A
    // translation's are its message's own again, save what its words changed.
    return [...new Set([...this.backgroundStyles, ...this.textStyles.flat(), ...this.boxStyles.flat(), ...this.translatedStyles.flat()].map((block) => block.trim()))].join('\n');
  }
}

// CBS read outside any message, which writes no variable.
function outside(scope: ChatScope, rendered: ReturnType<typeof renderChat>, seed: string) {
  const context = contexts(scope, 'display', null, '', rendered.unfound, rendered.sized)({ seed }, rendered.variables);
  return (text: string) => evaluate(text, context);
}

// A card's 시작 전 설문 page (Risu's onboarding html) as Risu reads it before a chat begins: its CBS read with the chat's
// start, as a background's is outside any message, its styles taken out for the page's own sheet. Drawn as HTML without
// markdown, as a background is.
export function onboardingPage(scope: ChatScope, html: string): { html: string; css: string } | RanAway {
  try {
    const read = outside(scope, renderChat('display', scope), 'onboarding');
    const cbs = (text: string) => unescapeCbs(read(text));
    const blocks: string[] = [];
    const page = stripStyles(cbs(html), blocks, cbs);
    return { html: page, css: blocks.join('\n') };
  } catch (error) {
    if (error instanceof Runaway) return { kind: 'runaway' };
    throw error;
  }
}

// <risu-style> is a style in Risu's own stored form, the hex of its CSS's UTF-8, which a bot's script may write itself.
// Read as Risu's Buffer reads hex: pair by pair as parseInt reads each, up to the first pair that reads as no number,
// an odd last digit dropped. Its CSS then gets a CBS pass of its own, as in Risu.
function fromHex(hex: string): string {
  const bytes: number[] = [];
  for (let at = 0; at + 1 < hex.length; at += 2) {
    const byte = parseInt(hex.slice(at, at + 2), 16);
    if (Number.isNaN(byte)) break;
    bytes.push(byte);
  }
  return new TextDecoder().decode(Uint8Array.from(bytes));
}

// A <style> left open runs to the end of its text, as a browser reads it; bots' backgroundHTML often ends that way.
// One pass, taking what /<style\b[^>]*>([\s\S]*?)(?:<\/style\s*>|$)/gi takes: that regex rescans to the end for each
// opener with no > after it, and no opener after that one has a > either.
export function stripStyles(text: string, blocks: string[], cbs: (css: string) => string): string {
  const opener = /<(risu-)?style\b/gi;
  const closers = { plain: /<\/style\s*>/gi, hex: /<\/risu-style\s*>/gi };
  let kept = '';
  let from = 0;
  for (let found = opener.exec(text); found; found = opener.exec(text)) {
    const open = text.indexOf('>', opener.lastIndex);
    if (open === -1) break;
    const closer = found[1] ? closers.hex : closers.plain;
    closer.lastIndex = open + 1;
    const end = closer.exec(text);
    const body = text.slice(open + 1, end ? end.index : text.length);
    blocks.push(found[1] ? cbs(fromHex(body)) : body);
    kept += text.slice(from, found.index);
    from = opener.lastIndex = end ? closer.lastIndex : text.length;
  }
  return kept + text.slice(from);
}
