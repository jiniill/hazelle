import { describe, expect, it } from 'vitest';
import { CONNECTION_TYPES } from '../../connectors/registry';
import { FEATURES } from '../../model/features';
import { addressOf, backTo, HOME, href, listOf, parseAddress, parseRoute, settingsPage, shelfOf, up, type Route } from './routes';

const CHARACTER = '6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b';
const CHAT = 'a0b1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c4d';

// Keyed by kind, so a new kind of route does not compile until it has an example here.
const EXAMPLES = {
  home: [{ kind: 'home' }],
  gallery: [{ kind: 'gallery', place: null }, { kind: 'gallery', place: CHARACTER }, { kind: 'gallery', place: 'bin' }],
  shelf: [
    { kind: 'shelf', character: CHARACTER },
    { kind: 'shelf', character: null },
  ],
  edit: [
    { kind: 'edit', character: CHARACTER },
    { kind: 'edit', character: CHARACTER, part: 'profile' },
    { kind: 'edit', character: CHARACTER, part: 'lore', entry: CHAT },
    { kind: 'edit', character: CHARACTER, part: 'scripts', script: 'regex-0' },
  ],
  'new-chat': [
    { kind: 'new-chat', character: CHARACTER },
    { kind: 'new-chat', character: null },
  ],
  chat: [{ kind: 'chat', id: CHAT }, { kind: 'chat', id: CHAT, find: { term: '검은 용 & a+b?', at: CHARACTER } }],
  search: [{ kind: 'search', query: '' }, { kind: 'search', query: '검은 용 & a+b?#' }],
  connections: [{ kind: 'connections' }],
  'add-connection': [{ kind: 'add-connection' }],
  connect: CONNECTION_TYPES.map((type) => ({ kind: 'connect', type })),
  'connect-direct': [
    { kind: 'connect-direct', address: '' },
    { kind: 'connect-direct', address: 'https://llm.example.com/v1?key=a b&x=1+2#top' },
  ],
  connection: [{ kind: 'connection', id: CHAT }, { kind: 'connection', id: CHAT, credentials: true }],
  prompts: [
    { kind: 'prompts', place: null, sort: null },
    { kind: 'prompts', place: CHAT, sort: null },
    { kind: 'prompts', place: null, sort: 'agent' },
    { kind: 'prompts', place: CHAT, sort: 'translate' },
  ],
  prompt: [
    { kind: 'prompt', id: CHAT, pane: null },
    { kind: 'prompt', id: CHAT, pane: 'toggles' },
    { kind: 'prompt', id: CHAT, pane: 'status' },
    { kind: 'prompt', id: CHAT, pane: 'model' },
    { kind: 'prompt', id: CHAT, pane: 'picture' },
    { kind: 'prompt', id: CHAT, pane: null, block: 'main & a+b?#' },
  ],
  personas: [{ kind: 'personas', place: null }, { kind: 'personas', place: CHAT }],
  persona: [{ kind: 'persona', id: CHAT }],
  modules: [{ kind: 'modules', place: null }, { kind: 'modules', place: CHAT }],
  module: [
    { kind: 'module', id: CHAT, pane: null },
    { kind: 'module', id: CHAT, pane: 'toggles' },
    { kind: 'module', id: CHAT, pane: 'status' },
    { kind: 'module', id: CHAT, pane: null, entry: CHARACTER },
    { kind: 'module', id: CHAT, pane: null, script: 'trigger-0' },
  ],
  plugins: [{ kind: 'plugins' }],
  plugin: [{ kind: 'plugin', id: CHAT }],
  'plugin-page': [{ kind: 'plugin-page', id: CHAT }],
  'plugin-test': [{ kind: 'plugin-test', id: CHAT }],
  'plugin-publish': [{ kind: 'plugin-publish', id: CHAT }],
  'plugin-new': [{ kind: 'plugin-new', place: null }, { kind: 'plugin-new', place: 'badge' }],
  'plugin-draft': [{ kind: 'plugin-draft', id: CHAT }],
  market: [{ kind: 'market' }],
  'market-plugin': [{ kind: 'market-plugin', share: 'AbCdEfGh_-012345' }],
  models: [{ kind: 'models' }],
  profile: [{ kind: 'profile', id: CHAT }],
  model: [
    { kind: 'model', connection: CHAT, model: 'claude-opus-5.5' },
    { kind: 'model', connection: CHAT, model: 'anthropic/claude-opus-5.5' },
    { kind: 'model', connection: CHAT, model: 'a b%c@d?e#f' },
    { kind: 'model', connection: CHAT, model: 'a//b/' },
  ],
  account: [
    { kind: 'account', section: null },
    { kind: 'account', section: 'notices' },
  ],
  usage: [{ kind: 'usage' }],
  'cache-report': [{ kind: 'cache-report' }],
  notices: [{ kind: 'notices' }],
  board: [{ kind: 'board', operator: false }, { kind: 'board', operator: true }, { kind: 'board', operator: false, category: 'news' }, { kind: 'board', operator: true, category: 'bug' }, { kind: 'board', operator: false, q: '검색 100%' }, { kind: 'board', operator: true, category: 'idea', q: 'a&b' }],
  post: [{ kind: 'post', id: 1 }, { kind: 'post', id: 4821 }],
  'board-write': [{ kind: 'board-write', operator: false }, { kind: 'board-write', operator: true }, { kind: 'board-write', operator: false, category: 'question' }],
  'board-edit': [{ kind: 'board-edit', id: 12 }],
  'board-activity': [{ kind: 'board-activity' }],
  'board-mine': [{ kind: 'board-mine' }],
  admin: [{ kind: 'admin' }],
  'admin-list': [{ kind: 'admin-list', list: 'accounts' }, { kind: 'admin-list', list: 'reports' }, { kind: 'admin-list', list: 'diagnoses' }, { kind: 'admin-list', list: 'log' }],
  setup: [{ kind: 'setup' }],
  features: [{ kind: 'features' }],
  'chat-settings': [{ kind: 'chat-settings' }],
  feature: FEATURES.map((feature) => ({ kind: 'feature', feature })),
  theme: [{ kind: 'theme' }],
  display: [{ kind: 'display' }],
  controls: [{ kind: 'controls' }],
  sounds: [{ kind: 'sounds' }],
  translator: [{ kind: 'translator' }],
  speaker: [{ kind: 'speaker' }],
  calculator: [{ kind: 'calculator' }],
  labs: [{ kind: 'labs' }],
  settings: [{ kind: 'settings' }],
  share: [{ kind: 'share', id: 'AbCd-Ef_GhIjKlMn' }],
} satisfies { [K in Route['kind']]: Extract<Route, { kind: K }>[] };

