import { expect, it } from 'vitest';
import { bareModel } from '../../connectors/chat-completions';
import type { Route } from '../../runtime/models/assignment';
import { webSearchTools } from './ChatWebSearch';

const route = (type: string): Route => ({ connection: { kind: 'connection', id: 'c', parent: null, rev: 1, value: { type, label: type, baseUrl: null, protocol: null, accounts: [{ id: 'key', secret: 'key' }], turns: null, starred: [] } }, model: bareModel('m') });
const offered = (on: boolean, at: Parameters<typeof webSearchTools>[0]['route']) => webSearchTools({ route: at, on, onChange: () => {} }).map(({ key, live }) => [key, live]);

it('is offered where the provider has a search of its own, and wherever it is on so that it can be turned off', () => {
  expect(offered(false, route('openrouter'))).toEqual([['web-search', false]]);
  expect(offered(false, route('google'))).toEqual([['web-search', false]]);
  expect(offered(false, route('groq'))).toEqual([]);
  expect(offered(false, { kind: 'no-model' })).toEqual([]);
  expect(offered(true, route('groq'))).toEqual([['web-search', true]]);
  expect(offered(true, { kind: 'no-model' })).toEqual([['web-search', true]]);
});
