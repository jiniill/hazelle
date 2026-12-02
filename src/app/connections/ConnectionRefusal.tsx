import type { ConnectionType } from '../../connectors/types';
import type { transportProblem } from '../../runtime/models/relay';
import { describeReplyError } from '../common/failure';
import { GuestLine } from '../common/GuestNotice';
import { accountOnly } from '../common/words';
import { backBar } from '../shell/router';
import type { Back } from '../shell/routes';
import { Callout, Intro, NavBar, Screen } from '../ui';
import { connectionOf } from './connect';

type Refusal = NonNullable<ReturnType<typeof transportProblem>>;

// Why this session may not call a type, said where its key or sign-in would be asked: asked for first, a key reads
// as the thing that was wrong.
export function ConnectionRefusal({ type, refusal }: { type: ConnectionType; refusal: Refusal }) {
  if (refusal.code === 'needs-account') return <GuestLine note={accountOnly(connectionOf(type))} />;
  return <Callout tone="warn">{describeReplyError(refusal)}</Callout>;
}

export function ConnectionRefusedScreen({ type, refusal, back }: { type: ConnectionType; refusal: Refusal; back: Back }) {
  return (
    <Screen top={<NavBar title={connectionOf(type)} {...backBar(back)} />}>
      <Intro title={type.label}>{type.description}</Intro>
      <ConnectionRefusal type={type} refusal={refusal} />
    </Screen>
  );
}
