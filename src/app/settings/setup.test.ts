import { expect, it } from 'vitest';
import { FEATURE_STARTS, FEATURES } from '../../model/features';
import type { Route, RolePick } from '../../runtime/models/assignment';
import type { Overview, TaskRun } from '../../runtime/tasks/overview';
import { taskState } from '../common/taskState';
import { failingOf, failsAt, findingsOf, mapOf, usesByModel } from './setup';

const connection = { id: 'c', value: { label: 'C', starred: [{ id: 'm', name: 'M' }] } } as never;
const route = { connection, model: { id: 'm', name: 'M' } } as never as Route;
const picked = (role: 'main' | 'aux'): RolePick => ({ runs: route, from: { layer: 'settings', role } });
const gone: RolePick = { runs: { kind: 'model-gone' }, from: { layer: 'settings', role: 'aux' } };
const none: RolePick = { runs: { kind: 'no-model' }, from: null };

const overview = (aux: RolePick): Overview => ({
  roles: { main: picked('main'), aux, embed: none, decide: none },
  allowed: FEATURE_STARTS,
  sources: Object.fromEntries(FEATURES.map((key) => [key, 'settings'])) as Overview['sources'],
  agents: 0,
  speech: { auto: false, apart: false, runs: { kind: 'no-speech-model' } },
  talk: { out: false, prompt: { kind: 'prompt', own: false, prompt: { id: 'p', value: { name: '기본' } } } as never, pins: [] },
  tasks: [
    { feature: 'translate', on: true, switches: { replies: true, replyLanguage: 'Korean' }, own: undefined, apart: false, runs: 'kind' in aux.runs ? aux.runs : { route } },
    { feature: 'memory', block: true, on: true, own: undefined, apart: false, runs: { route } },
  ] as TaskRun[],
  used: [{ connection: 'c', model: 'm' }],
});

it('says a 보조 모델 that fails once, not again for each task that follows it, and draws a missing 임베딩 모델 as a gap', () => {
  const found = findingsOf(overview(gone), ['translate', 'memory']);
  expect(found.map(({ node }) => node)).toEqual(['r:aux']);
  const { edges } = mapOf(overview(picked('aux')), [connection], ['translate', 'memory'], found);
  expect(edges).toContainEqual({ from: 'r:embed', to: 'f:memory', kind: 'gap' });
  expect(edges).toContainEqual({ from: 'r:aux', to: 'f:translate', kind: 'follow' });
  expect(findingsOf(overview(picked('main')), ['translate'])).toEqual([]);
});

it('marks automatic tasks that cannot run, whatever the cause, and none that is off or runs', () => {
  const failing = overview(gone);
  expect(Object.keys(failingOf(failing, ['translate', 'memory']))).toEqual(['translate']);
  expect(failingOf({ ...failing, tasks: failing.tasks.map((task) => ({ ...task, on: false })) }, ['translate', 'memory'])).toEqual({});
  const idle = overview(picked('aux'));
  idle.roles.main = none;
  expect(failingOf(idle, ['translate'])).toEqual({});
  expect(findingsOf(idle, ['translate'])).toMatchObject([{ edit: 'main' }]);
  idle.roles.main = { runs: { kind: 'model-gone' }, from: { layer: 'chat', role: 'main' } };
  expect(Object.keys(failingOf(idle, ['translate']))).toEqual(['features']);
});

it("says a place's own reason, and for a place that lists pages of its own, each failing one's by name", () => {
  const failing = { illustrate: '이미지 모델이 없어요.', features: '대화 모델이 없어요.' };
  const illustrate = { page: 'illustrate', label: '삽화' };
  const features = { page: 'features', label: '채팅', holds: [{ page: 'chat', label: '채팅 세부 설정' }, { page: 'translate', label: '번역' }, illustrate] };
  expect(failsAt(failing, illustrate)).toBe('이미지 모델이 없어요.');
  expect(failsAt(failing, features)).toBe('대화 모델이 없어요.\n삽화: 이미지 모델이 없어요.');
  expect(failsAt({}, features)).toBeUndefined();
});

