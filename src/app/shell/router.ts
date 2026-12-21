import { createContext, useContext, useMemo, useSyncExternalStore, type MouseEvent } from 'react';
import { HOSTED } from '../../contracts/installation';
import { selfHost } from '../../runtime/installation';
import { addressOf, HOME, layered, onBoard, parseAddress, type Address, type Back, type Route } from './routes';
import { address, previousIs, subscribe, writeAddress } from './router/history';

// What draws a route reads that one, not the address's: the page held behind a layer's window keeps the route it was
// opened on, and what stays on screen while the chat asked for opens keeps its own (Layout.tsx).
export const ShownRoute = createContext<Route | null>(null);

export function useAddress(): Address {
  const at = useSyncExternalStore(subscribe, address);
  return useMemo(() => parseAddress(at), [at]);
}

export function useRoute(): Route {
  const shown = useContext(ShownRoute);
  const { route } = useAddress();
  return shown ?? route;
}

// A share's arrival only passes (library/ShareArrival): the layer it opens stands over home, not over it.
const target = (route: Route, now: Address) => addressOf({ route, under: layered(route) ? (now.under ?? (now.route.kind === 'share' ? HOME : now.route)) : null });

// replace: write over the entry standing, as 설정's sidebar does walking between its pages.
export function navigate(route: Route, { replace = false } = {}) {
  const now = parseAddress(address());
  const over = layered(route);
  const at = target(route, now);
  // A self-host's 게시판 is hazelle.app's, where release news and questions meet, so every way into it opens there.
  if (selfHost() && onBoard(route)) return void window.open(HOSTED + at, '_blank', 'noopener');
  const current = addressOf(now);
  if (at === current) return;
  writeAddress({ current, at, inLayer: now.under !== null, over, replace, resume: (replace) => navigate(route, { replace }) });
}

// A route as a link (Press's href): a plain click goes in this tab; a middle click or one with a modifier key is the
// browser's, a new tab or window.
export type RouteLink = ReturnType<typeof linkTo>;
export function linkTo(route: Route) {
  return {
    href: target(route, parseAddress(address())),
    onClick: (event: MouseEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigate(route);
    },
  };
}

// What an editor opens from its own list: beside the list it takes the entry's place, as 설정's sidebar does; drilled
// into on a phone it is a step of its own, which back takes back.
export const openPart = (route: Route, beside: boolean) => navigate(route, { replace: beside });

// 설정 or 도구's ×, Esc and shortcut: back to the page under it.
export function closeLayer() {
  const { under } = parseAddress(address());
  if (under) navigate(under);
}

// To the entry just under this one it is the browser's back, so the back after it leaves as it would have and the page
// under keeps its scroll; elsewhere, a link from outside or a reload's, a step of its own.
function goBack(to: Route) {
  const now = parseAddress(address());
  const { route } = now;
  // A feature also opens from 내 구성, and a chat editor leads to its shared counterpart.
  const fromTask = route.kind === 'feature' && to.kind === 'features' && (
    previousIs(target({ kind: 'setup', ...(route.here && { here: true }) }, now)) ||
    (!route.here && previousIs(target({ ...route, here: true }, now)))
  );
  // The list keeps the scope it was opened with, which a page with none of its own goes back to.
  const toList = to.kind === 'settings' && previousIs(target({ kind: 'settings', here: true }, now));
  if (fromTask || toList || previousIs(target(to, now))) history.back();
  else navigate(to);
}

// NavBar's back; none where back is null, since a sidebar beside the screen is the way back.
export const backBar = (back: Back | null) => (back ? { onBack: () => goBack(back.to), backLabel: back.label } : {});
