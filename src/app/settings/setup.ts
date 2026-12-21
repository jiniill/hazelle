import { refOf, sameModelRef, type ModelRef, type Role } from '../../connectors/assignment';
import { entryName } from '../../connectors/types';
import type { Feature } from '../../model/features';
import type { Stored } from '../../model/kinds';
import type { Route, RouteFailure, RolePick } from '../../runtime/models/assignment';
import type { Overview, TaskRun } from '../../runtime/tasks/overview';
import { describeRoleFailure, describeTurnFailure } from '../common/failure';
import { automatic, taskState } from '../common/taskState';
import { EMPTY_VALUE, FEATURE_NAMES, FEATURES_TITLE, follows, IDLE_MODELS, MODEL_PINNED, MODEL_ROLES, NOT_PICKED, NOT_STARRED, PAGES, promptName, SCOPE, STARRED } from '../common/words';
import type { FlowColumn, FlowEdge, FlowKind, FlowNode } from '../ui';

// 내 구성: the map and what needs fixing, both read off one Overview (runtime/tasks/overview).

export const ROLES_TITLE = '역할';
const ROLES = Object.keys(MODEL_ROLES) as Role[];
export const LEGEND: Partial<Record<FlowKind, string>> = { follow: '기본 모델 사용', own: '직접 지정', gap: EMPTY_VALUE, off: '꺼진 기능' };

const nodeOf = {
  connection: (id: string) => `c:${id}`,
  model: (ref: ModelRef) => `m:${ref.connection}/${ref.model}`,
  role: (role: Role) => `r:${role}`,
  feature: (feature: Feature | 'talk') => `f:${feature}`,
};
const routeNode = (route: Route) => nodeOf.model(refOf(route.connection.id, route.model));

export type Finding = { node: string; title: string; why: string; edit: 'main' | 'aux' | 'talk' | Feature; seek?: string };
// What a node stands for, which its detail opens.
export type Target = { kind: 'connection'; connection: Stored<'connection'> } | { kind: 'model'; ref: ModelRef; name: string } | { kind: 'role'; role: Role } | { kind: 'talk'; pins: Overview['talk']['pins'] } | { kind: 'task'; task: TaskRun };

const promptWhy = ({ prompt, out }: Overview['talk']) => (!out && prompt.kind === 'missing' ? describeTurnFailure({ kind: 'prompt-missing', own: prompt.own }) : undefined);

// Only failures that prevent the next requested operation belong in the navigation.
// features: the home's own, where the 대화 모델 and the prompt are picked.
export function failingOf(overview: Overview, available: readonly Feature[]): Partial<Record<Feature | 'features', string>> {
  const { roles, talk } = overview;
  const failing: Partial<Record<Feature | 'features', string>> = {};
  const talks = 'kind' in roles.main.runs && roles.main.runs.kind !== 'no-model' ? describeRoleFailure('main', roles.main.runs) : promptWhy(talk);
  if (talks) failing.features = talks;
  for (const feature of available) {
    const { issue } = taskState(overview, feature);
    if (issue) failing[feature] = issue.why;
  }
  return failing;
}

// Why a place of 설정 cannot run now: its own reason and, where it lists pages of its own, each of theirs by name.
type Marked = { page: string; label: string; holds?: readonly Marked[] };
export const failsAt = (failing: Partial<Record<string, string>>, place: Marked): string | undefined =>
  [failing[place.page], ...(place.holds ?? []).flatMap(({ page, label }) => (failing[page] ? [`${label}: ${failing[page]}`] : []))].filter(Boolean).join('\n') || undefined;

