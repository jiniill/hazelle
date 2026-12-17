import { Component, Suspense, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { noteStep } from '../../runtime/diagnostics/auto-diagnosis';
import { noteThrown } from '../../runtime/diagnostics/diagnostics';
import { releaseMoved, reloadScreen, screenImport } from '../../runtime/installation';
import { Button, Intro, Progress, Screen } from '../ui';
import { RELOAD_RETRY } from './failure';

function Waiting() {
  return <Screen align="center"><Progress late steps={[{ label: '화면을 불러오는 중' }]} /></Screen>;
}

// Suspense can hold its fallback for 300 ms after a fast import. Show the same progress while a screen loads and
// switch as soon as it arrives. A failure on screen reaches ScreenLoad.
export function screenChunk<M, P extends object>(load: () => Promise<M>, pick: (module: M) => ComponentType<P>, fallback: ReactNode = <Waiting />) {
  type Loaded = { View: ComponentType<P> };
  let arrived: Loaded | null = null;
  const fetch = screenImport(() => load().then((module) => (arrived = { View: pick(module) })));
  function Screen(props: P) {
    const [result, setResult] = useState<Loaded | { error: unknown } | null>(arrived);
    useEffect(() => {
      if (!result) void fetch().then(setResult, (error: unknown) => setResult({ error }));
    }, [result]);
    if (!result) return fallback;
    if ('error' in result) throw result.error;
    return <result.View {...props} />;
  }
  return Object.assign(Screen, { start: () => fetch().then(() => {}, () => {}) });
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
        <Button onClick={reloadScreen}>새로고침</Button>
      </Screen>
    );
    return (
      <Suspense fallback={<Waiting />}>
        {this.props.children}
      </Suspense>
    );
  }
}
