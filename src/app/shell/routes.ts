import { CALCULATOR_PAGE } from '../../contracts/prices';
import { CONNECTION_TYPES } from '../../connectors/registry';
import type { ConnectionType } from '../../connectors/types';
import { CATEGORIES, type Category } from '../../contracts/board';
import { SHARE_ID, SHARE_PAGE } from '../../contracts/shares';
import { FEATURES, type Feature } from '../../model/features';
import type { Shelf } from '../../model/library';
import { PROMPT_SORTS, type PromptSort } from '../../model/prompt';

const ACCOUNT_SECTIONS = ['notices'] as const;
export type AccountSection = (typeof ACCOUNT_SECTIONS)[number];
const PROMPT_PANES = ['read', 'toggles', 'status', 'model', 'picture', 'variables', 'modules', 'features'] as const;
export type PromptPane = (typeof PROMPT_PANES)[number];
const CHARACTER_PARTS = ['profile', 'character', 'greetings', 'instructions', 'lore', 'modules', 'features', 'scripts', 'toggles', 'status', 'variables', 'assets', 'illustration', 'display'] as const;
const MODULE_PANES = ['toggles', 'status'] as const;
type ModulePane = (typeof MODULE_PANES)[number];
export type CharacterPart = (typeof CHARACTER_PARTS)[number];

type Closed = { script?: never; entry?: never };
type ScriptOpen = { script?: string; entry?: never };
type EntryOpen = { entry?: string; script?: never };
// What of a character's editor or a module's page is open: no part is the editor's list of parts.
export type CharacterAt = ({ part?: CharacterPart } & Closed) | ({ part: 'scripts' } & ScriptOpen) | ({ part: 'lore' } & EntryOpen);
export type ModuleAt = ({ pane: ModulePane | null } & Closed) | ({ pane: null } & (ScriptOpen | EntryOpen));

// These paths are what a reload, a bookmark and the browser's back button land on, so an existing one never changes.
export type Route =
  | { kind: 'home' }
  | { kind: 'gallery'; place: string | null }
  // character null is 캐릭터 없이.
  | { kind: 'shelf'; character: string | null }
  | ({ kind: 'edit'; character: string } & CharacterAt)
  | { kind: 'new-chat'; character: string | null }
  // find: opened from 채팅 검색, at the message holding the term, the chat's own search seeded with it.
  | { kind: 'chat'; id: string; find?: { term: string; at: string } }
  // 채팅 검색 (design F3): query as typed.
  | { kind: 'search'; query: string }
  | { kind: 'connections' }
  | { kind: 'add-connection' }
  | { kind: 'connect'; type: ConnectionType }
  // '' when there was none.
  | { kind: 'connect-direct'; address: string }
  | { kind: 'connection'; id: string; credentials?: true }
  // pane: the prompt editor's tab that is open, which a door to a prompt's 토글, 모델, 이미지 or 기본 변수 names; null, its blocks.
  // block: the block open in its place, none for the list of blocks.
  // place on a list of things that folders hold: a folder's id, or null for the top.
  | { kind: 'prompts'; place: string | null; sort: PromptSort | null }
  | { kind: 'prompt'; id: string; pane: PromptPane | null; block?: string }
  | { kind: 'personas'; place: string | null }
  | { kind: 'persona'; id: string }
  | { kind: 'modules'; place: string | null }
  | ({ kind: 'module'; id: string } & ModuleAt)
  // A plugin is stored as a module that holds a tool; id is that module's.
  | { kind: 'plugins' }
  | { kind: 'plugin'; id: string }
  | { kind: 'plugin-page'; id: string }
  // The installed file run on a chat, saving nothing.
  | { kind: 'plugin-test'; id: string }
  // 게시: the plugin's share link, its first version or the next.
  | { kind: 'plugin-publish'; id: string }
  // 둘러보기: the plugins listed by their authors, and one of them by its share's id.
  | { kind: 'market' }
  | { kind: 'market-plugin'; share: string }
  // place: the studio card it was opened from, which fills the ask.
  | { kind: 'plugin-new'; place: string | null }
  // A plugin being written in the studio (a tooldraft row), not yet one or not yet applied.
  | { kind: 'plugin-draft'; id: string }
  | { kind: 'models' }
  | { kind: 'profile'; id: string }
  // model: an added model's key (connectors/types entryKey), which may hold any character; the path carries it escaped.
  | { kind: 'model'; connection: string; model: string }
  // section opens the page at 운영자가 보낸 알림, which the toast saying one came links to.
  | { kind: 'account'; section: AccountSection | null }
  | { kind: 'usage' }
  // 사용 기록's page on what the prompt cache read and lost over every chat.
  | { kind: 'cache-report' }
  | { kind: 'notices' }
  // 내 구성: what runs on what, and what needs fixing.
  | { kind: 'setup'; here?: true }
  // here follows the chat under the settings layer, never a stored copy of its choices.
  | { kind: 'features'; here?: true }
  | { kind: 'chat-settings'; here?: true }
  | { kind: 'feature'; feature: Feature; here?: true }
  | { kind: 'theme' }
  | { kind: 'display' }
  | { kind: 'controls' }
  | { kind: 'sounds' }
  | { kind: 'translator' }
  | { kind: 'speaker' }
  | { kind: 'calculator' }
  // 게시판 (design §6.13). operator: the operator-only posts, listed or preset in the compose.
  // category: the tab open, none for 전체; in a compose, the one a fresh post starts with. q: the list's search words.
  | { kind: 'board'; operator: boolean; category?: Category; q?: string }
  | { kind: 'post'; id: number }
  | { kind: 'board-write'; operator: boolean; category?: Category }
  | { kind: 'board-edit'; id: number }
  | { kind: 'board-activity' }
  | { kind: 'board-mine' }
  | { kind: 'labs' }
  | { kind: 'admin' }
  | { kind: 'admin-list'; list: AdminList }
  // 헤이젤로 가져오기 from a share link (library/ShareArrival); its key waits in common/sharePending, never in the path.
  | { kind: 'share'; id: string }
  | { kind: 'settings'; here?: true; search?: true };

