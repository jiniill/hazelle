import { useState, type ReactNode, type Ref } from 'react';
import { Empty, isComposing, SearchField, type Marked } from '../ui';
import { litIn, matches, SEARCH_FROM, snippetAt } from './search';
import { noResults } from './words';

// Enter picks only a nonempty search's first result; otherwise it could select an item inside a hidden folder.
// Parent-owned query may outlive the list; ref lets callers focus on open.
export type SearchOptions<T> = { content?: (item: T) => string; ref?: Ref<HTMLInputElement>; onEnter?: (first: T) => void; query?: readonly [string, (query: string) => void] };

// One list's search: the field shows from SEARCH_FROM items and stays while words are typed, so a list shrinking
// under a search keeps the field that filters it.
export function useSearch<T>(items: readonly T[], label: string, texts: (item: T) => string[], options: SearchOptions<T> = {}) {
  const own = useState('');
  const [query, setQuery] = options.query ?? own;
  const { ref, onEnter } = options;
  const words = query.trim();
  const snippets = new Map<T, Marked>();
  const primary = words ? items.filter((item) => {
    if (matches(words, ...texts(item))) return true;
    if (options.content) {
      const hit = litIn(options.content(item), words);
      if (typeof hit !== 'string') snippets.set(item, snippetAt(hit.text, hit.from, hit.to));
    }
    return false;
  }) : items;
  const found = snippets.size ? [...primary, ...snippets.keys()] : primary;
  const first = found[0];
  const none = words !== '' && found.length === 0 ? noResults(words) : null;
  return {
    words,
    clear: () => setQuery(''),
    found,
    snippets,
    field: (items.length >= SEARCH_FROM || words !== '') && (
      <SearchField
        size="sm"
        label={label}
        value={query}
        onChange={setQuery}
        ref={ref}
        onKeyDown={
          onEnter &&
          ((event) => {
            if (event.key !== 'Enter' || isComposing(event.nativeEvent) || !words || first === undefined) return;
            event.preventDefault();
            onEnter(first);
          })
        }
      />
    ),
    none,
    // Keep results/no-match copy in the list's own empty-state style.
    shown: (list: ReactNode, results: (found: readonly T[]) => ReactNode, empty: 'body' | 'section' = 'section') =>
      !words ? list : none === null ? results(found) : <Empty variant={empty}>{none}</Empty>,
  };
}
