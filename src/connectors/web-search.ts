import type { ConnectionType, StreamFacts, WebSearched } from './types';

const found = (facts: StreamFacts) => (facts.webSearch ??= { queries: [], sources: [] });

// A stream may say the same query or page again in a later event, so each is kept once.
export function noteQuery(facts: StreamFacts, query: unknown) {
  if (typeof query !== 'string' || !query) return;
  const { queries } = found(facts);
  if (!queries.includes(query)) queries.push(query);
}

export function noteSource(facts: StreamFacts, url: unknown, title: unknown) {
  if (typeof url !== 'string' || !url) return;
  const { sources } = found(facts);
  if (!sources.some((source) => source.url === url)) sources.push({ url, title: typeof title === 'string' && title ? title : null });
}

// null for a reply that says nothing of a search: no query, no page, and no search counted in its usage.
export function webSearchOf(facts: StreamFacts, type: ConnectionType | null): WebSearched | null {
  const billed = type?.webSearch?.billed?.(facts.rawUsage) || null;
  if (!facts.webSearch && !billed) return null;
  return { ...found(facts), ...(billed && { billed }) };
}