export const HOME: Route = { kind: 'home' };
const ADMIN_LISTS = ['accounts', 'reports', 'diagnoses', 'log'] as const;
export type AdminList = (typeof ADMIN_LISTS)[number];
// 캐릭터 둘러보기's place: a folder's id, BIN_PLACE for 휴지통, or null for the top.
export const BIN_PLACE = 'bin';
const placeOf = (params: URLSearchParams) => {
  const place = params.get('in');
  return place !== null && ID.test(place) ? place : null;
};
const placed = (path: string, place: string | null) => (place === null ? path : `${path}?in=${place}`);

type Kind<K extends Route['kind']> = Extract<Route, { kind: K }>;
export type Below = Exclude<Route, Kind<'home' | 'settings' | 'share'>>;

const ID = /^[0-9a-f-]{36}$/;
const POST_ID = /^[1-9][0-9]{0,14}$/;
const NONE = 'none';
// Before the connection type ids, so a type can never take over 직접 연결's path.
const DIRECT = 'direct';

// at is a path with its query, as href writes it. Any other path is home, since the app has no page for it.
export function parseRoute(at: string): Route {
  const query = at.indexOf('?');
  const path = query < 0 ? at : at.slice(0, query);
  const params = new URLSearchParams(query < 0 ? '' : at.slice(query));
  const [top, id, sub, ...rest] = path.slice(1).split('/');
  // A model id's own slashes stay path separators: Cloudflare's asset handler redirects an escaped one (%2F) to a bare one.
  if (top === 'models' && id !== undefined && sub !== undefined) {
    const model = decoded([sub, ...rest]);
    return ID.test(id) && model ? { kind: 'model', connection: id, model } : HOME;
  }
  if (rest.length > 0) return HOME;
  if (top === 'characters') {
    if (id === undefined) {
      return { kind: 'gallery', place: params.get('in') === BIN_PLACE ? BIN_PLACE : placeOf(params) };
    }
    if (id === NONE) return sub === undefined ? { kind: 'shelf', character: null } : HOME;
    if (!ID.test(id)) return HOME;
    if (sub === undefined) return { kind: 'shelf', character: id };
    // The character's page before its editor took that place.
    if (sub === 'edit' || sub === 'about') {
      const part = CHARACTER_PARTS.find((each) => each === params.get('part'));
      const script = params.get('script');
      const entry = params.get('entry');
      if (part === 'scripts' && script) return { kind: 'edit', character: id, part, script };
      if (part === 'lore' && entry) return { kind: 'edit', character: id, part, entry };
      return part ? { kind: 'edit', character: id, part } : { kind: 'edit', character: id };
    }
    if (sub === 'new') return { kind: 'new-chat', character: id };
    return HOME;
  }
  if (`/${top}` === SHARE_PAGE.path && id !== undefined && sub === undefined) return SHARE_ID.test(id) ? { kind: 'share', id } : HOME;
  if (top === 'chats' && id !== undefined && sub === undefined) {
    if (id === 'new') return { kind: 'new-chat', character: null };
    if (!ID.test(id)) return HOME;
    const [term, at] = [params.get('find'), params.get('at')];
    return term && at !== null && ID.test(at) ? { kind: 'chat', id, find: { term, at } } : { kind: 'chat', id };
  }
  if (top === 'search' && id === undefined) return { kind: 'search', query: params.get('q') ?? '' };
  if (top === 'connections') {
    if (id === undefined) return { kind: 'connections' };
    if (id !== 'new') {
      return ID.test(id) && sub === undefined ? { kind: 'connection', id, ...(params.get('credentials') === '1' && { credentials: true }) } : HOME;
    }
    if (sub === undefined) return { kind: 'add-connection' };
    if (sub === DIRECT) return { kind: 'connect-direct', address: params.get('address') ?? '' };
    const type = CONNECTION_TYPES.find((candidate) => candidate.id === sub);
    return type ? { kind: 'connect', type } : HOME;
  }
  if (top === 'prompts') {
    if (id === undefined) return { kind: 'prompts', place: placeOf(params), sort: PROMPT_SORTS.find((each) => each === params.get('sort')) ?? null };
    if (!ID.test(id) || sub !== undefined) return HOME;
    const pane = PROMPT_PANES.find((each) => each === params.get('pane')) ?? null;
    const block = params.get('block');
    return { kind: 'prompt', id, pane, ...(pane === null && block && { block }) };
  }
  if (top === 'personas' && sub === undefined) {
    if (id === undefined) return { kind: 'personas', place: placeOf(params) };
    return ID.test(id) ? { kind: 'persona', id } : HOME;
  }
  if (top === 'modules') {
    if (id === undefined) return { kind: 'modules', place: placeOf(params) };
    if (!ID.test(id)) return HOME;
    // A plugin's page before 플러그인 had a page of its own.
    if (sub === 'page') return { kind: 'plugin-page', id };
    if (sub !== undefined) return HOME;
    const pane = MODULE_PANES.find((each) => each === params.get('pane'));
    if (pane) return { kind: 'module', id, pane };
    const script = params.get('script');
    if (script) return { kind: 'module', id, pane: null, script };
    const entry = params.get('entry');
    return { kind: 'module', id, pane: null, ...(entry && { entry }) };
  }
  if (top === 'plugins') {
    if (id === undefined) return { kind: 'plugins' };
    if (id === 'new' && sub === undefined) return { kind: 'plugin-new', place: params.get('place') };
    if (id === 'drafts') return sub !== undefined && ID.test(sub) ? { kind: 'plugin-draft', id: sub } : HOME;
    if (id === 'market') return sub === undefined ? { kind: 'market' } : SHARE_ID.test(sub) ? { kind: 'market-plugin', share: sub } : HOME;
    if (!ID.test(id)) return HOME;
    if (sub === 'page') return { kind: 'plugin-page', id };
    if (sub === 'test') return { kind: 'plugin-test', id };
    if (sub === 'publish') return { kind: 'plugin-publish', id };
    return sub === undefined ? { kind: 'plugin', id } : HOME;
  }
  if (top === 'models') {
    if (id === undefined) return { kind: 'models' };
    return ID.test(id) ? { kind: 'profile', id } : HOME;
  }
  const scope = params.get('scope') === 'chat' ? { here: true as const } : {};
  if (id === undefined) {
    if (top === 'settings') return { kind: 'settings', ...scope, ...(params.get('search') === '1' && { search: true }) };
    // 새 소식 was a section of 계정 before it became the board's 소식.
    if (top === 'account' && params.get('section') === 'news') return { kind: 'board', operator: false, category: 'news' };
    if (top === 'account') return { kind: 'account', section: ACCOUNT_SECTIONS.find((section) => section === params.get('section')) ?? null };
  }
  if (top === 'account' && id === 'usage' && sub === undefined) return { kind: 'usage' };
  if (top === 'account' && id === 'usage' && sub === 'cache') return { kind: 'cache-report' };
  if (top === 'account' && id === 'notices' && sub === undefined) return { kind: 'notices' };
  if (top === 'settings' && id === 'chat') {
    if (sub === undefined) return { kind: 'chat-settings', ...scope };
    // A feature's page stood under 채팅 until 2026-11-08.
    const feature = FEATURES.find((candidate) => candidate === sub);
    return feature ? { kind: 'feature', feature, ...scope } : HOME;
  }
  const feature = FEATURES.find((candidate) => candidate === id);
  if (top === 'settings' && feature && sub === undefined) return { kind: 'feature', feature, ...scope };
  if (top === 'settings' && id === 'setup' && sub === undefined) return { kind: 'setup', ...scope };
  if (top === 'settings' && id === 'features' && sub === undefined) return { kind: 'features', ...scope };
  if (top === 'settings' && id === 'theme' && sub === undefined) return { kind: 'theme' };
  if (top === 'settings' && id === 'display' && sub === undefined) return { kind: 'display' };
  if (top === 'settings' && id === 'controls' && sub === undefined) return { kind: 'controls' };
  if (top === 'settings' && id === 'sounds' && sub === undefined) return { kind: 'sounds' };
  if (top === 'settings' && id === 'labs' && sub === undefined) return { kind: 'labs' };
  if (top === 'tools' && sub === undefined) {
    if (id === 'translator') return { kind: 'translator' };
    if (id === 'speaker') return { kind: 'speaker' };
    if (id === 'calculator') return { kind: 'calculator' };
  }
  if (top === 'board') {
    const operator = params.get('to') === 'operator';
    const category = CATEGORIES.find((each) => each === params.get('category'));
    const q = params.get('q');
    if (id === undefined) return { kind: 'board', operator, ...(category && { category }), ...(q && { q }) };
    if (id === 'write' && sub === undefined) return category ? { kind: 'board-write', operator, category } : { kind: 'board-write', operator };
    if (id === 'activity' && sub === undefined) return { kind: 'board-activity' };
    if (id === 'mine' && sub === undefined) return { kind: 'board-mine' };
    if (!POST_ID.test(id)) return HOME;
    if (sub === undefined) return { kind: 'post', id: Number(id) };
    return sub === 'edit' ? { kind: 'board-edit', id: Number(id) } : HOME;
  }
  if (top === 'settings' && id === 'admin') {
    if (sub === undefined) return { kind: 'admin' };
    const list = ADMIN_LISTS.find((candidate) => candidate === sub);
    return list ? { kind: 'admin-list', list } : HOME;
  }
  return HOME;
}

