import { ChevronLeft, type LucideIcon } from 'lucide-react';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { ChangeSignal } from '../../../change-signal';
import { Item } from '../collections/Item';
import { RowControl } from '../collections/RowControl';
import { ButtonSlot } from '../controls/Button';
import { LiveMark } from '../feedback/LiveMark';
import { CheckMark, Icon } from '../foundation/Icon';
import { faceStyle, type FontId } from '../foundation/fonts';
import { isComposing } from '../foundation/keys';
import { useLeaves } from '../foundation/leave';
import { hasFinePointer } from '../foundation/media';
import { Tag } from '../foundation/Tag';
import { anchorTo, keepOnScreen, lift, menuEdge, openingField, restBox, useLayer } from './layers';
import styles from './Menu.module.css';

export type MenuOpener = { ref: RefObject<HTMLButtonElement | null>; popup: 'menu' | 'dialog'; expanded: boolean; onClick: () => void };

// at: where a right-click opened it (MoreMenu's slot), instead of beside its button.
type State = { open: boolean; from: HTMLElement | null; afterPick?: () => void; at?: { x: number; y: number } };
const CLOSED: State = { open: false, from: null };

export type MenuHandle = { read: () => State; subscribe: (listener: () => void) => () => void; set: (state: State) => void };

function menuHandle(): MenuHandle {
  let state = CLOSED;
  const changes = new ChangeSignal();
  return {
    read: () => state,
    subscribe: changes.subscribe,
    set: (next) => {
      state = next;
      changes.notify();
    },
  };
}

export function useMenuHandle() {
  return useState(menuHandle)[0];
}

export function useMenuOpener(handle: MenuHandle, afterPick?: () => void): MenuOpener {
  const ref = useRef<HTMLButtonElement>(null);
  const { open } = useSyncExternalStore(handle.subscribe, handle.read);
  return { ref, popup: 'menu', expanded: open, onClick: () => handle.set(handle.read().open ? CLOSED : { open: true, from: ref.current, afterPick }) };
}

type Props = {
  label: string;
  trigger: (opener: MenuOpener) => ReactNode;
  // start and end open toward the roomier half of the screen; a fixed direction can squeeze a menu under a header or composer.
  place?: 'below-start' | 'below-end' | 'above-start' | 'above-end' | 'start' | 'end';
  size?: 'md' | 'lg' | 'form';
  // dialog: a small form opened and closed like a menu, such as the chat's 작가의 노트; useMenuClose closes it.
  kind?: 'menu' | 'dialog';
  handle?: MenuHandle;
  children: ReactNode;
};

const CloseMenu = createContext(() => {});

// Only one menu branch stays open: preserve ancestors, close unrelated menus.
// Keyboard can reach another trigger while the current menu is open.
let shown: (() => void)[] = [];
const Holders = createContext<readonly (() => void)[]>([]);