describe('routes', () => {
  it.each(Object.values(EXAMPLES).flat().map((route) => [href(route), route] as const))('%s reads back as the route it came from', (at, route) => {
    expect(parseRoute(at)).toEqual(route);
  });

  it('keeps every address the app has had', () => {
    expect(href({ kind: 'shelf', character: null })).toBe('/characters/none');
    expect(parseRoute(`/characters/${CHARACTER}/about`)).toEqual({ kind: 'edit', character: CHARACTER });
    expect(href({ kind: 'new-chat', character: null })).toBe('/chats/new');
    expect(href({ kind: 'new-chat', character: CHARACTER })).toBe(`/characters/${CHARACTER}/new`);
    expect(href({ kind: 'connect-direct', address: 'https://a.example/v1' })).toBe('/connections/new/direct?address=https%3A%2F%2Fa.example%2Fv1');
    const model = { kind: 'model', connection: CHAT, model: 'anthropic/claude-opus-5.5' } as const;
    expect(parseRoute(`/models/${CHAT}/anthropic%2Fclaude-opus-5.5`)).toEqual(model);
    expect(href(model)).toBe(`/models/${CHAT}/anthropic/claude-opus-5.5`);
    expect(parseRoute(`/modules/${CHAT}/page`)).toEqual({ kind: 'plugin-page', id: CHAT });
    expect(href({ kind: 'prompt', id: CHAT, pane: 'toggles' })).toBe(`/prompts/${CHAT}?pane=toggles`);
    expect(href({ kind: 'module', id: CHAT, pane: 'toggles' })).toBe(`/modules/${CHAT}?pane=toggles`);
  });

  it('only opens an entry in lore or the main module page, keeping a script if both are named', () => {
    expect(parseRoute(`/characters/${CHARACTER}/edit?part=profile&entry=a`)).toEqual({ kind: 'edit', character: CHARACTER, part: 'profile' });
    expect(parseRoute(`/characters/${CHARACTER}/edit?part=lore&entry=a&script=b`)).toEqual({ kind: 'edit', character: CHARACTER, part: 'lore', entry: 'a' });
    expect(parseRoute(`/modules/${CHAT}?pane=status&entry=a`)).toEqual({ kind: 'module', id: CHAT, pane: 'status' });
    expect(parseRoute(`/modules/${CHAT}?entry=a&script=b`)).toEqual({ kind: 'module', id: CHAT, pane: null, script: 'b' });
    expect(parseRoute(`/modules/${CHAT}?entry=`)).toEqual({ kind: 'module', id: CHAT, pane: null });
  });

  it('opens a part, a block or a script only where it can stand, as it does a pane', () => {
    expect(parseRoute(`/characters/${CHARACTER}/edit?part=nope&script=regex-0`)).toEqual({ kind: 'edit', character: CHARACTER });
    expect(parseRoute(`/characters/${CHARACTER}/edit?part=lore&script=regex-0`)).toEqual({ kind: 'edit', character: CHARACTER, part: 'lore' });
    expect(parseRoute(`/prompts/${CHAT}?pane=nope`)).toEqual({ kind: 'prompt', id: CHAT, pane: null });
    expect(parseRoute(`/prompts/${CHAT}?pane=toggles&block=main`)).toEqual({ kind: 'prompt', id: CHAT, pane: 'toggles' });
    expect(parseRoute(`/modules/${CHAT}?pane=toggles&script=regex-0`)).toEqual({ kind: 'module', id: CHAT, pane: 'toggles' });
  });

  it.each(['/nope', '/characters/', '/characters/abc', '/characters/none/about', `/characters/${CHARACTER}/other`, '/chats', `/chats/${CHAT}/x`, '/connections/', '/connections/new/nope', '/prompts/abc', `/prompts/${CHAT}/x`, `/connections/abc/model`, `/connections/${CHAT}/model`, '/personas/abc', `/personas/${CHAT}/x`, '/modules/abc', `/modules/${CHAT}/x`, '/plugins/abc', `/plugins/${CHAT}/x`, '/plugins/drafts', '/plugins/drafts/abc', '/plugins/new/x', '/models/abc', `/models/abc/x`, `/models/${CHAT}/%E0%A4%A`, '/settings/x', '/settings/chat/nope', '/settings/chat/memory/x', '/settings/memory/x', '/account/sent', '/board/0', '/board/01', '/board/abc', '/board/12/x', '/board/write/x'])(
    '%s is home',
    (at) => {
      expect(parseRoute(at)).toEqual(HOME);
    },
  );

  it('opens a chat from 채팅 검색 only at a message it can name', () => {
    expect(parseRoute(`/chats/${CHAT}?find=용&at=abc`)).toEqual({ kind: 'chat', id: CHAT });
    expect(parseRoute(`/chats/${CHAT}?find=&at=${CHARACTER}`)).toEqual({ kind: 'chat', id: CHAT });
  });

  it('sends 뒤로 from a chat to its character’s chats, or home when the chat is not there', () => {
    expect(backTo(up({ kind: 'chat', id: CHAT }, CHARACTER), false)).toEqual({ to: { kind: 'shelf', character: CHARACTER }, label: '채팅 목록' });
    expect(up({ kind: 'chat', id: CHAT }, null)).toEqual({ kind: 'shelf', character: null });
    expect(up({ kind: 'chat', id: CHARACTER })).toEqual(HOME);
    expect(up({ kind: 'gallery', place: CHARACTER })).toEqual({ kind: 'gallery', place: null });
    expect(shelfOf({ kind: 'chat', id: CHAT }, CHARACTER)).toBe(CHARACTER);
    expect(shelfOf({ kind: 'chat', id: CHAT }, null)).toBeNull();
    expect(shelfOf({ kind: 'chat', id: CHAT })).toBeUndefined();
    expect(shelfOf({ kind: 'edit', character: CHARACTER })).toBe(CHARACTER);
    expect(shelfOf(HOME, CHARACTER)).toBeUndefined();
  });

  it('sends 뒤로 from a phone’s character page to its chats', () => {
    expect(backTo(up({ kind: 'edit', character: CHARACTER }), false)).toEqual({ to: { kind: 'shelf', character: CHARACTER }, label: '채팅 목록' });
  });
});


