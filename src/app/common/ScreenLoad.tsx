import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { noteStep } from '../../runtime/diagnostics/auto-diagnosis';
import { noteThrown } from '../../runtime/diagnostics/diagnostics';
import { releaseMoved } from '../../runtime/installation';
import { Button, Intro, Progress, Screen } from '../ui';
import { RELOAD_RETRY } from './failure';

type Loaded<P> = { default: ComponentType<P> };

// A lazy screen whose chunk can be started before it is drawn. lazy() suspends once even for a chunk that has arrived,
// and React then holds the fallback it showed for 300 ms; a started chunk that has arrived is handed over at once, so
// nothing suspends. A failed start is forgotten: the draw loads again, and its failure reaches ScreenLoad.
export function screenChunk<M, P extends object>(load: () => Promise<M>, pick: (module: M) => ComponentType<P>) {
  let arrived: M | null = null;
  let loading: Promise<M> | null = null;
  const fetch = () => (loading ??= load().then(
    (module) => (arrived = module),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  ));
  const drawn = lazy(() => {
    const module = arrived;
    if (!module) return fetch().then((module) => ({ default: pick(module) }));
    // A thenable that answers inside then(), which lazy reads before it would suspend.
    const now = { then: (done: (loaded: Loaded<P>) => void) => done({ default: pick(module) }) };
    return now as unknown as Promise<Loaded<P>>;
  });
  return { Screen: drawn, start: () => fetch().then(() => {}, () => {}) };
}

// A tab left open across a deploy asks for chunks the new release no longer serves. A screen that failed reloads the
// page when the server has moved on to another release, once for each, so a reload that lands on the same failure
// shows it; a tab that cannot keep that mark does not reload.
const RELOADED = 'hazelle:reloaded-for';
async function reloadsForRelease(): Promise<boolean> {
  const served = await releaseMoved();
  if (served === null) return false;
  try {
    if (sessionStorage.getItem(RELOADED) === served) return false;
    sessionStorage.setItem(RELOADED, served);
    return true;
  } catch {
    return false;
  }
}

// at: the place the screen stands for. A failure is that place's, so another place is tried anew.
export class ScreenLoad extends Component<{ at?: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    // Told once the answer is in, so the report says whether the page reloaded.
    void reloadsForRelease().then((reloads) => {
      if (reloads) noteStep('release:reload');
      noteThrown(error, 'screen');
      if (reloads) location.reload();
    });
  }

  componentDidUpdate(previous: { at?: string }) {
    if (this.state.failed && previous.at !== this.props.at) this.setState({ failed: false });
  }

  render() {
    if (this.state.failed) return (
      <Screen align="center">
        <Intro title="화면을 열지 못했어요">{RELOAD_RETRY}</Intro>
        <Button onClick={() => location.reload()}>새로고침</Button>
      </Screen>
    );
    return (
      <Suspense fallback={<Screen align="center"><Progress late steps={[{ label: '화면을 불러오는 중' }]} /></Screen>}>
        {this.props.children}
      </Suspense>
    );
  }
}
