import type { SpeechPart } from '../model/speech';
import { apostrophe, ENDS, QUOTED } from './quotes';

// What 음성 reads of a message (design §6.19): the text the screen shows, without its markup.

// A code block is the bot's own box (a status window, a log), not the story: skipped, quotes inside it too.
const DROPPED = /<(style|script|template|head|pre)\b[^>]*>[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->|^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2[^\n]*$|(?![\s\S]))/gim;
const BREAKS = /<\/?(br|p|div|li|tr|h[1-6]|blockquote|section|article|details|summary)\b[^>]*>/gi;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function entities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

// Markdown's marks go; a link reads as its words, a picture as nothing.
function unmarked(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+)/, '')
    .replace(/(\*{1,3}|_{2,3}|~~|`+)/g, '');
}

// The display's marks, and the corner brackets a story written as Japanese is keeps its dialogue in.
const OPENS: Record<string, SpeechPart> = { ...QUOTED, '「': 'dialogue', '『': 'dialogue' };
const ENDED: Record<string, readonly string[]> = { ...ENDS, '」': ['「'], '』': ['『'] };
const SAID = /[\p{L}\p{N}]/u;

// A line as its parts in turn: what stands between a mark and its closer on the line, without the marks, and the
// narration around it; as: the run as the line holds it, marks and all. The outermost mark names the part, so 속마음
// quoted inside dialogue is dialogue. A ' that is an apostrophe, or that a space follows, opens and closes nothing, as on
// the screen.
function partsOf(line: string): (SpeechRun & { as: string })[] {
  const runs: (SpeechRun & { as: string })[] = [];
  const narration = (text: string) => ({ part: 'narration' as const, text, as: text });
  const single = (at: number) => apostrophe(line[at - 1] ?? '', line[at + 1] ?? '');
  const opens = (at: number) => line[at]! in OPENS && !(line[at] === "'" && (single(at) || !(line[at + 1] ?? '').trim()));
  // Where the quote opened at `from` ends, paired as the screen pairs them: one opened inside it ends first.
  const endOf = (from: number) => {
    const open = [line[from]!];
    for (let at = from + 1; at < line.length; at++) {
      if ((line[at] === "'" || line[at] === '’') && single(at)) continue;
      const ended = open.findLastIndex((mark) => ENDED[line[at]!]?.includes(mark));
      if (ended === 0) return at;
      if (ended > 0) open.length = ended;
      else if (opens(at)) open.push(line[at]!);
    }
    return -1;
  };
  let told = 0;
  for (let at = 0; at < line.length; at++) {
    if (!opens(at)) continue;
    const end = endOf(at);
    if (end <= at + 1) continue;
    runs.push(narration(line.slice(told, at)), { part: OPENS[line[at]!]!, text: line.slice(at + 1, end), as: line.slice(at, end + 1) });
    told = at = end + 1;
    at--;
  }
  return [...runs, narration(line.slice(told))];
}

const linesOf = (shown: string) =>
  entities(shown.replace(DROPPED, '').replace(BREAKS, '\n').replace(/<[^>]*>/g, ''))
    .split('\n')
    .map((line) => unmarked(line).replace(/\s+/g, ' ').trim());

export type SpeechRun = { part: SpeechPart; text: string };

const kept = (only: readonly SpeechPart[]) => ({ part, text }: SpeechRun) => only.includes(part) && SAID.test(text);
const worded = (line: string) => line !== '' && !/^[-*_=]{3,}$/.test(line);

// Each stretch of a part read, without its marks, in turn: what a voice of its own may read.
export const speechRuns = (shown: string, only: readonly SpeechPart[]): SpeechRun[] =>
  linesOf(shown)
    .flatMap(partsOf)
    .filter(kept(only))
    .map(({ part, text }) => ({ part, text: text.trim() }));

// only: the parts read, each run of one a line (dialogue alone is Risu's ttsReadOnlyQuoted); null, the whole text.
export function speechText(shown: string, only: readonly SpeechPart[] | null): string {
  if (only) return speechRuns(shown, only).map(({ text }) => text).join('\n');
  return linesOf(shown).filter(worded).join('\n');
}

// The whole text, narration and all, with [n] before each run of dialogue or 속마음 among only: the nth such run
// speechRuns gives, counted from 1. What the 판단 모델 is asked who says each by.
export function markedSpeech(shown: string, only: readonly SpeechPart[]): string {
  let said = 0;
  return linesOf(shown)
    .map((line) => partsOf(line).map((run) => (run.part !== 'narration' && kept(only)(run) ? `[${++said}]${run.as}` : run.as)).join(''))
    .filter(worded)
    .join('\n');
}

// The first stretch is small so the reading starts soon; each after it may be twice the one before, up to most, the
// provider's limit. A stretch ends between paragraphs; a paragraph longer than the stretch it starts is cut between
// sentences, else between words, else at the size. A turn's paragraphs are its text's lines; a stretch holds turns of
// at most speakers voices, so one of a provider that reads in one voice a request also ends where the voice changes.
// Paragraphs of one voice next to each other are one turn.
const FIRST = 120;

export function speechParts<T extends { voice: string; text: string }>(turns: readonly T[], most: number, speakers: number): T[][] {
  const parts: T[][] = [];
  let part: T[] = [];
  let length = 0;
  let size = Math.min(FIRST, most);
  const close = () => {
    parts.push(part);
    part = [];
    length = 0;
    size = Math.min(size * 2, most);
  };
  const add = (turn: T, text: string) => {
    const last = part.at(-1);
    if (last?.voice === turn.voice) last.text = `${last.text}\n${text}`;
    else part.push({ ...turn, text });
    length += (length ? 1 : 0) + text.length;
  };
  for (const turn of turns) {
    for (const paragraph of turn.text.split('\n')) {
      if (part.length && (length + 1 + paragraph.length > size || new Set(part.map(({ voice }) => voice)).add(turn.voice).size > speakers)) close();
      let rest = paragraph;
      while (rest.length > size) {
        const at = cutAt(rest, size);
        add(turn, rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
        close();
      }
      if (rest) add(turn, rest);
    }
  }
  if (part.length) parts.push(part);
  return parts;
}

function cutAt(line: string, size: number): number {
  const window = line.slice(0, size + 1);
  const last = (pattern: RegExp) => Math.max(0, ...[...window.matchAll(pattern)].map((match) => match.index + match[0].length));
  return last(/[.!?。…]+["'”’」』)]*(?=\s)/g) || last(/\S(?=\s)/g) || size;
}
