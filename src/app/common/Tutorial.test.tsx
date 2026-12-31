import { act, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { STARTER_CHARACTER_ID } from '../../model/library';
import { probeRoot } from '../ui/probe';
import { navigate } from '../shell/router';
import type { Route } from '../shell/routes';
import { TUTORIAL, TutorialProvider, useTutorials } from './Tutorial';
import { TUTORIALS } from './tutorial';

let route: Route;
let starter: string | null;
let tutorials: ReturnType<typeof useTutorials>;
const buttons = new Map<string, { variant: string; onClick: () => void }>();
vi.mock('../session', () => ({
  useCharacter: (id: string) => id === starter ? { id } : null,
  useConnections: () => [],
  useCaptured: () => ({ connection: { id: 'c' } }),
  useReplied: () => false, useStore: () => ({}), useSettings: () => ({}),
}));
vi.mock('../../runtime/chat/chat-context', () => ({ markSeen: vi.fn() }));
vi.mock('../shell/router', () => ({ navigate: vi.fn(), useRoute: () => route }));
vi.mock('../ui', () => ({
  Dialog: ({ children, actions }: { children: ReactNode; actions: ReactNode }) => <>{children}{actions}</>,
  Stack: ({ children }: { children: ReactNode }) => children,
  Row: ({ children }: { children: ReactNode }) => children,
  Button: (props: { children: string; variant: string; onClick: () => void }) => { buttons.set(props.children, props); return null; },
  Text: () => null, Coach: ({ children }: { children: ReactNode }) => children,
  guideShown: () => true, useGuideTarget: () => true,
}));

function Probe() {
  tutorials = useTutorials();
  return null;
}

afterEach(() => {
  buttons.clear();
  vi.unstubAllGlobals();
});

it.each([STARTER_CHARACTER_ID, null])('defers welcome to home and starts a chat with the live starter (%s)', (id) => {
  starter = id;
  route = { kind: 'new-chat', character: id };
  const root = probeRoot();
  const draw = () => act(() => root.render(<TutorialProvider><Probe /></TutorialProvider>));
  try {
    draw();
    act(() => { tutorials.welcome(); });
    expect(buttons.size).toBe(0);
    route = { kind: 'home' };
    draw();
    const start = buttons.get(TUTORIALS[0]!.title)!;
    expect(start.variant).toBe('primary');
    expect(buttons.get(TUTORIAL.later)?.variant).toBe('ghost');
    act(start.onClick);
    act(buttons.get('대화 시작하기')!.onClick);
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'new-chat', character: id });
  } finally {
    act(() => root.unmount());
  }
});