it("opens a plugin's page without a list pane or chat, with the plugin as the way back", () => {
  const route = { kind: 'plugin-page', id: CHAT } as const;
  expect(href(route)).toBe(`/plugins/${CHAT}/page`);
  expect(up(route)).toEqual({ kind: 'plugin', id: CHAT });
  expect(listOf(route)).toBeNull();
  expect(settingsPage(route)).toBe('plugins');
  expect(shelfOf(route)).toBeUndefined();
});

it('opens 둘러보기 and a listed plugin in 설정 › 플러그인, each a step under the one before', () => {
  const plugin = { kind: 'market-plugin', share: 'AbCdEfGh_-012345' } as const;
  expect(parseRoute('/plugins/market')).toEqual({ kind: 'market' });
  expect(parseRoute('/plugins/market/AbCdEfGh_-012345')).toEqual(plugin);
  expect(parseRoute('/plugins/market/short')).toEqual({ kind: 'home' });
  expect(href(plugin)).toBe('/plugins/market/AbCdEfGh_-012345');
  expect(up(plugin)).toEqual({ kind: 'market' });
  expect(up({ kind: 'market' })).toEqual({ kind: 'plugins' });
  expect(settingsPage(plugin)).toBe('plugins');
});

it("opens a plugin's 게시 in 설정 › 플러그인, the plugin as the way back", () => {
  const route = { kind: 'plugin-publish', id: CHAT } as const;
  expect(parseRoute(`/plugins/${CHAT}/publish`)).toEqual(route);
  expect(href(route)).toBe(`/plugins/${CHAT}/publish`);
  expect(up(route)).toEqual({ kind: 'plugin', id: CHAT });
  expect(settingsPage(route)).toBe('plugins');
});