const query = (values: Record<string, string | undefined>) => {
  const given = new URLSearchParams(Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== undefined));
  return given.size > 0 ? `?${given}` : '';
};
const boardQuery = ({ operator, category, q }: { operator: boolean; category?: Category; q?: string }) => query({ to: operator ? 'operator' : undefined, category, q });

// A malformed escape (a stray %) names no model.
function decoded(segments: string[]): string | null {
  try {
    return segments.map(decodeURIComponent).join('/') || null;
  } catch {
    return null;
  }
}

export function href(route: Route): string {
  const scope = 'here' in route && route.here ? '?scope=chat' : '';
  switch (route.kind) {
    case 'home':
      return '/';
    case 'gallery':
      return placed('/characters', route.place);
    case 'shelf':
      return `/characters/${route.character ?? NONE}`;
    case 'edit':
      return `/characters/${route.character}/edit${query({ part: route.part, script: route.script, entry: route.entry })}`;
    case 'new-chat':
      return route.character === null ? '/chats/new' : `/characters/${route.character}/new`;
    case 'chat':
      return `/chats/${route.id}${route.find ? `?${new URLSearchParams({ find: route.find.term, at: route.find.at })}` : ''}`;
    case 'search':
      return route.query ? `/search?${new URLSearchParams({ q: route.query })}` : '/search';
    case 'connections':
      return '/connections';
    case 'add-connection':
      return '/connections/new';
    case 'connect':
      return `/connections/new/${route.type.id}`;
    case 'connect-direct':
      return `/connections/new/${DIRECT}${route.address ? `?address=${encodeURIComponent(route.address)}` : ''}`;
    case 'connection':
      return `/connections/${route.id}${route.credentials ? '?credentials=1' : ''}`;
    case 'prompts':
      return route.sort ? `${placed('/prompts', route.place)}${route.place ? '&' : '?'}sort=${route.sort}` : placed('/prompts', route.place);
    case 'prompt':
      return `/prompts/${route.id}${query({ pane: route.pane ?? undefined, block: route.block })}`;
    case 'personas':
      return placed('/personas', route.place);
    case 'persona':
      return `/personas/${route.id}`;
    case 'modules':
      return placed('/modules', route.place);
    case 'module':
      return `/modules/${route.id}${query({ pane: route.pane ?? undefined, script: route.script, entry: route.entry })}`;
    case 'plugins':
      return '/plugins';
    case 'plugin':
      return `/plugins/${route.id}`;
    case 'plugin-page':
      return `/plugins/${route.id}/page`;
    case 'plugin-test':
      return `/plugins/${route.id}/test`;
    case 'plugin-publish':
      return `/plugins/${route.id}/publish`;
    case 'market':
      return '/plugins/market';
    case 'market-plugin':
      return `/plugins/market/${route.share}`;
    case 'plugin-new':
      return route.place === null ? '/plugins/new' : `/plugins/new?place=${encodeURIComponent(route.place)}`;
    case 'plugin-draft':
      return `/plugins/drafts/${route.id}`;
    case 'models':
      return '/models';
    case 'profile':
      return `/models/${route.id}`;
    case 'model':
      return `/models/${route.connection}/${route.model.split('/').map(encodeURIComponent).join('/')}`;
    case 'account':
      return `/account${route.section ? `?section=${route.section}` : ''}`;
    case 'usage':
      return '/account/usage';
    case 'cache-report':
      return '/account/usage/cache';
    case 'notices':
      return '/account/notices';
    case 'setup':
      return `/settings/setup${scope}`;
    case 'features':
      return `/settings/features${scope}`;
    case 'chat-settings':
      return `/settings/chat${scope}`;
    case 'feature':
      return `/settings/${route.feature}${scope}`;
    case 'theme':
      return '/settings/theme';
    case 'display':
      return '/settings/display';
    case 'controls':
      return '/settings/controls';
    case 'sounds':
      return '/settings/sounds';
    case 'translator':
      return '/tools/translator';
    case 'speaker':
      return '/tools/speaker';
    case 'calculator':
      return CALCULATOR_PAGE.path;
    case 'board':
      return `/board${boardQuery(route)}`;
    case 'post':
      return `/board/${route.id}`;
    case 'board-write':
      return `/board/write${boardQuery(route)}`;
    case 'board-edit':
      return `/board/${route.id}/edit`;
    case 'board-activity':
      return '/board/activity';
    case 'board-mine':
      return '/board/mine';
    case 'labs':
      return '/settings/labs';
    case 'admin':
      return '/settings/admin';
    case 'admin-list':
      return `/settings/admin/${route.list}`;
    case 'share':
      return `${SHARE_PAGE.path}/${route.id}`;
    case 'settings':
      return `/settings${scope}${route.search ? (scope ? '&search=1' : '?search=1') : ''}`;
  }
}

