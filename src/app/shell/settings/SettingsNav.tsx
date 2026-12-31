import { GUIDE_INDEX } from '../../../contracts/guide-links';
import { Calculator, FileText, FlaskConical, Hand, Languages, Layers, LayoutTemplate, Lock, MessageSquare, Network, Package, Plug, Puzzle, ShieldCheck, Sparkles, SunMoon, User, Volume2, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { litIn } from '../../common/search';
import { useSearch } from '../../common/useSearch';
import { FEATURE_ICONS } from '../../common/featureIcons';
import { FEATURE_NAMES, CHAT_DETAILS, CHAT_HOME, CLOSE_SETTINGS, PAGES, SETTINGS, TOOL_PAGES, TOOLS, SEARCH_RESULTS, searchOf } from '../../common/words';
import { presetOf } from '../../common/reading';
import { useDisplay } from '../../display';
import { FEATURES, type Feature } from '../../../model/features';
import { useSettingsScope } from '../../settings/SettingsScope';
import { taskState } from '../../common/taskState';
import { useAccount, useConnections, useModulesAndPlugins, usePersonas, useProfiles, usePrompts, useSession, useSettings } from '../../session';
import { Empty, FoundRow, Icon, LayerSidebar, List, ListItem, NavBar, NavGroup, NavRow, Screen, seekRow, THEMES } from '../../ui';
import { failingOf, failsAt } from '../../settings/setup';
import { navigate, useRoute } from '../router';
import type { Route, SettingsPage } from '../routes';
import { hitKey, hitsOf, hitTexts, subpages, titleOf, type Hit } from './terms';

// holds: the pages a place lists in its own body, beside the one picked, instead of in the sidebar.
type Place = { page: SettingsPage; label: string; icon: LucideIcon; route: Route; holds?: Place[] };
// The chat settings home leads the list without a group heading.
type Group = { title?: string; places: Place[] };

// List built pages only; group headings cannot repeat child labels. A connection comes before the models it adds.
const AI: Group = {
  title: 'AI 관리',
  places: [
    { page: 'connections', label: PAGES.connections, icon: Plug, route: { kind: 'connections' } },
    { page: 'models', label: PAGES.models, icon: Layers, route: { kind: 'models' } },
  ],
};
// The home and its detail pages share one scope and sidebar row.
export const settingsEntry = (here?: true): Route => ({ kind: 'features', ...(here && { here }) });

const doing = (features: readonly Feature[], scope: { here?: true }): Place => ({
  page: 'features',
  label: CHAT_HOME,
  icon: MessageSquare,
  route: settingsEntry(scope.here),
  holds: [
    { page: 'chat', label: CHAT_DETAILS, icon: Sparkles, route: { kind: 'chat-settings', ...scope } },
    ...features.map((feature) => ({ page: feature, label: FEATURE_NAMES[feature], icon: FEATURE_ICONS[feature], route: { kind: 'feature', feature, ...scope } as const })),
  ],
});
// What the person has, which the features use.
const HAVE: Group = {
  title: '보관함',
  places: [
    { page: 'prompts', label: PAGES.prompts, icon: FileText, route: { kind: 'prompts', place: null, sort: null } },
    { page: 'personas', label: PAGES.personas, icon: User, route: { kind: 'personas', place: null } },
    { page: 'modules', label: PAGES.modules, icon: Package, route: { kind: 'modules', place: null } },
    { page: 'plugins', label: PAGES.plugins, icon: Puzzle, route: { kind: 'plugins' } },
  ],
};
const APPEARANCE: Place = {
  page: 'display', label: PAGES.display, icon: SunMoon, route: { kind: 'display' },
  holds: [{ page: 'theme', label: PAGES.theme, icon: LayoutTemplate, route: { kind: 'theme' } }],
};
const INTERACTION: Place = {
  page: 'controls', label: PAGES.controls, icon: Hand, route: { kind: 'controls' },
  holds: [{ page: 'sounds', label: PAGES.sounds, icon: Volume2, route: { kind: 'sounds' } }],
};
const OTHER: Place[] = [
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

function useSettingsNav() {
  const { admin, guest } = useAccount();
  const connections = useConnections();
  const { overview, available, scope } = useSettingsScope();
  const failing = failingOf(overview, available);
  const groups: Group[] = [
    { places: [doing(available, scope), APPEARANCE, INTERACTION] },
    { ...AI, places: [...AI.places, { page: 'setup', label: PAGES.setup, icon: Network, route: { kind: 'setup', ...scope } }] },
    { title: '기타', places: [...OTHER, ...(admin ? [ADMIN] : [])] },
    HAVE, TOOLBOX,
  ];
  const holds = useHolds(connections);
  const subs = subpages(useSettings(), useProfiles(), connections, !guest);
  return { groups, holds, fails: (place: Place) => failsAt(failing, place), search: useSettingsSearch(groups.flatMap(({ places }) => places), holds, subs) };
}

// What each page holds, at its row's end in the sidebar and the phone list.
function useHolds(connections: ReturnType<typeof useConnections>): Record<SettingsPage, string | undefined> {
  const { overview } = useSettingsScope();
  const prompts = usePrompts();
  const personas = usePersonas();
  const { modules, plugins } = useModulesAndPlugins();
  const { username } = useSession();
  const { reading, display, presets } = useDisplay();
  return {
    setup: undefined,
    models: `${connections.reduce((sum, connection) => sum + connection.value.starred.length, 0)}개`,
    connections: `${connections.length}개`,
    features: undefined,
    chat: undefined,
    ...Object.fromEntries(FEATURES.map((feature) => [feature, taskState(overview, feature).label])) as Record<Feature, string>,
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
function useSettingsSearch(places: Place[], holds: ReturnType<typeof useHolds>, subs: ReturnType<typeof subpages>) {
  const query = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const route = useRoute();
  const focus = route.kind === 'settings' && route.search;
  useEffect(() => { if (focus) ref.current?.focus(); }, [focus]);
  const hits = hitsOf(places, subs);
  const open = (hit: Hit<Place>) => {
    query[1]('');
    if (hit.to.kind === 'guide') return void window.open(GUIDE_INDEX.path, '_blank', 'noopener');
    navigate(hit.to);
    if (hit.seek) seekRow(hit.seek);
  };
  return { ...useSearch(hits, searchOf(SETTINGS), hitTexts, { query, ref, onEnter: open }), open, holds };
}

// Each hit as where it stands, the words typed lit in the label they were found in.
function Hits({ search }: { search: ReturnType<typeof useSettingsSearch> }) {
  return (
    <List label={`${SETTINGS} ${SEARCH_RESULTS}`}>
      {search.found.map((hit) => (
        <FoundRow key={hitKey(hit)} face={<Icon icon={hit.place.icon} size="sm" />} path={[...hit.where, litIn(hit.term, search.words)]} snippet={null} note={hit.to.kind === 'feature' ? search.holds[hit.to.feature] : undefined} onClick={() => search.open(hit)} />
      ))}
    </List>
  );
}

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
                label={titleOf(place)}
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
    <Screen top={<NavBar title={SETTINGS} close backLabel={CLOSE_SETTINGS} onBack={onClose} />}>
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
                <ListItem key={place.page} title={titleOf(place)} note={holds[place.page]} error={fails(place)} onClick={() => navigate(place.route)} />
              ))}
            </List>
          </NavGroup>
        ))
      )}
    </Screen>
  );
}
