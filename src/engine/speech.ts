import type { SpeechPart } from '../model/speech';
import { apostrophe, QUOTED } from './quotes';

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
const OPENS: Record<string, { part: SpeechPart; close: string }> = {
  ...Object.fromEntries(Object.entries(QUOTED).map(([mark, part]) => [mark, { part, close: mark === '“' ? '”' : mark === '‘' ? '’' : mark }])),
  '「': { part: 'dialogue', close: '」' },
  '『': { part: 'dialogue', close: '』' },
};
const SAID = /[\p{L}\p{N}]/u;

// A line as its parts in turn: what stands between a mark and its closer on the line, without the marks, and the
// narration around it. The outermost mark names the part, so 속마음 quoted inside dialogue is dialogue. A ' that is
// an apostrophe, or that a space follows, opens and closes nothing, as on the screen.
function partsOf(line: string): { part: SpeechPart; text: string }[] {
  const runs: { part: SpeechPart; text: string }[] = [];
  const single = (at: number) => apostrophe(line[at - 1] ?? '', line[at + 1] ?? '');
  let told = 0;
  for (let at = 0; at < line.length; at++) {
    const open = OPENS[line[at]!];
    if (!open || (line[at] === "'" && (single(at) || !(line[at + 1] ?? '').trim()))) continue;
    let end = line.indexOf(open.close, at + 1);
    while (end !== -1 && open.part === 'thought' && single(end)) end = line.indexOf(open.close, end + 1);
    if (end <= at + 1) continue;
    runs.push({ part: 'narration', text: line.slice(told, at) }, { part: open.part, text: line.slice(at + 1, end) });
    told = at = end + 1;
    at--;
  }
  return [...runs, { part: 'narration', text: line.slice(told) }];
}

// only: the parts read, each stretch of one a line (dialogue alone is Risu's ttsReadOnlyQuoted); null, the whole text.
export function speechText(shown: string, only: readonly SpeechPart[] | null): string {
  const plain = entities(shown.replace(DROPPED, '').replace(BREAKS, '\n').replace(/<[^>]*>/g, ''));
  const lines = plain.split('\n').map((line) => unmarked(line).replace(/\s+/g, ' ').trim());
  if (!only) return lines.filter((line) => line !== '' && !/^[-*_=]{3,}$/.test(line)).join('\n');
  return lines
    .flatMap(partsOf)
    .filter(({ part, text }) => only.includes(part) && SAID.test(text))
    .map(({ text }) => text.trim())
    .join('\n');
}

// The first stretch is small so the reading starts soon; each after it may be twice the one before, up to most, the
// provider's limit. A stretch ends between paragraphs; a paragraph longer than the stretch it starts is cut between
// sentences, else between words, else at the size.
const FIRST = 120;

export function speechParts(text: string, most: number): string[] {
  const parts: string[] = [];
  let part = '';
  let size = Math.min(FIRST, most);
  const close = () => {
    parts.push(part);
    part = '';
    size = Math.min(size * 2, most);
  };
  for (const paragraph of text.split('\n')) {
    if (part && part.length + 1 + paragraph.length > size) close();
    let rest = paragraph;
    while (rest.length > size) {
      const at = cutAt(rest, size);
      part = rest.slice(0, at).trim();
      rest = rest.slice(at).trim();
      close();
    }
    if (rest) part = part ? `${part}\n${rest}` : rest;
  }
  if (part) parts.push(part);
  return parts;
}

function cutAt(line: string, size: number): number {
  const window = line.slice(0, size + 1);
  const last = (pattern: RegExp) => Math.max(0, ...[...window.matchAll(pattern)].map((match) => match.index + match[0].length));
  return last(/[.!?。…]+["'”’」』)]*(?=\s)/g) || last(/\S(?=\s)/g) || size;
}
