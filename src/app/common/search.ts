import type { Marked } from '../ui';

export const SEARCH_FROM = 8;

// The text with the words lit where matches finds them in it; the text alone where it finds them elsewhere.
export function litIn(text: string, words: string): Marked {
  const sought = words.trim().toLowerCase();
  const from = text.toLowerCase().indexOf(sought);
  return from < 0 ? text : { text, from, to: from + sought.length };
}

export const matches = (words: string, ...texts: string[]) => texts.join(' ').toLowerCase().includes(words.trim().toLowerCase());

const LEAD = 24;
const TAIL = 120;

export function snippetAt(text: string, at: number, end: number): Marked {
  const start = at > LEAD ? at - LEAD : 0;
  const lead = start ? '…' : '';
  const from = lead.length + at - start;
  // A line break is a space in a row's one or two lines; the places keep their offsets.
  const shown = lead + text.slice(start, end + TAIL).replace(/\s/g, ' ');
  return { text: shown, from, to: lead.length + end - start };
}