it("goes back from a module's 토글 page to the module", () => {
  expect(up({ kind: 'module', id: CHAT, pane: 'toggles' })).toEqual({ kind: 'module', id: CHAT, pane: null });
});

it("opens a chat feature on its own page and takes its scope back to the chat settings", () => {
  const route = { kind: 'feature', feature: 'memory' } as const;
  expect(href(route)).toBe('/settings/memory');
  expect(parseRoute('/settings/chat/memory')).toEqual(route);
  expect(settingsPage(route)).toBe('memory');
  for (const page of [route, { kind: 'chat-settings' }] as const) {
    expect(listOf(page)).toBeNull();
    expect(up({ ...page, here: true })).toEqual({ kind: 'features', here: true });
    expect(up(page)).toEqual({ kind: 'features' });
  }
  expect(parseRoute('/settings/features')).toEqual({ kind: 'features' });
  expect(listOf({ kind: 'features' })).toBeNull();
  for (const page of [route, { kind: 'features' }, { kind: 'setup' }, { kind: 'chat-settings' }, { kind: 'settings' }] as const) {
    const scoped = { ...page, here: true } as const;
    expect(parseRoute(href(scoped))).toEqual(scoped);
  }
  for (const kind of ['features', 'setup'] as const) {
    expect(up({ kind })).toEqual({ kind: 'settings' });
    expect(up({ kind, here: true })).toEqual({ kind: 'settings', here: true });
  }
  expect(settingsPage({ kind: 'features' })).toBe('features');
});

it("opens a tool as 설정's own page at its own path, its way back 설정, and the old list's path as home", () => {
  for (const [route, path] of [[{ kind: 'translator' }, '/tools/translator'], [{ kind: 'speaker' }, '/tools/speaker'], [{ kind: 'calculator' }, '/tools/calculator']] as const) {
    expect(href(route)).toBe(path);
    expect(parseRoute(path)).toEqual(route);
    expect(up(route)).toEqual({ kind: 'settings' });
    expect(settingsPage(route)).toBe(route.kind);
  }
  expect(parseRoute('/tools')).toEqual(HOME);
});

it('opens the compose with 운영자에게만 preset from ?to=operator, and goes back from an edit to its post and from a post to the list', () => {
  expect(parseRoute('/board/write?to=operator')).toEqual({ kind: 'board-write', operator: true });
  expect(up({ kind: 'board-edit', id: 7 })).toEqual({ kind: 'post', id: 7 });
  expect(up({ kind: 'post', id: 7 })).toEqual({ kind: 'board', operator: false });
});

it('lands the old 새 소식 address of 계정 on the board\'s 소식', () => {
  expect(parseRoute('/account?section=news')).toEqual({ kind: 'board', operator: false, category: 'news' });
});

describe('a layer in the address', () => {
  const CHAT = '/chats/00000000-0000-4000-8000-000000000001';
  it('rides in the hash over the page it was opened from', () => {
    const at = `${CHAT}#/settings/display`;
    expect(parseAddress(at)).toEqual({ route: { kind: 'display' }, under: parseRoute(CHAT) });
    expect(addressOf(parseAddress(at))).toBe(at);
  });
  it('stands over home from its own path, and ignores a hash that names no layer', () => {
    expect(parseAddress('/settings/display')).toEqual({ route: { kind: 'display' }, under: HOME });
    expect(parseAddress(`${CHAT}#/chats/new`)).toEqual({ route: parseRoute(CHAT), under: null });
    expect(parseAddress(`${CHAT}#key`)).toEqual({ route: parseRoute(CHAT), under: null });
  });
});