// What fails now, truthfully: each said once, where it starts. A task that follows a 보조 모델 which fails is that
// role's finding, not its own.
export function findingsOf(overview: Overview, available: readonly Feature[]): Finding[] {
  const { roles, talk, tasks } = overview;
  const found: Finding[] = [];
  const role = (edit: 'main' | 'aux', runs: RouteFailure) =>
    found.push({ node: nodeOf.role(edit), title: MODEL_ROLES[edit], why: describeRoleFailure(edit, runs), edit, seek: MODEL_ROLES[edit] });
  if ('kind' in roles.main.runs) role('main', roles.main.runs);
  const prompt = promptWhy(talk);
  if (prompt) found.push({ node: nodeOf.feature('talk'), title: PAGES.chat, why: prompt, edit: 'talk' });
  for (const feature of available) {
    const { issue } = taskState(overview, feature);
    if (!issue) continue;
    const task = tasks.find((run) => run.feature === feature);
    const aux = roles.aux;
    if (issue.kind === 'model' && task && !task.own && 'kind' in aux.runs) {
      if (aux.from?.role === 'aux' && !found.some((each) => each.edit === 'aux')) role('aux', aux.runs);
      continue;
    }
    found.push({ node: nodeOf.feature(feature), title: FEATURE_NAMES[feature], why: issue.why, edit: feature, seek: issue.row });
  }
  return found;
}

const SHORT: Record<RouteFailure['kind'], string> = { 'no-model': NOT_PICKED, 'model-gone': NOT_STARRED, 'image-only': '이미지만 만드는 모델' };
const NEEDS_LOOK = '확인 필요';
const LAYERS = { chat: SCOPE.chat, prompt: MODEL_PINNED, settings: undefined };

function roleNode(role: Role, { runs, from }: RolePick): Omit<FlowNode, 'id'> {
  if ('kind' in runs) return { lead: MODEL_ROLES[role], title: SHORT[runs.kind] };
  return { lead: MODEL_ROLES[role], title: entryName(runs.model), note: from && from.role !== role ? follows(MODEL_ROLES[from.role]) : from ? LAYERS[from.layer] : undefined };
}

type UseGroup = { key: string; title: string; note?: string; entries: ('talk' | Feature)[] };

// Group by connection and model entry, even when two models have the same display name.
export function usesByModel(overview: Overview, features: readonly Feature[]): UseGroup[] {
  const groups = new Map<string, UseGroup>();
  const add = (key: string, title: string, entry: Feature | 'talk', note?: string) => {
    const group = groups.get(key);
    if (group) group.entries.push(entry);
    else groups.set(key, { key, title, note, entries: [entry] });
  };
  const model = (route: Route, entry: Feature | 'talk') => add(routeNode(route), entryName(route.model), entry, route.connection.value.label);
  const talk = overview.roles.main.runs;
  if ('kind' in talk) add('missing', NEEDS_LOOK, 'talk');
  else model(talk, 'talk');
  for (const feature of features) {
    const task = overview.tasks.find((each) => each.feature === feature);
    const { speech } = overview;
    if (task && 'held' in task.runs && (feature === 'memory' || task.on)) add('tools', '플러그인', feature);
    else if (!overview.allowed[feature] || (task && !task.on) || (feature === 'agents' && !overview.agents) || (task?.feature === 'status' && !task.writers.length)) add('off', '지금 쓰지 않는 기능', feature);
    else if (feature === 'speech' && 'route' in speech.runs) model(speech.runs.route, feature);
    else if (task?.feature === 'status' && !automatic(task) && !('kind' in talk)) model(talk, feature);
    else if (task && 'route' in task.runs) model(task.runs.route, feature);
    else add('other', FEATURES_TITLE, feature);
  }
  return [...groups.values()].sort((a, b) => Number(a.key === 'off') - Number(b.key === 'off'));
}

function taskNode(overview: Overview, task: TaskRun): Omit<FlowNode, 'id' | 'tone'> {
  const state = taskState(overview, task.feature);
  const model = 'route' in task.runs ? (task.own ? entryName(task.runs.route.model) : follows(MODEL_ROLES.aux)) : undefined;
  return { title: FEATURE_NAMES[task.feature], badge: state.label, note: model };
}

