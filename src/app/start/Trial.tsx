import { Fragment, useEffect, useState, useSyncExternalStore } from 'react';
import { isFree } from '../../connectors/pricing';
import type { ConnectionType, LeftMeter, Model } from '../../connectors/types';
import { shown, type Version } from '../../model/chat';
import { withTurn } from '../../runtime/chat/talk';
import { takeTurn, type TurnFailure } from '../../runtime/chat/turn';
import { countFirstPage } from '../../runtime/service/first-page';
import type { Session } from '../../runtime/session';
import { connectTrial, freeAllowance, openTrial, pickTrialModel, sayInTrial, startTrialChat, talkableModels } from '../../runtime/account/trial';
import { ACTS } from '../common/acts';
import { finish } from '../common/receipt';
import { ARIN } from '../common/arin';
import { describeCatalogFailure, describeFailedReply, describeFailure, describeKeyFailure, describeTurnFailure } from '../common/failure';
import { href } from '../shell/routes';
import { meterLabel, meterLeft } from '../common/meters';
import { Connecting, ModelPick } from '../common/ModelPick';
import { Button, Callout, Row, Said, SendRow, Stack, TalkBox, Text, TextField } from '../ui';

type Phase =
  | { kind: 'connecting' }
  | { kind: 'models'; session: Session; connection: string; models: Model[] }
  | { kind: 'listless'; connection: string; message: string }
  | { kind: 'chat'; session: Session; connection: string; free: boolean };

const open = (at: string) => {
  countFirstPage('entered');
  location.assign(at);
};

// Runs the rest of the visit, loaded only once a key is entered: the engine is the page's heaviest part.
// kept: on this browser's guest, so the app opens on it; otherwise on a throwaway session, with no way into the app.
export function Trial({ type, secret, kept, onStep, onReplied, onRefused }: { type: ConnectionType; secret: string; kept: boolean; onStep: (step: number) => void; onReplied: () => void; onRefused: (message: string) => void }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'connecting' });
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const leaving = new AbortController();
    let session: Session | null = null;
    void (async () => {
      const opened = await openTrial(leaving.signal, kept, ARIN);
      if (leaving.signal.aborted) return opened.ok ? opened.data.close() : undefined;
      if (!opened.ok) return onRefused(describeFailure(opened));
      session = opened.data;
      const connected = await connectTrial(session, type, secret, leaving.signal);
      if (leaving.signal.aborted) return;
      if (!connected.ok) return onRefused(describeKeyFailure(connected.failure));
      onStep(1);
      if (connected.catalog.ok) setPhase({ kind: 'models', session, connection: connected.id, models: talkableModels(connected.catalog.models) });
      else setPhase({ kind: 'listless', connection: connected.id, message: describeCatalogFailure(connected.catalog.failure) });
    })();
    return () => {
      leaving.abort();
      session?.close();
    };
  }, [type, secret]);

  if (phase.kind === 'connecting') return <Connecting label={type.label} />;
  if (phase.kind === 'listless') {
    return (
      <Stack>
        <Callout tone="warn" alert>{phase.message}</Callout>
        {kept && <div><Button onClick={() => open(href({ kind: 'connection', id: phase.connection }))}>앱에서 이어 가기</Button></div>}
      </Stack>
    );
  }
  if (phase.kind === 'chat') return <TrialChat session={phase.session} connection={phase.connection} free={phase.free} kept={kept} onReplied={onReplied} />;
  return (
    <ModelPick
      models={phase.models}
      failure={failure}
      onPick={(model) => {
        void pickTrialModel(phase.session, phase.connection, model).then((added) => {
          if (!added.ok) return setFailure(describeFailure(added));
          onStep(2);
          setPhase({ kind: 'chat', session: phase.session, connection: phase.connection, free: isFree(model) });
        });
      }}
    />
  );
}

function allowanceLine(meter: LeftMeter) {
  const { amount, of } = meterLeft(meter);
  return `${meterLabel(meter)} · ${amount} ${of}`;
}