export const sidebarPage = (route: Route) => route.kind === 'home' || route.kind === 'shelf';

// Only the connection and provider pickers keep their list beside their detail.
export function listOf(route: Route): Kind<'connections' | 'add-connection'> | null {
  switch (route.kind) {
    case 'connections':
    case 'connection':
      return { kind: 'connections' };
    case 'add-connection':
    case 'connect':
    case 'connect-direct':
      return { kind: 'add-connection' };
    default:
      return null;
  }
}

// A feature's page is one of 설정's own, named by the feature.
export type SettingsPage = 'setup' | 'models' | 'connections' | 'features' | 'chat' | Feature | 'prompts' | 'personas' | 'modules' | 'plugins' | 'theme' | 'display' | 'controls' | 'sounds' | 'labs' | 'account' | 'admin' | 'translator' | 'speaker' | 'calculator';

// 'list' for 설정's own list, or null outside 설정. While it is not null, the settings layer stands in for the library.
export function settingsPage(route: Route): SettingsPage | 'list' | null {
  switch (route.kind) {
    case 'prompts':
    case 'prompt':
      return 'prompts';
    case 'personas':
    case 'persona':
      return 'personas';
    case 'modules':
    case 'module':
      return 'modules';
    case 'plugins':
    case 'plugin':
    case 'plugin-page':
    case 'plugin-test':
    case 'plugin-publish':
    case 'plugin-new':
    case 'plugin-draft':
    case 'market':
    case 'market-plugin':
      return 'plugins';
    case 'models':
    case 'profile':
    case 'model':
      return 'models';
    case 'account':
    case 'setup':
    case 'features':
    case 'theme':
    case 'display':
    case 'controls':
    case 'sounds':
    case 'labs':
    case 'admin':
    case 'translator':
    case 'speaker':
    case 'calculator':
      return route.kind;
    case 'admin-list':
      return 'admin';
    case 'usage':
    case 'cache-report':
    case 'notices':
      return 'account';
    case 'chat-settings':
      return 'chat';
    case 'feature':
      return route.feature;
    case 'settings':
      return 'list';
    default:
      return listOf(route) ? 'connections' : null;
  }
}

