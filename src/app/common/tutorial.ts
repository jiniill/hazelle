import type { Route } from '../shell/routes';
import { PICK_MODEL } from './words';

// The controls a tutorial points at; each screen wraps its control in a GuideMark of the name (design §6.17).
export const MARKS = {
  connectNew: 'connect-new',
  connectType: 'connect-type',
  connectKey: 'connect-key',
  modelAdd: 'model-add',
  modelAdded: 'model-added',
} as const;
type Mark = (typeof MARKS)[keyof typeof MARKS];

// Follow the chat model's connection, or the first one until a chat model is picked.
export type Facts = { route: Route; connection: string | null; added: boolean; starter: string | null };

// Completion reads state, never clicks, so already-done steps skip and resume correctly.
// at locates the control for resumption; above prevents the note from covering following content.
type Step = { mark: Mark; label: string; text: string; done: (facts: Facts) => boolean; at: (facts: Facts) => Route; go?: { label: string; route: (facts: Facts) => Route }; above?: boolean };
export type Tutorial = { id: string; title: string; description: string; steps: Step[]; finish: { title: string; text: string } };

const ADD: Route = { kind: 'add-connection' };
const on = (facts: Facts, ...kinds: Route['kind'][]) => kinds.includes(facts.route.kind);

export const TUTORIALS: Tutorial[] = [
  {
    id: 'first-reply',
    title: 'AI 연결하고 대화 시작하기',
    description: 'API 키를 입력하고 모델을 선택해 대화를 시작해요',
    steps: [
      { mark: MARKS.connectNew, label: '새 연결', text: 'AI와 대화하려면 먼저 제공자를 연결해야 해요. 여기를 눌러 주세요.', done: (facts) => facts.connection !== null || on(facts, 'add-connection', 'connect', 'connect-direct'), at: () => ADD },
      { mark: MARKS.connectType, label: '제공자 선택', text: '사용할 제공자를 선택해 주세요. API 키가 있거나 계정을 연결할 수 있는 곳이면 돼요.', done: (facts) => facts.connection !== null || on(facts, 'connect', 'connect-direct'), at: () => ADD },
      { mark: MARKS.connectKey, label: 'API 키 입력', text: `API 키를 붙여 넣고 '${PICK_MODEL}'을 눌러 주세요. 계정으로 연결하는 제공자는 화면 안내에 따라 로그인해 주세요.`, done: (facts) => facts.connection !== null, at: () => ADD, above: true },
      { mark: MARKS.modelAdd, label: '모델 추가', text: '대화에 쓸 모델 옆의 + 버튼을 눌러 주세요. 처음 추가한 텍스트 모델이 대화 모델로 설정돼요.', done: (facts) => facts.added, at: (facts) => ({ kind: 'connection', id: facts.connection! }), above: true },
      { mark: MARKS.modelAdded, label: '대화 시작', text: '대화할 준비가 끝났어요. 다른 모델은 필요할 때 추가하면 돼요.', go: { label: '대화 시작하기', route: ({ starter }) => ({ kind: 'new-chat', character: starter }) }, done: (facts) => on(facts, 'new-chat', 'chat'), at: (facts) => ({ kind: 'connection', id: facts.connection! }) },
    ],
    finish: { title: '튜토리얼 완료', text: '대화할 준비가 끝났어요. 아무 말이나 보내 보거나, 봇을 가져와 대화해 봐요.' },
  },
];

// The step to show, or null once every step is done: the tutorial's end.
export function stepAt(tutorial: Tutorial, facts: Facts): number | null {
  const at = tutorial.steps.findIndex((step) => !step.done(facts));
  return at === -1 ? null : at;
}
