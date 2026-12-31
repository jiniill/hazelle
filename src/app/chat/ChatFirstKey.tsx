import { useState } from 'react';
import type { ConnectionType, Model } from '../../connectors/types';
import type { Chat } from '../../model/chat';
import type { Stored } from '../../model/kinds';
import { grantReturn } from '../../runtime/account/grant';
import { pickTrialModel, talkableModels } from '../../runtime/account/trial';
import { chatModel } from '../../runtime/models/assignment';
import { addConnection, providerConnection } from '../../runtime/models/connections';
import { ACTS } from '../common/acts';
import { describeCatalogFailure, describeFailure, describeKeyFailure } from '../common/failure';
import { KeyForm, KeyPage, NO_KEY } from '../common/KeyForm';
import { Connecting, ModelPick, useCatalog } from '../common/ModelPick';
import { useAttempt } from '../common/useAttempt';
import type { ChatSettingsActions } from '../common/useChatSettings';
import { DIRECT_CONNECTION, FIRST_KEY, KEY_KEPT } from '../common/words';
import { useConnections, useSession } from '../session';
import { navigate } from '../shell/router';
import { Button, Callout, ChoiceGroup, Dialog, Stack } from '../ui';

type Props = { chat: Chat; pickModel: ChatSettingsActions['pickModel']; onClose: () => void };

export function ChatFirstKey(props: Props) {
  const { onClose } = props;
  const session = useSession();
  const connections = useConnections();
  const [typed, setTyped] = useState(NO_KEY);
  const [trying, setTrying] = useState<ConnectionType | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const { busy, failure, run } = useAttempt();
  const connection = connections.length === 1 ? connections[0] : connections.find(({ id }) => id === picked);

  function enter(type: ConnectionType, secret: string) {
    setTrying(type);
    void run(async (signal) => {
      const connected = await addConnection(session, providerConnection(type, secret), signal);
      if (!connected.ok) return describeKeyFailure(connected.failure);
      if (!signal.aborted) setPicked(connected.id);
      return null;
    });
  }

  function elsewhere() {
    onClose();
    navigate({ kind: 'add-connection' });
  }

  return (
    <Dialog title={FIRST_KEY} onClose={onClose} footer={<Button variant="ghost" place onClick={elsewhere}>다른 제공자 · {DIRECT_CONNECTION}</Button>}>
      {busy && trying ? <Connecting label={trying.label} /> : !connections.length || grantReturn() ? (
        <KeyForm typed={typed} onType={setTyped} refused={failure} privacy={KEY_KEPT} grant={{ onStart: () => session.drafts.flush() }} onEnter={enter} foot={(type) => <KeyPage type={type} />} />
      ) : (
        <Stack>
          {connections.length > 1 && <ChoiceGroup label="연결" showLabel layout="fit" options={connections.map(({ id, value }) => ({ value: id, label: value.label }))} value={connection?.id ?? null} empty="연결 선택" onChange={setPicked} />}
          {connection && <ConnectionModels key={connection.id} connection={connection} {...props} />}
        </Stack>
      )}
    </Dialog>
  );
}

function ConnectionModels({ connection, chat, pickModel, onClose }: Props & { connection: Stored<'connection'> }) {
  const session = useSession();
  const { id, value } = connection;
  const { catalog, retry } = useCatalog(connection);
  const { failure, run } = useAttempt();

  const pick = (model: Model) =>
    void run(async (signal) => {
      const added = await pickTrialModel(session, id, model);
      if (!added.ok) return describeFailure(added);
      if (signal.aborted) return null;
      if ('kind' in chatModel(session.store, chat, 'main')) await pickModel({ connection: id, model: added.data }, onClose);
      else onClose();
      return null;
    });

  if (!catalog) return <Connecting label={value.label} />;
  const models = catalog.ok ? talkableModels(catalog.models) : [];
  if (models.length) return <ModelPick focus models={models} failure={failure} onPick={pick} />;
  return (
    <Stack>
      <Callout tone="warn" alert action={{ label: ACTS.retry.label, onClick: retry }}>
        {catalog.ok ? '대화할 수 있는 모델이 없어요.' : describeCatalogFailure(catalog.failure)}
      </Callout>
      <Button onClick={() => { onClose(); navigate({ kind: 'connection', id }); }}>연결 설정 이어 가기</Button>
    </Stack>
  );
}
