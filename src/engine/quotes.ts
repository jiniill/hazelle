// The marks a story's quotes stand in and what each says. The display's marks (engine/display) and what 음성 reads
// (engine/speech) both go by these.
export type Quoted = 'dialogue' | 'thought';

export const QUOTED = { '"': 'dialogue', '“': 'dialogue', "'": 'thought', '‘': 'thought' } as const satisfies Record<string, Quoted>;

// The openings a mark ends. A straight mark ends its own alone, so "a" inside “…” stays inside it; a curly closer ends
// a straight opening too, since a model opens with " and closes with ”.
export const ENDS: Record<string, readonly string[]> = { '"': ['"'], '“': [], '”': ['“', '"'], "'": ["'"], '‘': [], '’': ['‘', "'"] };

// don't, it’s: an apostrophe after a Latin letter or digit, before a letter. A Korean '속마음'이라고 closes its quote.
const APOSTROPHE_BEFORE = /[\p{Script=Latin}\d]/u;
const APOSTROPHE_AFTER = /[\p{L}\d]/u;

export const apostrophe = (before: string, after: string) => APOSTROPHE_BEFORE.test(before) && APOSTROPHE_AFTER.test(after);
