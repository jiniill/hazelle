import { useEffect, useState } from 'react';
import { resolveConnection, searchTypes } from '../../connectors/registry';
import type { Connection, ConnectionType } from '../../connectors/types';
import { providerConnection } from '../../runtime/models/connections';
import { transportProblem } from '../../runtime/models/relay';
import { count as counted } from '../common/typedNumber';
import { newOf } from '../common/acts';
import { DIRECT_CONNECTION, NEEDS_ACCOUNT, noResults } from '../common/words';
import { useAttempt } from '../common/useAttempt';
import { MARKS } from '../common/tutorial';
import { useAccount, useConnections, useSession } from '../session';
import { backBar, navigate, useRoute } from '../shell/router';
import type { Back } from '../shell/routes';
import { Button, Callout, Disclosure, Empty, GuideMark, List, ListItem, NavBar, Screen, SearchField, Section, Stack, Text } from '../ui';
import { connect, CONNECT_KEY, directConnection, keyOf } from './connect';
import { ConnectionRefusal } from './ConnectionRefusal';

const GROUPS: Record<ConnectionType['group'], string> = {
  gateway: '통합 API 게이트웨이',
  maker: '제공자 직접 연결',
  subscription: '구독 계정 연결',
};

const signsIn = (site: string) => `${site} 로그인`;

// Ollama, LM Studio and koboldcpp at the ports launch.ts and docker-compose.yml list; another listed one goes by its address.
const LOCAL_NAMES: Partial<Record<string, string>> = { '11434': 'Ollama', '1234': 'LM Studio', '5001': 'koboldcpp' };

const localConnection = (address: string) => directConnection(LOCAL_NAMES[address.split(':').at(-1)!] ?? address, `http://${address}/v1`, 'chat-completions', '');

// The model servers a self-host lists (HAZELLE_LOCAL_PROVIDERS) that answer with a model list now; hazelle.app lists none.
function useLocalServers(addresses: readonly string[]) {
  const session = useSession();
  const [found, setFound] = useState<{ address: string; connection: Connection; models: number }[]>([]);
  useEffect(() => {
    let open = true;
    void Promise.all(
      addresses.map(async (address) => {
        const connection = localConnection(address);
        const catalog = await session.catalogs.load(connection);
        return catalog.ok ? [{ address, connection, models: catalog.models.length }] : [];
      }),
    ).then((lists) => open && setFound(lists.flat()));
    return () => {
      open = false;
    };
  }, [session, addresses]);
  return found;
}

export function ConnectionAddScreen({ back }: { back: Back }) {
  const session = useSession();
  const { localProviders } = useAccount();
  const local = useLocalServers(localProviders);
  const connections = useConnections();
  const route = useRoute();
  const [query, setQuery] = useState('');
  const { busy, failure, run } = useAttempt();

  const search = searchTypes(query);
  const refusal = search.kind === 'key' ? transportProblem(search.type) : null;
  const shown = search.kind === 'types' ? search.types : search.kind === 'key' ? [search.type] : [];
  const connected = (type: ConnectionType) => connections.filter((entry) => resolveConnection(entry.value)?.type === type).length;
  const connectKey = (type: ConnectionType, secret: string) => run((signal) => connect(session, providerConnection(type, secret), signal));
  // A major type stays in its group too, so it is found in either place. A narrowed list has no 주요, and shows its
  // groups open; otherwise they wait folded under 주요, open from the start when the type shown beside is in them.
  const narrowed = query.trim() !== '';
  const groups = (Object.keys(GROUPS) as ConnectionType['group'][]).map((group): [string, readonly ConnectionType[]] => [GROUPS[group], shown.filter((type) => type.group === group)]);
  const sections: [string, readonly ConnectionType[]][] = narrowed ? groups : [['주요', shown.filter((type) => type.major)]];
  const firstShown = sections.find(([, types]) => types.length)?.[0];
  const [allOpen, setAllOpen] = useState(route.kind === 'connect' && !route.type.major);

  const section = ([title, types]: [string, readonly ConnectionType[]]) =>
    types.length ? (
      <GuideMark key={title} name={title === firstShown ? MARKS.connectType : null}>
        <Section title={title}>
          <List label={title} places>
            {types.map((type) => {
              const count = connected(type);
              return (
                <ListItem
                  key={type.id}
                  title={type.label}
                  description={type.description}
                  tags={[...(type.signIn ? [signsIn(type.signIn.site)] : [...(type.grant ? [signsIn(type.grant.site)] : []), type.keyForm?.label ?? 'API 키']), ...(count ? [`연결 ${count}개`] : []), ...(transportProblem(type)?.code === 'needs-account' ? [NEEDS_ACCOUNT] : [])]}
                  current={route.kind === 'connect' && route.type === type}
                  onClick={() => navigate({ kind: 'connect', type })}
                />
              );
            })}
          </List>
        </Section>
      </GuideMark>
    ) : null;

  return (
    <Screen top={<NavBar title={newOf('연결')} {...backBar(back)} />}>
      <SearchField label="이름 검색, 또는 키·주소 붙여 넣기" value={query} onChange={setQuery} />
      {search.kind === 'key' && (
        <Stack gap="related">
          <Callout tone="success">{keyOf(search.type)}</Callout>
          {refusal ? (
            <ConnectionRefusal type={search.type} refusal={refusal} />
          ) : (
            <Button busy={busy} onClick={() => void connectKey(search.type, search.secret)}>
              {CONNECT_KEY}
            </Button>
          )}
        </Stack>
      )}
      {search.kind === 'address' && <Text variant="note">목록에 없는 주소는 아래의 {DIRECT_CONNECTION}로 추가해요.</Text>}
      {search.kind === 'none' && <Empty>{noResults(query.trim())}</Empty>}
      {failure && (
        <Callout tone="warn" alert>
          {failure}
        </Callout>
      )}
      {!narrowed && local.length > 0 && (
        <Section title="이 컴퓨터의 모델 서버">
          <List label="이 컴퓨터의 모델 서버" places>
            {local.map(({ address, connection, models }) => {
              const count = connections.filter((entry) => entry.value.baseUrl === connection.baseUrl).length;
              return (
                <ListItem
                  key={address}
                  title={connection.label}
                  description={connection.label === address ? `모델 ${counted(models)}개` : `${address} · 모델 ${counted(models)}개`}
                  tags={count ? [`연결 ${count}개`] : []}
                  onClick={() => void run((signal) => connect(session, connection, signal))}
                />
              );
            })}
          </List>
        </Section>
      )}
      {sections.map(section)}
      {!narrowed && (
        <Disclosure label={`모든 제공자 ${shown.length}개`} open={allOpen} onOpen={setAllOpen}>
          <Stack gap="section">{groups.map(section)}</Stack>
        </Disclosure>
      )}
      <Section title="목록에 없는 제공자">
        <List label={DIRECT_CONNECTION} places>
          <ListItem
            title={DIRECT_CONNECTION}
            description="OpenAI 호환, OpenAI Responses, Anthropic 호환 주소와 키로 연결해요."
            current={route.kind === 'connect-direct'}
            onClick={() => navigate({ kind: 'connect-direct', address: search.kind === 'address' ? search.baseUrl : '' })}
          />
        </List>
      </Section>
    </Screen>
  );
}