const BOARD_KINDS: readonly Route['kind'][] = ['board', 'post', 'board-write', 'board-edit', 'board-activity', 'board-mine'];
// The rail's 게시판 stays lit on every page of the board.
export const onBoard = (route: Route) => BOARD_KINDS.includes(route.kind);

// 설정 stands over the page it was opened from, which keeps the path while the layer rides in the hash:
// /chats/…#/settings/display. A layer's own path, as a bookmark or a link from outside, stands over home.
export const layered = (route: Route) => settingsPage(route) !== null;
// under: the page a layer stands over, null while none is open.
export type Address = { route: Route; under: Route | null };

// at: a path with its query and hash, as the address bar holds it. A hash that names no layer is not the router's.
export function parseAddress(at: string): Address {
  const mark = at.indexOf('#');
  const path = parseRoute(mark < 0 ? at : at.slice(0, mark));
  const hash = mark < 0 ? '' : at.slice(mark + 1);
  const layer = hash.startsWith('/') ? parseRoute(hash) : null;
  if (layered(path)) return { route: layer && layered(layer) ? layer : path, under: HOME };
  return layer && layered(layer) ? { route: layer, under: path } : { route: path, under: null };
}

export const addressOf = ({ route, under }: Address) => (under === null ? href(route) : `${href(under)}#${href(route)}`);

