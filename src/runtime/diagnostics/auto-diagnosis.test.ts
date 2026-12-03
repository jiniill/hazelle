import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EMPTY_SETTINGS } from '../../model/settings';
import { holdAccount } from '../api';
import { autoDiagnose, deviceFacts, errorFacts, holdDiagnosis, noteChat, noteStep, openFailure, pluginMissed, shareFailed, sharesDiagnosis, tallyStep, toolUnread } from './auto-diagnosis';
import { AUTO_PLUGIN_GAPS } from '../../contracts/auto-diagnosis';
import { RISU_DATABASE_GAPS, RISU_DECLINED, RISU_MAPPED, RISU_NAMES } from '../../tool-api/risu-methods';
import { markSelfHost } from '../installation';
import { stubBrowser } from '../testing';

const sent = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
beforeEach(() => {
  sent.mockClear();
  vi.stubGlobal('fetch', sent);
  stubBrowser('Mozilla/5.0 (X11; Linux x86_64) Chrome/141.0.0.0');
});
afterEach(() => {
  holdDiagnosis(false);
  holdAccount(null);
  markSelfHost(false);
  vi.unstubAllGlobals();
});

it('sends nothing unless armed, once a page per problem and chat', () => {
  autoDiagnose({ event: 'worker-trouble' });
  expect(sent).not.toHaveBeenCalled();
  holdDiagnosis(true);
  autoDiagnose({ event: 'worker-trouble' });
  autoDiagnose({ event: 'worker-trouble' });
  expect(sent).toHaveBeenCalledTimes(1);
});

it('tells what the page did before, in closed words, and reads the chat on screen for a problem that names none', () => {
  holdDiagnosis(true);
  noteStep('turn:start');
  noteStep('비밀 메시지', 12.6);
  const read = vi.fn(() => null);
  noteChat({ id: 'on-screen', read });
  autoDiagnose({ event: 'app-error', detail: 'TypeError' });
  noteChat(null);
  const body = JSON.parse(sent.mock.calls[0]![1].body as string) as { trail: { word: string; n: number | null }[]; errors: number; dpr: number };
  expect(body.trail.slice(-2)).toMatchObject([{ word: 'turn:start', n: null }, { word: 'other', n: 13 }]);
  expect(body).toMatchObject({ errors: 1, dpr: 2, dom: 0, shadow: 0, stalls: null, heapMb: null });
  expect(read).toHaveBeenCalledOnce();
  expect(JSON.stringify(body)).not.toContain('on-screen');
});

it('keeps a tallied step as one entry of the trail, last, with how many times on the page', () => {
  holdDiagnosis(true);
  tallyStep('translated:remove');
  noteStep('turn:start');
  tallyStep('translated:remove');
  autoDiagnose({ event: 'page-slow', id: 'tally' });
  const body = JSON.parse(sent.mock.calls[0]![1].body as string) as { trail: { word: string; n: number | null }[] };
  expect(body.trail.filter(({ word }) => word === 'translated:remove')).toHaveLength(1);
  expect(body.trail.slice(-2)).toMatchObject([{ word: 'turn:start' }, { word: 'translated:remove', n: 2 }]);
});

it('says nothing of the account: no cookie, no account header', () => {
  holdAccount('account-id');
  holdDiagnosis(true);
  autoDiagnose({ event: 'turn-failed', detail: 'unsent' });
  const [path, init] = sent.mock.calls[0]!;
  expect(path).toBe('/api/diagnoses');
  expect(init.credentials).toBe('omit');
  expect(JSON.stringify(init)).not.toContain('account-id');
});

it('goes by the switch, and never from a self-host', () => {
  expect(sharesDiagnosis(EMPTY_SETTINGS)).toBe(true);
  expect(sharesDiagnosis({ ...EMPTY_SETTINGS, diagnosis: false })).toBe(false);
  markSelfHost(true);
  expect(sharesDiagnosis(EMPTY_SETTINGS)).toBe(false);
});

it('takes an error\'s name and bundle position, never its message or a function name', () => {
  const error = new TypeError('비밀 메시지');
  error.stack = 'TypeError: 비밀 메시지\n    at secretFn (https://hazelle.app/assets/index-AbC123.js:1:2345)';
  expect(errorFacts(error)).toEqual({ detail: 'TypeError', cause: 'other', place: 'index-AbC123.js:1:2345', frames: 'index-AbC123.js:1:2345' });
  error.stack += '\n    at theirs (chrome-extension://abc/assets/secret-name.js:3:4)\n    at caller (https://hazelle.app/assets/Workspace-x.js:8:9)';
  expect(errorFacts(error).frames).toBe('index-AbC123.js:1:2345 Workspace-x.js:8:9');
  expect(errorFacts(Object.assign(new Error('x'), { name: 'PluginBoom', stack: 'no frames' }))).toEqual({ detail: 'other', cause: 'other', place: null, frames: null });
});