function replyProblem({ receipt, text }: Version) {
  if (receipt?.state === 'failed') return describeFailedReply(receipt.error);
  if (receipt?.cut) return finish(receipt).value;
  return text.trim() ? null : describeFailedReply(null);
}

function TrialChat({ session, connection, free, kept, onReplied }: { session: Session; connection: string; free: boolean; kept: boolean; onReplied: () => void }) {
  const [chat] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState('');
  const [failure, setFailure] = useState<{ reason: string; unsent?: string; retry: () => void } | null>(null);
  const [sending, setSending] = useState(false);
  const { store, talk } = session;
  // Keep the new chat loaded between turns, including a cut's automatic continuation.
  useEffect(() => store.retainChat(chat, { created: true }).release, [chat, store]);
  const saved = useSyncExternalStore(store.subscribe, () => store.scopeState(chat) === 'loaded' ? store.foldedChat(chat).messages : null);
  const turn = useSyncExternalStore(talk.subscribe, () => talk.snapshot(chat));
  const busy = sending || turn !== null;
  const log = withTurn(saved ?? [], turn, chat);
  const replied = log.some((message) => {
    const version = shown(message);
    return !message.live && version.receipt?.state === 'done' && !!version.text.trim();
  });
  useEffect(() => {
    if (replied) onReplied();
  }, [replied]);
  const [turns, setTurns] = useState(0);
  const [allowance, setAllowance] = useState<LeftMeter | null>(null);
  useEffect(() => {
    if (!free) return;
    let current = true;
    void freeAllowance(session, connection, turns > 0).then((left) => current && setAllowance(left));
    return () => {
      current = false;
    };
  }, [turns]);

  async function attempt(ask: () => Promise<TurnFailure | null>, text?: string) {
    if (busy) return;
    setSending(true);
    setFailure(null);
    const failed = await ask();
    setSending(false);
    setTurns((held) => held + 1);
    if (!failed) return;
    const unsaved = failed.kind === 'unsaved' && failed.reply;
    const retry = unsaved ? () => attempt(() => talk.saveAgain(unsaved)) : () => attempt(ask, text);
    setFailure({ reason: describeTurnFailure(failed), unsent: unsaved ? undefined : text, retry });
  }

  function send() {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft('');
    void attempt(() => store.get('chat', chat) ? sayInTrial(session, chat, text) : startTrialChat(session, chat, text, ARIN), text);
  }

  return (
    <TalkBox
      onSubmit={(event) => { event.preventDefault(); send(); }}
      foot={
        <>
          <SendRow>
            <TextField label="보낼 말" showLabel={false} placeholder="길을 잃은 것 같아요" value={draft} onChange={setDraft} />
            <Button type="submit" disabled={!draft.trim() || busy}>보내기</Button>
          </SendRow>
          {allowance && <Text variant="note">{allowanceLine(allowance)}</Text>}
          {kept && replied && <Row kind="actions"><Button onClick={() => open(href({ kind: 'chat', id: chat }))}>앱에서 대화 이어 가기</Button></Row>}
        </>
      }
    >
      <Said by="them" name={ARIN.name}>{ARIN.greeting}</Said>
      {log.map((message) => {
        const version = shown(message);
        if (version.greeting !== undefined) return null;
        if (message.role === 'user') return <Said key={message.id} by="me">{version.text}</Said>;
        const problem = !message.live && replyProblem(version);
        const retry = () => void attempt(() => takeTurn(session, chat, { kind: 'retry', message: message.id, version: version.id }));
        return (
          <Fragment key={message.id}>
            {(message.live || version.text.trim()) && <Said by="them" name={ARIN.name} typing={!!message.live}>{version.text}</Said>}
            {problem && <Callout tone="warn" alert action={!busy && !failure ? { label: ACTS.retry.label, onClick: retry } : undefined}>{problem}</Callout>}
          </Fragment>
        );
      })}
      {failure?.unsent && <Said by="me">{failure.unsent}</Said>}
      {failure && <Callout tone="warn" alert action={{ label: ACTS.retry.label, onClick: failure.retry }}>{failure.reason}</Callout>}
    </TalkBox>
  );
}
