import { useEffect, useMemo, useState } from 'react';
import { isFree } from '../../connectors/pricing';
import type { Model } from '../../connectors/types';
import type { Stored } from '../../model/kinds';
import { catalogKey, type CatalogResult } from '../../runtime/models/catalog';
import { refreshStarred } from '../../runtime/models/connections';
import { useSession } from '../session';
import { Callout, List, ListItem, Progress, Stack, TextField } from '../ui';
import { searchOf } from './words';

export function useCatalog({ id, value: connection }: Stored<'connection'>) {
  const { store, catalogs } = useSession();
  const [catalog, setCatalog] = useState<CatalogResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = catalogKey(connection);
  useEffect(() => {
    let current = true;
    setCatalog(null);
    void catalogs.load(connection, { fresh: attempt > 0 }).then((result) => {
      if (result.ok) void refreshStarred(store, id, result.models);
      if (current) setCatalog(result);
    });
    return () => {
      current = false;
    };
    // The stored object is replaced on every sync; only a change to its endpoint or key means a new list.
  }, [id, key, attempt]);

  return { catalog, retry: () => setAttempt((count) => count + 1) };
}

export const Connecting = ({ label }: { label: string }) => <Progress title="모델 불러오는 중" steps={[{ label: `${label} 연결` }]} />;

// A first model, after a first key: the caller orders the list (talkableModels leads with the free ones).
export function ModelPick({ models, focus, failure, onPick }: { models: Model[]; focus?: boolean; failure: string | null; onPick: (model: Model) => void }) {
  const [search, setSearch] = useState('');
  const shown = useMemo(() => models.filter((model) => `${model.name} ${model.id}`.toLowerCase().includes(search.trim().toLowerCase())), [models, search]);
  return (
    <Stack>
      <TextField focus={focus} label={searchOf('모델')} showLabel={false} placeholder={`모델 ${models.length}개 검색`} help={models.some(isFree) ? FREE_HELP : undefined} value={search} onChange={setSearch} />
      {failure && <Callout tone="warn" alert>{failure}</Callout>}
      <List label="모델" box>
        {/* eslint-disable-next-line no-restricted-syntax -- a picker's first matches, which typing narrows */}
        {shown.slice(0, MODELS_SHOWN).map((model) => <ListItem key={model.id} title={model.name} code={model.id} tags={isFree(model) ? ['무료'] : undefined} onClick={() => onPick(model)} />)}
      </List>
    </Stack>
  );
}
const MODELS_SHOWN = 8;
// True of every provider's free models, not one's rule: a 0 price also comes from models.dev (Google, Mistral, Groq).
const FREE_HELP = '무료 모델은 제공자마다 사용 한도가 있고, 대화 내용이 학습에 쓰일 수 있어요.';