it('draws an added model the setup does not reach as off, which the map folds away', () => {
  const spare = { id: 'c', value: { label: 'C', starred: [{ id: 'm', name: 'M' }, { id: 'spare', name: 'Spare' }] } } as never;
  const { columns } = mapOf(overview(picked('aux')), [spare], ['translate'], []);
  expect(columns[1]!.nodes.map(({ title, tone }) => [title, tone])).toEqual([
    ['M', 'plain'],
    ['Spare', 'off'],
  ]);
});

it('reports what translation does, including manual operation with an unavailable model', () => {
  const setup = overview(picked('main'));
  const task = setup.tasks.find((each) => each.feature === 'translate')!;
  const read = () => taskState(setup, 'translate');
  expect(read()).toMatchObject({ label: '응답 → 한국어', source: 'settings' });
  task.apart = 'character';
  task.switches = { ...task.switches, input: true, inputLanguage: 'English' };
  expect(read()).toMatchObject({ label: '양방향 자동 번역', source: 'character' });
  task.switches.replies = false;
  expect(read().label).toBe('내 메시지 → 영어');
  task.switches.input = false;
  setup.roles.aux = gone;
  task.runs = { kind: 'model-gone' };
  expect(read()).toMatchObject({ label: '직접 번역', issue: undefined });
  expect(findingsOf(setup, ['translate'])).toEqual([]);
  task.switches.replies = true;
  expect(read().issue?.why).toBeTruthy();
  expect(findingsOf(setup, ['translate'])).toMatchObject([{ edit: 'aux' }]);
  setup.allowed = { ...setup.allowed, translate: false };
  setup.sources.translate = 'chat';
  expect(read()).toEqual({ label: '사용 안 함', source: 'chat' });
  expect(findingsOf(setup, ['translate'])).toEqual([]);
});

it('keeps memory permission, recording, prompt slot and plugin ownership separate', () => {
  const setup = overview(picked('main'));
  const memory = setup.tasks.find((each) => each.feature === 'memory')!;
  const read = () => taskState(setup, 'memory');
  expect(read().label).toBe('자동 기록');
  memory.on = false;
  memory.apart = 'chat';
  memory.block = false;
  expect(read()).toMatchObject({ label: '기록 안 함', source: 'chat', issue: undefined });
  memory.on = true;
  expect(read().label).toBe('기억 블록 필요');
  expect(findingsOf(setup, ['memory'])).toMatchObject([{ edit: 'memory' }]);
  const { prompt } = setup.talk;
  setup.talk.prompt = { kind: 'missing', own: true };
  expect(read()).toMatchObject({ label: '자동 기록', issue: undefined });
  setup.talk.prompt = prompt;
  setup.allowed = { ...setup.allowed, memory: false };
  setup.sources.memory = 'prompt';
  expect(read()).toEqual({ label: '사용 안 함', source: 'prompt' });
  memory.runs = { held: { tool: { manifest: { displayName: '회상' } } } as never };
  expect(read()).toEqual({ label: '회상', source: 'plugin' });
  expect(usesByModel(setup, ['memory']).at(-1)).toMatchObject({ key: 'tools', entries: ['memory'] });
});

it('groups by actual model and connection, keeping explicitly stopped tasks out of those groups', () => {
  const setup = overview(picked('main'));
  const list = () => usesByModel(setup, ['translate', 'memory', 'speech']);
  expect(list()).toMatchObject([
    { title: 'M', note: 'C', entries: ['talk', 'translate', 'memory'] },
    { key: 'off', entries: ['speech'] },
  ]);
  const translation = setup.tasks.find((each) => each.feature === 'translate')!;
  translation.runs = { route: { ...route, connection: { ...route.connection, id: 'c2', value: { ...route.connection.value, label: 'C2' } } } };
  setup.tasks.find((each) => each.feature === 'memory')!.on = false;
  expect(list()).toMatchObject([
    { title: 'M', note: 'C', entries: ['talk'] },
    { title: 'M', note: 'C2', entries: ['translate'] },
    { key: 'off', entries: ['memory', 'speech'] },
  ]);
});