export function Menu({ label, trigger, place = 'below-start', size = 'md', kind = 'menu', handle, children }: Props) {
  const own = useMenuHandle();
  const menu = handle ?? own;
  const { open, from, at } = useSyncExternalStore(menu.subscribe, menu.read);
  const opener = useMenuOpener(menu);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const leaving = useLeaves(panel);

  const close = (refocus: boolean) => {
    menu.set(CLOSED);
    if (refocus) (from?.isConnected ? from : opener.ref.current)?.focus();
  };
  // A press on the button that opened it is not outside, so that button closes it again like the menu's own does.
  useLayer(open, { outside: (target) => !anchor.current?.contains(target) && !panel.current?.contains(target) && !from?.contains(target), close, takesBack: true });

  // A menu that is not on the page is closed, so no button elsewhere shows it open.
  useEffect(() => () => menu.set(CLOSED), [menu]);

  // The one picked is in view whatever took the focus, so a long list opens on what it is set to.
  useEffect(() => {
    if (!open || !panel.current) return;
    firstStop(panel.current, kind, hasFinePointer())?.focus();
    panel.current.querySelector(PICKED)?.scrollIntoView({ block: 'nearest' });
  }, [open, kind]);

  const holders = useContext(Holders);
  const hide = useMemo(() => () => menu.set(CLOSED), [menu]);
  const held = useMemo(() => [...holders, hide], [holders, hide]);
  // Before paint, so two menus never stand open at once; the one closed may still be leaving.
  useLayoutEffect(() => {
    if (!open) return;
    for (const other of shown.filter((each) => !holders.includes(each))) other();
    shown = [...shown, hide];
    return () => {
      shown = shown.filter((each) => each !== hide);
    };
  }, [open, holders, hide]);

  const [upward, setUpward] = useState(false);
  const flips = place === 'start' || place === 'end';
  useLayoutEffect(() => {
    if (open && flips) {
      const { top, bottom } = anchor.current!.getBoundingClientRect();
      setUpward(top + bottom > window.innerHeight);
    }
  }, [open, flips]);
  const side = flips ? (`${upward ? 'above' : 'below'}-${place}` as const) : place;

  // Lifted, so no dialog, panel or card it was opened in clips it. Beside its button it follows the button as what holds
  // it scrolls; a menu taller than the room on its side scrolls within that room instead of running off the screen.
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    lift(element);
    if (at) {
      placeAt(element, at);
      keepOnScreen(element);
      return;
    }
    const stand = () => {
      anchorTo(element, anchor.current!.getBoundingClientRect());
      keepOnScreen(element);
      const box = restBox(element);
      const edge = menuEdge(element);
      element.style.setProperty('--room', `${side.startsWith('above') ? box.bottom - edge : window.innerHeight - box.top - edge}px`);
    };
    stand();
    const follow = (event: Event) => {
      if (!element.contains(event.target as Node)) stand();
    };
    window.addEventListener('scroll', follow, { capture: true, passive: true });
    window.addEventListener('resize', stand);
    return () => {
      window.removeEventListener('scroll', follow, { capture: true });
      window.removeEventListener('resize', stand);
    };
  }, [open, side, at]);

  const body = (
    <div
      ref={leaving}
      popover="manual"
      className={`${styles.menu} ${at ? styles.point : styles[side]} ${styles[size]} ${kind === 'dialog' ? styles.dialog : styles.rows}`}
      role={kind}
      aria-label={label}
      onKeyDown={kind === 'menu' ? (event) => moveByKey(panel.current!, event) : undefined}
    >
      <Holders.Provider value={held}>
        <CloseMenu.Provider value={() => close(true)}>
          <ButtonSlot value={null}>{children}</ButtonSlot>
        </CloseMenu.Provider>
      </Holders.Provider>
    </div>
  );
  return (
    <div className={styles.anchor} ref={anchor}>
      {trigger({ ...opener, popup: kind })}
      {open && body}
    </div>
  );
}

// The one picked among a menu's radios; a menu of several ticks has no one row to open on.
const PICKED = '[role="menuitemradio"][aria-checked="true"]:not(:disabled)';

// Rows open on the search over them, so what is typed filters them, else on the one picked, as a select does; a form
// opens where it is read from, on its first control of any kind.
export function firstStop(panel: ParentNode, kind: 'menu' | 'dialog', fine: boolean) {
  const find = (selector: string) => panel.querySelector<HTMLElement>(selector);
  return kind === 'menu' ? (find(openingField(fine)) ?? find(PICKED) ?? find('button')) : find(`${openingField(fine)}, [role^="menuitem"], button`);
}

// ↑ ↓ step through this menu's own items, round its ends, and Home End go to them; a menu inside it steps its own
// first. A field in it keeps these keys for its caret, but a search, whose one line has no use for ↑ ↓, gives those two
// to the rows it filters.
export function moveByKey(panel: HTMLElement, event: KeyboardEvent) {
  const steps = event.key === 'ArrowDown' || event.key === 'ArrowUp';
  if (event.defaultPrevented || isComposing(event.nativeEvent) || (event.target as Element).matches(steps ? 'input:not([type="search"]), textarea' : 'input, textarea')) return;
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    const target = event.target as HTMLElement;
    const button = target.closest('[role="group"]')?.querySelector<HTMLElement>(':scope > [role="menuitem"][aria-expanded]');
    if (!button || button.closest('[role="menu"]') !== panel) return;
    const expand = event.key === 'ArrowRight';
    if (expand && target !== button) return;
    if (expand === (button.ariaExpanded === 'true')) return;
    event.preventDefault();
    button.focus();
    button.click();
    return;
  }
  const items = [...panel.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')].filter((item) => item.closest('[role="menu"]') === panel);
  // -1 while the focus is on none of them, such as on MenuBack or in a search among them: it then steps from where it
  // stands, to the first item after it or the last before it.
  const at = items.indexOf(document.activeElement as HTMLElement);
  const after = at === -1 ? items.filter((item) => (event.target as Node).compareDocumentPosition(item) & Node.DOCUMENT_POSITION_PRECEDING).length : at + 1;
  const before = at === -1 ? after - 1 : at - 1;
  const count = items.length;
  const next = count === 0 ? undefined : ({ Home: 0, End: count - 1, ArrowDown: after % count, ArrowUp: (before + count) % count } as Record<string, number>)[event.key];
  if (next === undefined) return;
  event.preventDefault();
  items[next]!.focus();
}