// Lines run from a connection to its models, from a model to the role or feature that picked it, and from a role to
// what follows it; a line to a feature that is off is drawn as off.
export function mapOf(overview: Overview, connections: readonly Stored<'connection'>[], available: readonly Feature[], findings: readonly Finding[]): { columns: FlowColumn[]; edges: FlowEdge[]; targets: Map<string, Target> } {
  const { roles, talk } = overview;
  const tasks = overview.tasks.filter(({ feature }) => available.includes(feature));
  const tone = (id: string, on = true): FlowNode['tone'] => (findings.some(({ node }) => node === id) ? 'warn' : on ? 'plain' : 'off');
  const role = (each: Role): FlowNode => ({ id: nodeOf.role(each), ...roleNode(each, roles[each]), tone: tone(nodeOf.role(each)) });
  const starred = connections.flatMap((connection) => connection.value.starred.map((model) => ({ ref: refOf(connection.id, model), model, connection })));
  const columns: FlowColumn[] = [
    { title: PAGES.connections, nodes: connections.map(({ id, value }) => ({ id: nodeOf.connection(id), title: value.label, note: `모델 ${value.starred.length}개` })) },
    { title: STARRED, idle: IDLE_MODELS, nodes: starred.map(({ ref, model, connection }) => ({ id: nodeOf.model(ref), title: entryName(model), note: connection.value.label, tone: tone(nodeOf.model(ref), overview.used.some((each) => sameModelRef(each, ref))) })) },
    { title: ROLES_TITLE, nodes: ROLES.map(role) },
    {
      title: FEATURES_TITLE,
      nodes: [
        { id: nodeOf.feature('talk'), title: PAGES.chat, note: talk.prompt.kind === 'prompt' ? promptName(talk.prompt.prompt.value.name) : NEEDS_LOOK, badge: talk.pins.length ? `${MODEL_PINNED} ${talk.pins.length}` : undefined, tone: tone(nodeOf.feature('talk')) },
        ...tasks.map((task) => ({ id: nodeOf.feature(task.feature), ...taskNode(overview, task), tone: tone(nodeOf.feature(task.feature), task.on) })),
      ],
    },
  ];

  const edges: FlowEdge[] = starred.map(({ ref, connection }) => ({ from: nodeOf.connection(connection.id), to: nodeOf.model(ref), kind: 'follow' }));
  for (const each of ROLES) {
    const { runs, from } = roles[each];
    if (!('kind' in runs)) edges.push({ from: routeNode(runs), to: nodeOf.role(each), kind: from?.layer === 'settings' || from?.role !== each ? 'follow' : 'own', label: from?.layer === 'prompt' ? MODEL_PINNED : undefined });
  }
  edges.push({ from: nodeOf.role('main'), to: nodeOf.feature('talk'), kind: 'follow' });
  for (const { ref } of talk.pins) edges.push({ from: nodeOf.model(ref), to: nodeOf.feature('talk'), kind: 'own', label: MODEL_PINNED });
  for (const task of tasks) {
    const to = nodeOf.feature(task.feature);
    const off = (kind: FlowKind): FlowKind => (task.on ? kind : 'off');
    if ('held' in task.runs) continue;
    if (task.own === undefined) edges.push({ from: nodeOf.role('aux'), to, kind: off('follow') });
    else if ('route' in task.runs) edges.push({ from: routeNode(task.runs.route), to, kind: off('own') });
    if (task.feature === 'illustrate' && !('kind' in task.draws)) edges.push({ from: routeNode(task.draws), to, kind: off('follow'), label: '이미지' });
    if (task.feature === 'memory') edges.push({ from: nodeOf.role('embed'), to, kind: off('kind' in roles.embed.runs ? 'gap' : 'follow') });
  }
  const targets = new Map<string, Target>([
    ...connections.map((connection) => [nodeOf.connection(connection.id), { kind: 'connection', connection }] as const),
    ...starred.map(({ ref, model }) => [nodeOf.model(ref), { kind: 'model', ref, name: entryName(model) }] as const),
    ...ROLES.map((each) => [nodeOf.role(each), { kind: 'role', role: each }] as const),
    [nodeOf.feature('talk'), { kind: 'talk', pins: talk.pins }] as const,
    ...tasks.map((task) => [nodeOf.feature(task.feature), { kind: 'task', task }] as const),
  ]);
  return { columns, edges: edges.filter(({ from, to }) => targets.has(from) && targets.has(to)), targets };
}