// null is 캐릭터 없이; undefined means no known shelf. Chat routes need their owner supplied as chatShelf.
export function shelfOf(route: Route, chatShelf?: string | null): string | null | undefined {
  switch (route.kind) {
    case 'shelf':
    case 'edit':
    case 'new-chat':
      return route.character;
    case 'chat':
      return chatShelf;
    default:
      return undefined;
  }
}

export const characterPage = (character: string, wide: boolean): Route => (wide ? { kind: 'shelf', character } : { kind: 'edit', character });

export function enterShelf(shelf: Shelf<{ id: string }>, wide: boolean, firstByCharacter: ReadonlyMap<string | null, string>): Route {
  const id = firstByCharacter.get(shelf.id) ?? (wide ? shelf.chats[0]?.id : undefined);
  return id ? { kind: 'chat', id } : { kind: 'shelf', character: shelf.id };
}

// Library pages use this only on phones; wide layouts navigate through the sidebar.
export function up(route: Below, chatShelf?: string | null): Route {
  switch (route.kind) {
    // Routes lack folder parents: ← goes to the list root; browser back retains nesting.
    case 'gallery':
      return route.place === null ? HOME : { kind: 'gallery', place: null };
    case 'shelf':
    case 'search':
      return HOME;
    case 'edit':
    case 'new-chat':
      return { kind: 'shelf', character: route.character };
    case 'chat': {
      const shelf = shelfOf(route, chatShelf);
      return shelf === undefined ? HOME : { kind: 'shelf', character: shelf };
    }
    case 'prompts':
    case 'personas':
    case 'modules':
      if (route.place !== null) return { ...route, place: null };
    // falls through
    case 'plugins':
    case 'connections':
    case 'models':
    case 'account':
    case 'theme':
    case 'display':
    case 'controls':
    case 'sounds':
    case 'labs':
    case 'admin':
    case 'translator':
    case 'speaker':
    case 'calculator':
      return { kind: 'settings' };
    case 'features':
    case 'setup':
      return route.here ? { kind: 'settings', here: true } : { kind: 'settings' };
    case 'chat-settings':
    case 'feature':
      return route.here ? { kind: 'features', here: true } : { kind: 'features' };
    case 'usage':
    case 'notices':
      return { kind: 'account', section: null };
    case 'cache-report':
      return { kind: 'usage' };
    case 'board':
      return HOME;
    case 'post':
    case 'board-write':
    case 'board-activity':
    case 'board-mine':
      return { kind: 'board', operator: false };
    case 'board-edit':
      return { kind: 'post', id: route.id };
    case 'admin-list':
      return { kind: 'admin' };
    case 'add-connection':
    case 'connection':
      return { kind: 'connections' };
    case 'connect':
    case 'connect-direct':
      return { kind: 'add-connection' };
    case 'prompt':
      return { kind: 'prompts', place: null, sort: null };
    case 'persona':
      return { kind: 'personas', place: null };
    case 'module':
      return route.pane ? { ...route, pane: null } : { kind: 'modules', place: null };
    case 'plugin':
    case 'plugin-new':
    case 'plugin-draft':
    case 'market':
      return { kind: 'plugins' };
    case 'market-plugin':
      return { kind: 'market' };
    case 'plugin-page':
    case 'plugin-test':
    case 'plugin-publish':
      return { kind: 'plugin', id: route.id };
    case 'profile':
    case 'model':
      return { kind: 'models' };
  }
}

export type Back = { to: Route; label: string };

// 뒤로 is named for where it goes, as the layout shows that place: on phones home is the character list. Only phones
// go back to a shelf, a character's chats.
export function backTo(to: Route, wide: boolean): Back {
  switch (to.kind) {
    case 'home':
      return { to, label: wide ? '홈으로' : '목록으로' };
    case 'shelf':
      return { to, label: '채팅 목록' };
    default:
      return { to, label: '뒤로' };
  }
}

// Where a report is written, not what it is about (runtime/diagnostics/auto-diagnosis notePlace).
const REPORTING: readonly Route['kind'][] = ['settings', 'account', 'notices'];

export const reportedPlace = (route: Route): { kind: string; id: string | null } | null => (onBoard(route) || REPORTING.includes(route.kind) ? null : { kind: route.kind, id: 'id' in route && typeof route.id === 'string' ? route.id : null });