// Drops from the pointer, or rises to it where the room below is shorter than the menu and than the room above.
function placeAt(panel: HTMLElement, at: { x: number; y: number }) {
  const edge = menuEdge(panel);
  const below = window.innerHeight - edge - at.y;
  const above = at.y - edge;
  const upward = panel.offsetHeight > below && above > below;
  panel.style.setProperty('--room', `${upward ? above : below}px`);
  panel.style.setProperty('--point-left', `${at.x}px`);
  panel.style.setProperty('--point-top', `${upward ? at.y - panel.offsetHeight : at.y}px`);
}

type ItemProps = {
  label: string;
  description?: string;
  // face: the label drawn in that font.
  face?: FontId;
  icon?: LucideIcon;
  avatar?: ReactNode;
  tag?: ReactNode;
  // Chips under the label, in description's place, such as what a provider says of a voice.
  tags?: readonly string[];
  // The live mark beside the label, while what the row names sounds (a voice's 미리 듣기).
  sound?: boolean;
  // Before the row, outside its button: a control of its own that acts on what the row names without picking it.
  control?: ReactNode;
  checked?: boolean;
  multiple?: boolean;
  tone?: 'plain' | 'muted' | 'warn';
  disabled?: boolean;
  onClick: () => void;
};

// The menu closes before onClick runs, so a dialog it opens takes the button that opened the menu as the place to
// give the focus back to.
export function MenuItem({ label, description, face, icon, avatar, tag, tags, sound = false, control, checked, multiple, tone, disabled, onClick }: ItemProps) {
  const close = useContext(CloseMenu);
  const named = face === undefined ? label : <span className={styles.face} style={faceStyle(face)}>{label}</span>;
  return (
    <RowControl control={control} lead>
      <Item
        density="compact"
        scheme="list"
        role={checked === undefined ? 'menuitem' : multiple ? 'menuitemcheckbox' : 'menuitemradio'}
        checked={checked}
        tone={tone}
        disabled={disabled}
        leading={avatar ?? (icon && <Icon icon={icon} size="sm" />)}
        title={
          sound ? (
            <span className={styles.sounding}>
              {named}
              <LiveMark />
            </span>
          ) : (
            named
          )
        }
        meta={tag}
        preview={
          tags?.length ? (
            <span className={styles.tags}>
              {tags.map((each) => (
                <Tag key={each}>{each}</Tag>
              ))}
            </span>
          ) : (
            description
          )
        }
        trailing={checked && <CheckMark />}
        onClick={() => {
          close();
          onClick();
        }}
      />
    </RowControl>
  );
}

export function MenuGroup({ label, children }: { label: string; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (expanded) group.current!.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')?.focus();
  }, [expanded]);

  return (
    <div role="group" aria-label={label}>
      <Item role="menuitem" density="compact" scheme="list" title={label} expanded={expanded} onClick={() => setExpanded(!expanded)} />
      {expanded && <div ref={group} className={styles.group}>{children}</div>}
    </div>
  );
}

export const useMenuClose = () => useContext(CloseMenu);

// Above a form that replaced the panel's list: quieter than the form's own title, and on its line. It takes the focus,
// the button that opened the form being gone.
export function MenuBack({ label, onClick }: { label: string; onClick: () => void }) {
  const self = useRef<HTMLButtonElement>(null);
  useEffect(() => self.current?.focus(), []);
  return (
    <button ref={self} type="button" className={styles.back} onClick={onClick}>
      <Icon icon={ChevronLeft} size="sm" />
      {label}
    </button>
  );
}

export function MenuHeading({ children }: { children: ReactNode }) {
  return <span className={styles.heading}>{children}</span>;
}