it('classifies only whole fixed browser messages, including errors with no stack', () => {
  const facts = (message: unknown) => errorFacts({ name: 'TypeError', message });
  expect(facts('Load failed')).toEqual({ detail: 'TypeError', cause: 'fetch', place: null, frames: null });
  expect(facts('Failed to fetch').cause).toBe('fetch');
  expect(facts('NetworkError when attempting to fetch resource.').cause).toBe('fetch');
  expect(facts('Importing a module script failed.').cause).toBe('module-import');
  expect(facts('Importing a module script is canceled.').cause).toBe('module-import');
  for (const message of ['Load failed: private text', ' Load failed', 'Load failed\n', 'Failed to fetch dynamically imported module: https://private.example/', 'load failed', undefined, { toString: () => 'Load failed' }]) {
    expect(facts(message).cause).toBe('other');
  }
});

it('sends distinct stackless causes once each without their messages, and drops a 400 without retry', async () => {
  sent.mockResolvedValueOnce(new Response(null, { status: 400 }));
  holdDiagnosis(true);
  for (const message of ['Load failed', 'Load failed', 'Importing a module script failed.', 'private text']) {
    autoDiagnose({ event: 'app-error', origin: 'rejection', ...errorFacts({ name: 'TypeError', message }) });
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  const bodies = sent.mock.calls.map(([, init]) => JSON.parse(init.body as string) as Record<string, unknown>);
  expect(bodies.map(({ cause }) => cause)).toEqual(['fetch', 'module-import', 'other']);
  expect(bodies.every((body) => body.origin === 'rejection' && body.place === null && body.frames === null && !Object.hasOwn(body, 'message'))).toBe(true);
  expect(JSON.stringify(bodies)).not.toMatch(/Load failed|Importing a module script failed|private text/);
});

it('reduces a browser to its family, major version and system', () => {
  expect(deviceFacts('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36')).toEqual({ browser: 'chrome', major: 141, os: 'windows', mobile: false });
  expect(deviceFacts('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toEqual({ browser: 'safari', major: 18, os: 'ios', mobile: true });
});

it('names why a chat did not open by its own words, any other server code as other', () => {
  holdDiagnosis(true);
  autoDiagnose({ event: 'chat-unopened', detail: openFailure('bot-stuck') });
  expect(JSON.parse(sent.mock.calls[0]![1].body as string).detail).toBe('bot-stuck');
  expect(openFailure('offline')).toBe('offline');
  expect(openFailure('account-locked: abc')).toBe('other');
});

it("tells a plugin's missing Risu call by its closed word, its method's where the rest may be a bot's own, once a page for each plugin", () => {
  holdDiagnosis(true);
  pluginMissed('getTextTheme', 'first');
  pluginMissed('getTextTheme', 'first');
  pluginMissed('setDatabase:modules', 'first');
  pluginMissed('setChatToIndex:scriptstate.$secret', 'second');
  pluginMissed('saveFile', 'second');
  const bodies = sent.mock.calls.map(([, init]) => JSON.parse(init.body as string) as Record<string, unknown>);
  expect(bodies.map(({ event, detail }) => [event, detail])).toEqual([['plugin-missing', 'getTextTheme'], ['plugin-missing', 'setDatabase:modules'], ['plugin-missing', 'setChatToIndex'], ['plugin-missing', 'other']]);
  expect(JSON.stringify(bodies)).not.toMatch(/first|second|secret|saveFile/);
});

it('lists every Risu name the adapter does not answer among the words a missing call is told by', () => {
  for (const name of [...RISU_NAMES.filter((each) => !RISU_MAPPED.has(each)), ...RISU_DECLINED, ...[...RISU_DATABASE_GAPS].map((key) => `getDatabase:${key}`)]) expect(AUTO_PLUGIN_GAPS).toContain(name);
});

it("tells a plugin file that was not read by its code, and nothing for another file's failure", () => {
  holdDiagnosis(true);
  toolUnread('risu-old');
  toolUnread('not-risu-chat');
  expect(sent.mock.calls.map(([, init]) => { const { event, detail } = JSON.parse(init.body as string) as Record<string, unknown>; return [event, detail]; })).toEqual([['plugin-unread', 'risu-old']]);
});

it("tells a plugin's failed share link by its code alone, once a page for each plugin, and nothing for one stopped", () => {
  holdDiagnosis(true);
  shareFailed('plugin-update-failed', 'not-author', 'first');
  shareFailed('plugin-update-failed', 'not-author', 'first');
  shareFailed('plugin-take-failed', 'tool-file-refused: private name', 'second');
  shareFailed('plugin-publish-failed', 'stopped', 'third');
  const bodies = sent.mock.calls.map(([, init]) => JSON.parse(init.body as string) as Record<string, unknown>);
  expect(bodies.map(({ event, detail }) => [event, detail])).toEqual([['plugin-update-failed', 'not-author'], ['plugin-take-failed', 'other']]);
  expect(JSON.stringify(bodies)).not.toMatch(/first|second|private/);
});
