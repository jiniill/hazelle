import { expect, it, vi } from 'vitest';
import { readTool } from '../../engine/import/tool';
import { setModels } from '../library/pack';
import { setCallRoute, type CallRoute } from '../models/relay';
import { answerable, pluginChat, saying, stubRelay, testServer } from '../testing';
import { importTool } from './store';

const server = testServer();

const FLOOD = `//@api 1
//@name flood
//@author jin
//@uses model
//@menu go 가
hazelle.on('menu', async (chat) => {
  const told = [];
  for (let i = 0; i < 21; i++) {
    const answer = await chat.model('main', [{ role: 'user', content: 'hi' }]);
    told.push(answer.ok ? 'ok' : answer.reason);
  }
  chat.state.set('told', told.join(' '));
});
`;

it.each<CallRoute>(['server', 'browser'])('refuses a plugin its 21st model call in a minute as flood, through %s', (route) => pluginChat(server, async (session) => {
  const read = readTool(new TextEncoder().encode(FLOOD));
  if (!read.ok) throw new Error(read.failure.kind);
  const saved = await importTool(session.store, session.files, read.tool);
  if (!saved.ok) throw new Error(saved.error);
  await setModels(session.store, { kind: 'module', id: saved.data.id }, true);
  await answerable(session);
  await setCallRoute(session.store, route);
  return saved.data.id;
}, async (run) => {
  stubRelay(() => saying('ok'));
  const served = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url.startsWith('https://') ? Promise.resolve(saying('ok')) : served(url, init)));
  const { writes } = await run({ kind: 'menu', item: 'go' });
  expect(writes[0]![1]).toContain(`${'ok '.repeat(20)}flood`);
}), 30_000);
