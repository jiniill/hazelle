import { useState } from 'react';
import { MARKET_PAGE, MARKET_SEARCH, MARKET_SORTS, PLUGIN_PLACES, type MarketAsk, type MarketSort, type PluginPlace } from '../../contracts/plugins';
import { readMarket } from '../../runtime/tools/market';
import { useLoaded, usePages } from '../common/useLoaded';
import { useSettled } from '../common/useSettled';
import { MARKET, noResults, PLUGIN_PLACE_WORDS, searchOf, SPANS, TOOL } from '../common/words';
import { backBar } from '../shell/router';
import type { Back } from '../shell/routes';
import { ChoiceGroup, Empty, NavBar, PlaceMark, Row, Screen, SearchField, Section, Stack, Switch, Tabs } from '../ui';
import { MarketShelf } from './MarketShelf';
import { useTake } from './useTake';

const ALL = 'all';
const PLACE_TABS = [{ value: ALL, label: SPANS.all }, ...PLUGIN_PLACES.map((value) => ({ value, label: PLUGIN_PLACE_WORDS[value], leading: <PlaceMark place={value} size="dot" /> }))];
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
        <Row kind="spread">
          <SearchField label={searchOf(TOOL)} value={typed} onChange={(value) => setTyped(value.slice(0, MARKET_SEARCH))} />
          <Row kind="toolbar">
            <Switch variant="labeled" label={MARKET.plain} checked={plain} onChange={setPlain} />
            <ChoiceGroup label="정렬" options={SORTS} value={sort} onChange={setSort} layout="segmented" />
          </Row>
        </Row>
        {browsing && <Heads take={take} />}
        <Stack gap="group">
          <Tabs label={MARKET.place} items={PLACE_TABS} value={place ?? ALL} onChange={(tab) => setPlace(tab === ALL ? null : (tab as PluginPlace))} />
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
        <MarketShelf kind="rows" label={MARKET.popular} plugins={popular.data.rows} take={take} />
      </Section>
      <Section title={MARKET.fresh}>
        <MarketShelf kind="tiles" label={MARKET.fresh} plugins={fresh.data.rows} take={take} />
      </Section>
    </>
  );
}

function Listed({ ask, take, empty }: { ask: MarketAsk; take: Take; empty: string }) {
  const pages = usePages((after) => readMarket(after, ask));
  return (
    <>
      {pages.loading}
      {pages.rows && (pages.rows.length > 0 ? <MarketShelf kind="list" label={TOOL} plugins={pages.rows} take={take} /> : <Empty>{empty}</Empty>)}
      {pages.failure}
      {pages.more}
    </>
  );
}
