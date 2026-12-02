import { useState, type FormEvent } from 'react';
import type { ConnectionType } from '../../connectors/types';
import { providerConnection } from '../../runtime/models/connections';
import { KeyGrant } from '../common/KeyGrant';
import { useAttempt } from '../common/useAttempt';
import { MARKS } from '../common/tutorial';
import { useSession } from '../session';
import { backBar } from '../shell/router';
import type { Back } from '../shell/routes';
import { Button, Callout, GuideMark, Intro, NavBar, Screen } from '../ui';
import { connect, connectionOf } from './connect';
import { KeyField } from './KeyField';
import { PICK_MODEL } from '../common/words';

export function ConnectionKeyScreen({ type, back }: { type: ConnectionType; back: Back }) {
  const session = useSession();
  const [key, setKey] = useState('');
  const { busy, failure, run } = useAttempt();
  const secret = key.trim();
  const { grant } = type;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!secret) return;
    await run((signal) => connect(session, providerConnection(type, secret), signal));
  }

  return (
    <Screen
      top={<NavBar title={connectionOf(type)} {...backBar(back)} />}
      onSubmit={submit}
      actions={
        <Button type="submit" busy={busy} disabled={!secret}>
          {PICK_MODEL}
        </Button>
      }
    >
      <Intro title={type.label}>{type.description}</Intro>
      {grant && <KeyGrant type={{ ...type, grant }} label={`${type.label} 로그인으로 연결`} onKey={(granted) => void run((signal) => connect(session, providerConnection(type, granted), signal))} />}
      <GuideMark name={MARKS.connectKey}>
        <KeyField type={type} value={key} onChange={setKey} />
      </GuideMark>
      {failure && (
        <Callout tone="warn" alert>
          {failure}
        </Callout>
      )}
    </Screen>
  );
}
