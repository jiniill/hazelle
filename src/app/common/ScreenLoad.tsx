import { Component, Suspense, useEffect, useState, type FunctionComponent, type ReactNode } from 'react';
import { noteStep } from '../../runtime/diagnostics/auto-diagnosis';
import { noteThrown } from '../../runtime/diagnostics/diagnostics';
import { releaseMoved, reloadScreen, screenImport } from '../../runtime/installation';
import { Button, Dialog, Intro, Progress, Screen } from '../ui';
import { ACTS } from './acts';
import { RELOAD_RETRY } from './failure';

const FAILED = '화면을 열지 못했어요';

function Waiting() {
  return <Screen align="center"><Progress late steps={[{ label: '화면을 불러오는 중' }]} /></Screen>;
}

function FailedLoad({ retry, close }: { retry?: () => void; close?: () => void }) {
  const actions = (
    <>
      {retry && <Button onClick={retry}>{ACTS.retry.label}</Button>}
      <Button variant={retry ? 'link' : 'primary'} onClick={reloadScreen}>새로고침</Button>
    </>
  );
  return close ? (
    <Dialog title={FAILED} onClose={close}>{actions}</Dialog>
  ) : (
    <Screen align="center">
      <Intro title={FAILED}>{!retry && RELOAD_RETRY}</Intro>
      {actions}
    </Screen>
  );
}

// Suspense can hold its fallback for 300 ms after a fast import. Show the same progress while a screen loads and
// switch as soon as it arrives. A failed import stays in the slot that requested it.
export function screenChunk<M, P extends object>(load: () => Promise<M>, pick: (module: M) => FunctionComponent<P>, fallback: ReactNode = <Waiting />, close?: (props: P) => void) {
  type Loaded = { View: FunctionComponent<P> };
  let arrived: Loaded | null = null;
  const fetch = screenImport(() => load().then((module) => (arrived = { View: pick(module) })));
  function Chunk(props: P) {
    const [result, setResult] = useState<Loaded | 'failed' | null>(arrived);
    useEffect(() => {
      if (result) return;
      let active = true;
      void fetch().then(setResult, (error: unknown) => {
        if (!active) return;
        report(error);
        setResult('failed');
      });
      return () => { active = false; };
    }, [result]);
    if (!result) return fallback;
    if (result === 'failed') return <FailedLoad retry={() => setResult(null)} close={close && (() => close(props))} />;
    return <result.View {...props} />;
  }
  return Object.assign(Chunk, { start: () => fetch().then(() => {}, () => {}) });
}

export function overlayChunk<M, P extends object>(load: () => Promise<M>, pick: (module: M) => FunctionComponent<P>, fallback: ReactNode = null) {
  return screenChunk<M, P & { onClose: () => void }>(load, pick, fallback, ({ onClose }) => onClose());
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

// Told once the answer is in, so the report says whether the page reloaded.
function report(error: unknown) {
  void reloadsForRelease().then((reloads) => {
    if (reloads) noteStep('release:reload');
    noteThrown(error, 'screen');
    if (reloads) location.reload();
  });
}

// at: the place the screen stands for. A failure is that place's, so another place is tried anew.
export class ScreenLoad extends Component<{ at?: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    report(error);
  }

  componentDidUpdate(previous: { at?: string }) {
    if (this.state.failed && previous.at !== this.props.at) this.setState({ failed: false });
  }

  render() {
    if (this.state.failed) return <FailedLoad />;
    return (
      <Suspense fallback={<Waiting />}>
        {this.props.children}
      </Suspense>
    );
  }
}
