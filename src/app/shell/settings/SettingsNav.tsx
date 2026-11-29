import { Calculator, FileText, FlaskConical, Hand, Languages, Layers, LayoutTemplate, Lock, MessageSquare, Network, Package, Plug, Puzzle, ShieldCheck, Sparkles, SunMoon, User, Volume2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { litIn } from '../../common/search';
import { useSearch } from '../../common/useSearch';
import { FEATURE_ICONS } from '../../common/featureIcons';
import { FEATURE_NAMES, FEATURES_TITLE, onOff, PAGES, SETTINGS, TOOL_PAGES, TOOLS, LAB, SEARCH_RESULTS, searchOf } from '../../common/words';
import { presetOf } from '../../common/reading';
import { useDisplay } from '../../display';
import { FEATURE_LABS, FEATURES, type Feature } from '../../../model/features';
import { availableFeatures, sharedFeatures } from '../../../runtime/tasks/features';
import { overviewOf } from '../../../runtime/tasks/overview';
import { useAccount, useCaptured, useConnections, useModulesAndPlugins, usePersonas, useProfiles, usePrompts, useSession, useSettings, useStore } from '../../session';
import { Empty, FoundRow, Icon, LayerSidebar, List, ListItem, NavBar, NavGroup, NavRow, Screen, seekRow, THEMES } from '../../ui';
import { failingOf, failsAt } from '../../settings/setup';
import { backBar, navigate, useRoute } from '../router';
import { settingsPage, type Back, type Route, type SettingsPage } from '../routes';
import { hitsOf, hitTexts, subpages, type Hit } from './terms';

// holds: the pages a place lists in its own body, beside the one picked, instead of in the sidebar.
type Place = { page: SettingsPage; label: string; icon: LucideIcon; route: Route; holds?: Place[] };
// Untitled: the places that stand apart from every set, 내 구성 and 기능 at the top, each drawing the whole.
type Group = { title?: string; places: Place[] };

const SETUP: Place = { page: 'setup', label: PAGES.setup, icon: Network, route: { kind: 'setup' } };
// List built pages only; group headings cannot repeat child labels. A connection comes before the models it adds.
const AI: Group = {
  title: 'AI 엔진',
  places: [
    { page: 'connections', label: PAGES.connections, icon: Plug, route: { kind: 'connections' } },
    { page: 'models', label: PAGES.models, icon: Layers, route: { kind: 'models' } },
  ],
};
// What the person has the app do: 대화, then each feature 실험실 leaves on. One row, so the sidebar does not grow by a
// row with every feature; its body lists them.
const doing = (features: readonly Feature[]): Place => ({
  page: 'features',
  label: FEATURES_TITLE,
  icon: Sparkles,
  route: { kind: 'features' },
  holds: [
    { page: 'chat', label: PAGES.chat, icon: MessageSquare, route: { kind: 'chat-settings' } },
    ...features.map((feature) => ({ page: feature, label: FEATURE_NAMES[feature], icon: FEATURE_ICONS[feature], route: { kind: 'feature', feature } as const })),
  ],
});
// What the person has, which the features use.
const HAVE: Group = {
  title: '구성 요소',
  places: [
    { page: 'prompts', label: PAGES.prompts, icon: FileText, route: { kind: 'prompts', place: null, sort: null } },
    { page: 'personas', label: PAGES.personas, icon: User, route: { kind: 'personas', place: null } },
    { page: 'modules', label: PAGES.modules, icon: Package, route: { kind: 'modules', place: null } },
    { page: 'plugins', label: PAGES.plugins, icon: Puzzle, route: { kind: 'plugins' } },
  ],
};
const APP: Place[] = [
  { page: 'theme', label: PAGES.theme, icon: LayoutTemplate, route: { kind: 'theme' } },
  { page: 'display', label: PAGES.display, icon: SunMoon, route: { kind: 'display' } },
  { page: 'controls', label: PAGES.controls, icon: Hand, route: { kind: 'controls' } },
  { page: 'sounds', label: PAGES.sounds, icon: Volume2, route: { kind: 'sounds' } },
  { page: 'labs', label: PAGES.labs, icon: FlaskConical, route: { kind: 'labs' } },
  { page: 'account', label: PAGES.account, icon: Lock, route: { kind: 'account', section: null } },
];
const ADMIN: Place = { page: 'admin', label: PAGES.admin, icon: ShieldCheck, route: { kind: 'admin' } };
// What works apart from every chat. Only built tools are listed.
const TOOLBOX: Group = {
  title: TOOLS,
  places: [
    { page: 'translator', label: TOOL_PAGES.translator, icon: Languages, route: { kind: 'translator' } },
    { page: 'speaker', label: TOOL_PAGES.speaker, icon: FEATURE_ICONS.speech, route: { kind: 'speaker' } },
    { page: 'calculator', label: TOOL_PAGES.calculator, icon: Calculator, route: { kind: 'calculator' } },
  ],
};

// 기능 and, of 대화 and the features that are on in 공용, why each that cannot run now cannot, marked in its row.
function useFeatures() {
  const available = availableFeatures(useSettings());
  const failing: Partial<Record<SettingsPage, string>> = failingOf(
    useCaptured((store) => overviewOf(store, null), []),
    available,
  );
  return { features: doing(available), fails: (place: Place) => failsAt(failing, place) };
}

// Whether chats use each feature, at its row's end.
function useFeatureStates(): Record<Feature, string> {
  const store = useStore();
  // Subscribed for sharedFeatures, which reads the settings from the store.
  useSettings();
  const used = sharedFeatures(store);
  return Object.fromEntries(FEATURES.map((feature) => [feature, [FEATURE_LABS[feature] && LAB, onOff(used[feature])].filter(Boolean).join(' · ')])) as Record<Feature, string>;
}

function useSettingsNav() {
  const { admin } = useAccount();
  const { features, fails } = useFeatures();
  const groups: Group[] = [{ places: [SETUP, features] }, AI, HAVE, { title: '앱', places: admin ? [...APP, ADMIN] : APP }, TOOLBOX];
  return { groups, holds: useHolds(), fails, search: useSettingsSearch(groups.flatMap(({ places }) => places)) };
}

// What each page holds, at its row's end in the sidebar and the phone list.
function useHolds(): Record<SettingsPage, string | undefined> {
  const prompts = usePrompts();
  const personas = usePersonas();
  const { modules, plugins } = useModulesAndPlugins();
  const connections = useConnections();
  const { username } = useSession();
  const { reading, display, presets } = useDisplay();
  return {
    setup: undefined,
    models: `${connections.reduce((sum, connection) => sum + connection.value.starred.length, 0)}개`,
    connections: `${connections.length}개`,
    features: undefined,
    chat: undefined,
    ...useFeatureStates(),
    prompts: `${prompts.length}개`,
    personas: `${personas.length}개`,
    modules: `${modules.length}개`,
    plugins: `${plugins.length}개`,
    theme: THEMES[display.theme].name,
    display: presetOf(presets, reading, display)?.name,
    controls: undefined,
    sounds: undefined,
    labs: undefined,
    account: username,
    admin: undefined,
    translator: undefined,
    speaker: undefined,
    calculator: undefined,
  };
}

// 설정 검색: a page by its label, or by a title or label shown on it; a hit opens the page at that row and clears the words.
function useSettingsSearch(places: Place[]) {
  const query = useState('');
  const hits = hitsOf(places, subpages(useSettings(), useProfiles()));
  const open = (hit: Hit<Place>) => {
    query[1]('');
    navigate(hit.to);
    if (hit.seek) seekRow(hit.seek);
  };
  return { ...useSearch(hits, searchOf(SETTINGS), hitTexts, { query, onEnter: open }), open };
}

// Each hit as where it stands, the words typed lit in the label they were found in.
function Hits({ search }: { search: ReturnType<typeof useSettingsSearch> }) {
  return (
    <List label={`${SETTINGS} ${SEARCH_RESULTS}`}>
      {search.found.map((hit) => (
        <FoundRow key={`${hit.where}/${hit.term}`} face={<Icon icon={hit.place.icon} size="sm" />} path={[...hit.where, litIn(hit.term, search.words)]} snippet={null} onClick={() => search.open(hit)} />
      ))}
    </List>
  );
}

// Where the library's 설정 lands: 모델 where the sidebar lists them all (design §2), the list on phones.
export const settingsEntry = (wide: boolean): Route => (wide ? { kind: 'models' } : { kind: 'settings' });

export function SettingsSidebar({ current, onClose }: { current: SettingsPage | 'list'; onClose: () => void }) {
  const { groups, holds, fails, search } = useSettingsNav();
  return (
    <LayerSidebar title={SETTINGS} onClose={onClose} search={search.field} seek={search.words ? undefined : current}>
      {search.words ? (
        search.none ? (
          <Empty variant="side">{search.none}</Empty>
        ) : (
          <Hits search={search} />
        )
      ) : (
        groups.map(({ title, places }) => (
          <NavGroup key={title ?? places[0]!.page} title={title}>
            {places.map((place) => (
              <NavRow
                key={place.page}
                icon={place.icon}
                label={place.label}
                note={holds[place.page]}
                error={fails(place)}
                current={place.page === current || place.holds?.some(({ page }) => page === current)}
                onClick={() => navigate(place.route, { replace: true })}
              />
            ))}
          </NavGroup>
        ))
      )}
    </LayerSidebar>
  );
}

export function SettingsList({ onClose }: { onClose: () => void }) {
  const { groups, holds, fails, search } = useSettingsNav();
  return (
    <Screen top={<NavBar title={SETTINGS} close backLabel={`${SETTINGS} 닫기`} onBack={onClose} />}>
      {search.field}
      {search.words ? (
        search.none ? (
          <Empty variant="section">{search.none}</Empty>
        ) : (
          <Hits search={search} />
        )
      ) : (
        groups.map(({ title, places }) => (
          <NavGroup key={title ?? places[0]!.page} title={title}>
            <List places label={title ?? SETTINGS}>
              {places.map((place) => (
                <ListItem key={place.page} title={place.label} note={holds[place.page]} error={fails(place)} onClick={() => navigate(place.route)} />
              ))}
            </List>
          </NavGroup>
        ))
      )}
    </Screen>
  );
}

// 기능's own list: 대화 and each feature with its state, the one open beside it marked. Its state only: which model a
// feature runs on is 내 구성's to draw. Beside a page it is walked as the sidebar is, leaving no step behind; alone, on
// a phone, a row is a step in.
export function FeaturesList({ back }: { back: Back | null }) {
  const { features, fails } = useFeatures();
  const states: Partial<Record<SettingsPage, string>> = useFeatureStates();
  const current = settingsPage(useRoute());
  return (
    <Screen width="page" top={<NavBar title={features.label} {...backBar(back)} />}>
      <List places label={features.label}>
        {features.holds!.map((place) => (
          <ListItem
            key={place.page}
            leading={<Icon icon={place.icon} size="sm" />}
            title={place.label}
            note={states[place.page]}
            error={fails(place)}
            current={place.page === current}
            onClick={() => navigate(place.route, { replace: current !== 'features' })}
          />
        ))}
      </List>
    </Screen>
  );
}
