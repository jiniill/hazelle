import { useEffect, useState } from 'react';
import type { ConnectionType } from '../../connectors/types';
import { START_AGAIN, START_PAGE } from '../../contracts/start';
import { grantReturn } from '../../runtime/account/grant';
import { countFirstPage } from '../../runtime/service/first-page';
import { KeyForm, NO_KEY } from '../common/KeyForm';
import { screenChunk } from '../common/ScreenLoad';
import { LOADING_TITLE } from '../common/words';
import { Button, Progress, WalkOnHint } from '../ui';

const Trial = screenChunk(() => import('./Trial'), (module) => module.Trial, <Progress title={LOADING_TITLE} steps={[{ label: '연결 준비' }]} />);

export function TrialEntry({ enter, onStep, onReplied }: { enter: (() => void) | null; onStep: (step: number) => void; onReplied: () => void }) {
  const { trial } = START_PAGE;
  const [typed, setTyped] = useState(NO_KEY);
  const [entered, setEntered] = useState<{ type: ConnectionType; secret: string } | null>(null);
  const [refused, setRefused] = useState<string | null>(null);

  // Back from a provider's sign-in, the visit goes on where it left: at the key form.
  useEffect(() => {
    if (grantReturn()) document.getElementById('trial')!.scrollIntoView();
  }, []);

  return entered ? (
    <Trial
      type={entered.type}
      secret={entered.secret}
      kept={enter !== null}
      onStep={onStep}
      onReplied={onReplied}
      onRefused={(message) => {
        setEntered(null);
        setRefused(message);
      }}
    />
  ) : (
    <KeyForm
      typed={typed}
      onType={setTyped}
      refused={refused}
      privacy={enter ? trial.privacy : START_AGAIN.privacy}
      grant={enter && { onStart: () => countFirstPage('asked'), onGranted: () => countFirstPage('granted') }}
      more={enter && <Button variant="ghost" onClick={enter}>{trial.skip}</Button>}
      foot={() => <WalkOnHint>{trial.walkOn}</WalkOnHint>}
      onEnter={(type, secret) => {
        if (enter) countFirstPage('keyed');
        setRefused(null);
        setEntered({ type, secret });
      }}
    />
  );
}
