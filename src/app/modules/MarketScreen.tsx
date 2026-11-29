import { useState } from 'react';
import { MARKET_PAGE, MARKET_SEARCH, MARKET_SORTS, PLUGIN_PLACES, type ListedPlugin, type MarketAsk, type MarketSort, type PluginPlace } from '../../contracts/plugins';
import { readMarket } from '../../runtime/tools/market';
import type { ToolUse } from '../../tool-api/manifest';
import { ACTS } from '../common/acts';
import { ago } from '../common/time';
import { count } from '../common/typedNumber';
import { useLoaded, usePages } from '../common/useLoaded';
import { useSettled } from '../common/useSettled';
import { useSharedPictures } from '../common/useSharedPictures';
import { MARKET, noResults, PLUGIN_PLACE_WORDS, searchOf, SHARE, SPANS, TOOL, TOOL_FACTS, USE_TAGS } from '../common/words';
import { backBar, navigate } from '../shell/router';
import type { Back } from '../shell/routes';
import { ChoiceGroup, Empty, NavBar, PluginCard, PluginShelf, PostStat, Row, Screen, SearchField, Section, Stack, Switch, Tabs, Tag } from '../ui';
import { TakeAct, useTake } from './useTake';

const ALL = 'all';
const PLACE_TABS = [{ value: ALL, label: SPANS.all }, ...PLUGIN_PLACES.map((value) => ({ value, label: PLUGIN_PLACE_WORDS[value] }))];
const SORTS = MARKET_SORTS.map((value) => ({ value, label: MARKET.sorts[value] }));
// What the two heads over the list ask for.
const POPULAR = 6;
const FRESH = 4;

type Take = ReturnType<typeof useTake>;

// 둘러보기: the plugins their authors listed, read by anyone. A search or a filter leaves the list alone.
export function MarketScreen({ back }: { back: Back }) {
  const [typed, setTyped] = useState('');
  const q = useSettled(typed.trim());
  const [place, setPlace] = useState<PluginPlace | null>(null);
  const [plain, setPlain] = useState(false);
  const [sort, setSort] = useState<MarketSort>('received');
  const take = useTake();
  const ask: MarketAsk = { q: q || undefined, place: place ?? undefined, plain, sort, limit: MARKET_PAGE };
  const browsing = !q && place === null && !plain;
  return (
    <Screen width="page" top={<NavBar title={MARKET.title} {...backBar(back)} />}>
      <Stack gap="section">
        <SearchField label={searchOf(TOOL)} value={typed} onChange={(value) => setTyped(value.slice(0, MARKET_SEARCH))} />
        {browsing && <Heads take={take} />}
        <Stack gap="group">
          <Row kind="spread">
            <Tabs label={MARKET.place} items={PLACE_TABS} value={place ?? ALL} onChange={(tab) => setPlace(tab === ALL ? null : (tab as PluginPlace))} />
            <Row kind="toolbar">
              <Switch variant="labeled" label={MARKET.plain} checked={plain} onChange={setPlain} />
              <ChoiceGroup label="정렬" options={SORTS} value={sort} onChange={setSort} layout="segmented" />
            </Row>
          </Row>
          <Listed key={JSON.stringify(ask)} ask={ask} take={take} empty={q ? noResults(q) : browsing ? MARKET.empty : `조건에 맞는 ${TOOL}이 없어요.`} />
        </Stack>
      </Stack>
      {take.dialog}
    </Screen>
  );
}

// 인기 and 새로 올라온, once the shelf holds more than 인기 shows; until then the list under them is all of it. A read
// that failed is said by that list.
function Heads({ take }: { take: Take }) {
  const popular = useLoaded(() => readMarket(null, { sort: 'received', limit: POPULAR }));
  const fresh = useLoaded(() => readMarket(null, { sort: 'newest', limit: FRESH }));
  if (!popular.data?.next || !fresh.data) return null;
  return (
    <>
      <Section title={MARKET.popular}>
        <Shelf kind="rows" label={MARKET.popular} plugins={popular.data.rows} take={take} />
      </Section>
      <Section title={MARKET.fresh}>
        <Shelf kind="tiles" label={MARKET.fresh} plugins={fresh.data.rows} take={take} />
      </Section>
    </>
  );
}

function Listed({ ask, take, empty }: { ask: MarketAsk; take: Take; empty: string }) {
  const pages = usePages((after) => readMarket(after, ask));
  return (
    <>
      {pages.loading}
      {pages.rows && (pages.rows.length > 0 ? <Shelf kind="cards" label={TOOL} plugins={pages.rows} take={take} /> : <Empty>{empty}</Empty>)}
      {pages.failure}
      {pages.more}
    </>
  );
}

function Shelf({ kind, label, plugins, take }: { kind: 'cards' | 'rows' | 'tiles'; label: string; plugins: ListedPlugin[]; take: Take }) {
  const faces = useSharedPictures(plugins.flatMap(({ id, picture }) => (picture ? [{ source: { id, operator: false }, ref: picture }] : [])));
  return (
    <PluginShelf label={label} kind={kind}>
      {plugins.map((plugin) => (
        <PluginCard
          key={plugin.id}
          name={plugin.name}
          line={plugin.line}
          place={plugin.place}
          placeLabel={PLUGIN_PLACE_WORDS[plugin.place]}
          picture={plugin.picture && faces.urls.get(plugin.picture.id)}
          // A use this app does not know is shown as the listing wrote it.
          tags={plugin.uses.length > 0 ? plugin.uses.map((use) => <Tag key={use}>{USE_TAGS[use as ToolUse] ?? use}</Tag>) : <Tag tone="faint">{TOOL_FACTS.none}</Tag>}
          author={plugin.author}
          official={plugin.official ? MARKET.official : undefined}
          stat={<PostStat icon={ACTS.export.icon} label={SHARE.received} count={count(plugin.received)} />}
          when={ago(plugin.publishedAt)}
          act={<TakeAct card share={plugin.id} version={plugin.version} busy={take.opening === plugin.id} onTake={() => void take.listed(plugin)} />}
          onClick={() => navigate({ kind: 'market-plugin', share: plugin.id })}
        />
      ))}
    </PluginShelf>
  );
}
