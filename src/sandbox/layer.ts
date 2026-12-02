// A Risu plugin's root document as a layer of its own, inside its frame (design §6.10). The app lays the frame over
// the chat and takes nothing from it but where its boxes are and that a pointer missed them. The chat's screen is in
// that document too, as a copy of its rows that is read and watched, never written.

import { nodeSelector } from '../tool-api/layer-node';

type Box = Hazelle.LayerBox;
type Listed<T> = (items: T[]) => unknown;
type Trimmed = Record<string, string | number | boolean>;
const NODE = Symbol('node');
export type ScreenRow = { index: number; id: string; html: string; text: string };
type Safe = { [NODE]: Element; querySelector(selector: string): Promise<unknown>; querySelectorAll(selector: string): Promise<unknown> } & Record<string, (...args: never[]) => Promise<unknown>>;

const REFUSED = new Set(['script', 'iframe', 'frame', 'object', 'embed', 'link', 'meta', 'base']);
// What Risu hands a listener: where and which key, never what was under it.
const trimmed = (event: Event): Trimmed => {
  if (event instanceof MouseEvent) return { type: event.type, clientX: event.clientX, clientY: event.clientY, button: event.button, buttons: event.buttons, altKey: event.altKey, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, metaKey: event.metaKey };
  if (event instanceof KeyboardEvent) return { type: event.type, key: event.key, code: event.code, repeat: event.repeat, altKey: event.altKey, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, metaKey: event.metaKey };
  return { type: event.type };
};

const within = (a: Box, b: Box) => b[0] <= a[0] && b[1] <= a[1] && b[2] >= a[2] && b[3] >= a[3];
const outer = (boxes: Box[]) => boxes.filter((box, at) => !boxes.some((other, index) => index !== at && within(box, other) && (index < at || !within(other, box))));
// The layer's region from every box found: a box inside another of its kind is that other's, and one that only shows
// inside one that takes input is taken with it.
export function regionOf(takes: Box[], shows: Box[]) {
  const taken = outer(takes);
  return { takes: taken, shows: outer(shows).filter((box) => !taken.some((other) => within(box, other))) };
}

// The frame's words of the pointers on nothing of its own, each with whether it is a mouse and whether it is on a box
// that takes input. A pointer there is the app's, which hears of it only from here: the frame is one surface to the
// browser, and what a box that only shows lets through would end at the frame.
export function misses(say: (what: Hazelle.LayerMiss) => void) {
  let touching = false;
  let off = false;
  return {
    pressed(mouse: boolean, ours: boolean) {
      if (mouse || ours) return;
      touching = true;
      say('down');
    },
    lifted() {
      if (!touching) return;
      touching = false;
      say('up');
    },
    moved(mouse: boolean, ours: boolean) {
      if (!mouse) return;
      if (!ours && !off) say('over');
      off = !ours;
    },
    // Laid anew, a mouse that stays off its boxes is said again.
    laid() { off = false; },
  };
}

// The app's colours as custom properties of an element (--hazelle-page … --hazelle-warn), which what is under it reads.
export const wear = (element: HTMLElement, colors: Hazelle.Colors) => {
  for (const [name, color] of Object.entries(colors)) element.style.setProperty(`--hazelle-${name.replace(/[A-Z]/g, (upper) => `-${upper.toLowerCase()}`)}`, color);
};
// How far the dock of Risu's chat panels keeps from the sides of the chat's screen and from its composer, and how often
// it is laid there anew: the app tells the layer nothing of a composer that moved (folded, a line longer, a side panel
// opened), and a dock left behind lies over what is typed.
const DOCK_SIDE = 16;
// What Risu names a row's box by (x-hashed), which a plugin reads to tell a row drawn anew: its hashCode.
function hashed(text: string) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  return hash || 1;
}
const DOCK_GAP = 8;
const DOCK_EVERY = 250;

// gap: told the member of Risu's SafeElement a node of the chat's screen lacks when a plugin reaches for it, or has and
// refuses for what it was asked (risu.ts). placed: where the app draws that screen (Hazelle.Frame place, of the open
// chat); composer: where it draws that chat's composer.
export function pageLayer(list: Listed<unknown>, report: (takes: Box[], shows: Box[]) => void, missed: (what: Hazelle.LayerMiss) => void, gap: (member: string) => void, placed: (row?: string | null, node?: Hazelle.LayerNode) => Promise<Box | null>, composer: () => Promise<Box | null>) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;display:none';
  const root = host.attachShadow({ mode: 'closed' });
  // What a plugin finds as html and body. It takes no input itself; what is put on it does, unless it says otherwise.
  const body = document.createElement('div');
  body.className = 'hazelle-layer-body';
  // What it finds as head, where plugins put the sheets of their own boxes: they style this layer and nothing else.
  const head = document.createElement('div');
  head.hidden = true;
  const base = document.createElement('style');
  base.textContent = '.hazelle-layer-body{position:fixed;inset:0;pointer-events:none}.hazelle-layer-body>*{pointer-events:auto}'
    + '.hazelle-layer-body>.hazelle-layer-dock{position:fixed;display:flex;flex-direction:column;gap:8px;max-height:40%;overflow:auto;pointer-events:none}'
    + '.hazelle-layer-dock>section{pointer-events:auto;box-sizing:border-box;padding:12px;border:1px solid var(--hazelle-line);border-radius:6px;background:var(--hazelle-surface);color:var(--hazelle-text)}';
  root.append(base, head, body);
  const mode = document.createElement('style');
  mode.textContent = 'html[data-hazelle-layer]>body{display:none!important}html[data-hazelle-layer]{background:transparent!important}';
  document.head.append(mode);
  document.documentElement.append(host);
  let on = false;

  const listeners = new Map<string, { target: EventTarget; type: string; run: EventListener; options?: boolean | AddEventListenerOptions }>();
  const wraps = new WeakMap<Element, Safe>();
  const safe = (node: Element | null | undefined): Safe | null => {
    if (!node) return null;
    let wrapped = wraps.get(node);
    if (!wrapped) wraps.set(node, wrapped = node.ownerDocument === mirror ? seen(node as HTMLElement) : wrap(node as HTMLElement));
    return wrapped;
  };
  const all = (nodes: Iterable<Element>) => list([...nodes].map(safe));
  const own = (name: string) => { if (!name.startsWith('x-')) throw new Error("Can only set attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods."); };
  const listen = (target: EventTarget, type: string, listener: (event: Trimmed) => void, options?: boolean | AddEventListenerOptions) => {
    const id = crypto.randomUUID();
    const run: EventListener = (event) => listener(trimmed(event));
    listeners.set(id, { target, type, run, options });
    target.addEventListener(type, run, options);
    return id;
  };
  const unlisten = (id: string) => {
    const held = listeners.get(id);
    if (!held) return;
    held.target.removeEventListener(held.type, held.run, held.options);
    listeners.delete(id);
  };
  const find = (scope: ParentNode, selector: string) => {
    const whole = scope === root ? selector.trim().toLowerCase() : '';
    return whole === 'head' ? head : whole === 'html' || whole === 'body' ? body : scope.querySelector(selector);
  };

  const wrap = (element: HTMLElement, scope: ParentNode = element): Safe => ({
    [NODE]: element,
    appendChild: async (child: Safe) => { element.appendChild(child[NODE]); },
    removeChild: async (child: Safe) => { element.removeChild(child[NODE]); },
    replaceChild: async (next: Safe, old: Safe) => { element.replaceChild(next[NODE], old[NODE]); },
    replaceWith: async (next: Safe) => { element.replaceWith(next[NODE]); },
    cloneNode: async (deep = false) => safe(element.cloneNode(deep) as Element),
    prepend: async (child: Safe) => { element.prepend(child[NODE]); },
    remove: async () => { if (element !== body) element.remove(); },
    innerText: async () => element.innerText,
    textContent: async () => element.textContent,
    setTextContent: async (value: string) => { element.textContent = value; },
    setInnerText: async (value: string) => { element.innerText = value; },
    setAttribute: async (name: string, value: string) => { own(name); element.setAttribute(name, value); },
    getAttribute: async (name: string) => { own(name); return element.getAttribute(name); },
    setStyle: async (property: string, value: string) => { element.style.setProperty(property, value); },
    getStyle: async (property: string) => element.style.getPropertyValue(property),
    getStyleAttribute: async () => element.getAttribute('style') ?? '',
    setStyleAttribute: async (value: string) => { element.setAttribute('style', value); },
    addClass: async (name: string) => { element.classList.add(name); },
    removeClass: async (name: string) => { element.classList.remove(name); },
    setClassName: async (name: string) => { element.className = name; },
    getClassName: async () => element.className,
    hasClass: async (name: string) => element.classList.contains(name),
    focus: async () => { element.focus(); },
    getChildren: async () => all(element.children),
    getParent: async () => (element === body ? null : safe(element.parentElement)),
    getInnerHTML: async () => element.innerHTML,
    getOuterHTML: async () => element.outerHTML,
    clientHeight: async () => element.clientHeight,
    clientWidth: async () => element.clientWidth,
    clientTop: async () => element.clientTop,
    clientLeft: async () => element.clientLeft,
    nodeName: async () => element.nodeName,
    nodeType: async () => element.nodeType,
    querySelectorAll: async (selector: string) => all(scope.querySelectorAll(selector)),
    querySelector: async (selector: string) => safe(find(scope, selector)),
    getElementById: async (id: string) => safe(scope.querySelector(`#${CSS.escape(id)}`)),
    getElementsByClassName: async (name: string) => all(scope.querySelectorAll(`.${CSS.escape(name)}`)),
    matches: async (selector: string) => element.matches(selector),
    getClientRects: async () => [...element.getClientRects()].map((rect) => rect.toJSON() as DOMRect),
    getBoundingClientRect: async () => element.getBoundingClientRect().toJSON() as DOMRect,
    setInnerHTML: async (value: string) => { element.innerHTML = value; },
    setOuterHTML: async (value: string) => { if (element !== body) element.outerHTML = value; },
    scrollIntoView: async (options?: boolean | ScrollIntoViewOptions) => { element.scrollIntoView(options); },
    addEventListener: async (type: string, listener: (event: Trimmed) => void, options?: boolean | AddEventListenerOptions) => listen(scope === root ? root : element, type, listener, options),
    removeEventListener: async (_type: string, id: string) => { unlisten(id); },
  } as Safe);

  // The chat's screen as a plugin finds it in its root document: Risu's tree down to a row, since a plugin finds a
  // message by any step of it (main, the screen, the list that holds the rows newest first, each in a box of its own
  // that names what it holds in x-hashed, and the greeting's row at -1 after the list: Risu's Chats.svelte, read
  // 2026-12-02), in a document of its own that draws nothing, loads nothing and runs nothing. A node of it is read, marked with x- attributes and
  // watched. It is not written or listened to: those members are absent, as nothing of the app's page has them. Its
  // place is where the app draws what it copies: the screen's, a row's, and a node's of a row's text, which the app
  // finds in what it drew by its tag, the data- attributes its bot's HTML gave it and its turn among the like; a node
  // outside a row's text (the bot's sheet, a plugin's mark on a row) has none, and those members are absent too.
  // A node of the plugin's own that shows nothing (display:none) is a mark as an x- attribute is, and is kept where it
  // was appended, to be found there again; one that would show is a write.
  const mirror = document.implementation.createHTMLDocument();
  const main = mirror.body.appendChild(mirror.createElement('main'));
  const screen = main.appendChild(mirror.createElement('div'));
  screen.className = 'default-chat-screen';
  const newest = screen.appendChild(mirror.createElement('div'));
  const sheet = mirror.createElement('style');
  // box: the row's own box in the list, which the greeting's row has none of.
  const rows = new Map<string, { row: HTMLElement; body: HTMLElement; box: HTMLElement | null; html: string | null }>();
  const boxed = new WeakMap<Element, HTMLElement>();
  // The text of a row as the app reads it, which a document that draws nothing cannot tell.
  const texts = new WeakMap<Element, string>();
  const seenNodes = new WeakMap<object, Element>();
  const SEEN = ['textContent', 'setAttribute', 'getStyle', 'getStyleAttribute', 'getClassName', 'hasClass', 'getChildren', 'getParent', 'getInnerHTML', 'getOuterHTML', 'nodeName', 'nodeType', 'querySelectorAll', 'querySelector', 'getElementById', 'getElementsByClassName', 'matches'];
  const placeOf = (element: HTMLElement): (() => Promise<Box | null>) | null => {
    if (element === screen || element === main || element === newest) return () => placed();
    const row = boxed.get(element) ?? element.closest<HTMLElement>('.risu-chat');
    if (!row) return null;
    const at = row.getAttribute('data-chat-index') === '-1' ? null : row.getAttribute('data-chat-id')!;
    const text = row.firstElementChild!;
    if (element === row || element === text || boxed.has(element)) return () => placed(at);
    if (!text.contains(element)) return null;
    const data = [...element.attributes].flatMap(({ name, value }): [string, string][] => (name.startsWith('data-') ? [[name, value]] : []));
    return () => {
      const like = [...text.querySelectorAll(nodeSelector({ tag: element.localName, data }))];
      return placed(at, { tag: element.localName, data, nth: like.indexOf(element), of: like.length });
    };
  };
  const seen = (element: HTMLElement): Safe => {
    const whole = wrap(element);
    const place = placeOf(element);
    // A rect as a DOMRect reads as JSON; one with no size where the app draws nothing.
    const rect = async () => {
      const [left, top, right, bottom] = (await place!()) ?? [0, 0, 0, 0];
      return new DOMRect(left, top, right - left, bottom - top).toJSON() as DOMRect;
    };
    const found = {
      appendChild: async (child: Safe) => {
        const mark = child[NODE] as HTMLElement;
        if (mark.style.display !== 'none') {
          gap('appendChild');
          throw new Error("Risu API 'appendChild' cannot write the chat's screen in Hazelle");
        }
        element.appendChild(mark);
      },
      ...(place && {
        getBoundingClientRect: rect,
        getClientRects: async () => { const box = await rect(); return box.width || box.height ? [box] : []; },
        clientHeight: async () => Math.round((await rect()).height),
        clientWidth: async () => Math.round((await rect()).width),
        clientTop: async () => 0,
        clientLeft: async () => 0,
      }),
      ...Object.fromEntries(SEEN.map((name) => [name, whole[name]])),
      innerText: async () => texts.get(element) ?? element.textContent,
      // Risu answers x- names alone; a row's place is read by plugins that cannot measure it here (Inlay Nexus).
      getAttribute: async (name: string) => { if (!name.startsWith('data-chat-')) own(name); return element.getAttribute(name); },
      // A copy is the plugin's own, in its layer's document.
      cloneNode: async (deep = false) => safe(document.importNode(element, deep)),
      // Every message is there whether the screen shows it or not, so there is nothing to bring into view; a plugin
      // that scrolls Risu's chat to load older rows (Novelistic) finds them all already there.
      scrollIntoView: async () => {},
    };
    // A member it lacks reads undefined, as a declined method of Risu's does.
    const apart = new Proxy(found, {
      get: (target, name, receiver) => {
        if (typeof name === 'string' && !(name in target)) gap(name);
        return Reflect.get(target, name, receiver) as unknown;
      },
    });
    seenNodes.set(apart, element);
    return apart as unknown as Safe;
  };
  const watchers = new Set<MutationObserver>();

  // Where the layer is: the boxes that take pointer input, and the ones that only show (a status panel a plugin made
  // pointer-events:none, which the app must still draw and still be pressed through). A box that takes input and
  // clips what is in it ends the walk below it; one that draws nothing of its own (a full-screen holder) is no box.
  const REPLACED = new Set(['IMG', 'SVG', 'CANVAS', 'VIDEO', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'PROGRESS', 'svg']);
  const CLEAR = /^(rgba\(.*,\s*0\)|transparent)$/;
  const draws = (element: Element, style: CSSStyleDeclaration) => REPLACED.has(element.tagName) || !CLEAR.test(style.backgroundColor) || style.backgroundImage !== 'none' || style.boxShadow !== 'none'
    || (parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth) + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth) > 0 && style.borderStyle !== 'none')
    || [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '');
  const region = () => {
    const takes: Box[] = [];
    const shows: Box[] = [];
    const walk = (element: Element) => {
      const style = getComputedStyle(element);
      if (style.display === 'none') return;
      if (style.visibility === 'visible' && style.opacity !== '0') {
        const rect = element.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && element.tagName !== 'STYLE') {
          const box: Box = [Math.floor(rect.left), Math.floor(rect.top), Math.ceil(rect.right), Math.ceil(rect.bottom)];
          const taking = style.pointerEvents !== 'none';
          if (taking) takes.push(box);
          else if (draws(element, style)) shows.push(box);
          if (taking && style.overflow !== 'visible') return;
        }
      }
      for (const child of element.children) walk(child);
    };
    if (on) for (const child of body.children) walk(child);
    return regionOf(takes, shows);
  };
  // Risu's chat panels, which it docks over the composer in its own page: here boxes of the layer, found in the root
  // document as Risu's are (section[data-plugin-chat-panel]) and laid along the foot of the chat's screen, over the
  // composer where the app draws it. They lie over the screen's last lines: the app's page makes a plugin no room.
  const dock = document.createElement('div');
  dock.className = 'hazelle-layer-dock';
  let docking: ReturnType<typeof setInterval> | null = null;
  const moor = async () => {
    const foot = on && dock.childElementCount ? await composer().catch(() => null) : null;
    dock.style.display = foot ? '' : 'none';
    if (!foot) return;
    dock.style.left = `${foot[0] + DOCK_SIDE}px`;
    dock.style.width = `${foot[2] - foot[0] - 2 * DOCK_SIDE}px`;
    dock.style.bottom = `${innerHeight - foot[1] + DOCK_GAP}px`;
  };
  let last = '';
  let taking: Box[] = [];
  const tell = () => {
    const { takes, shows } = region();
    const key = JSON.stringify([takes, shows]);
    if (key === last) return;
    last = key;
    taking = takes;
    report(takes, shows);
  };
  const ours = (event: PointerEvent) => taking.some(([left, top, right, bottom]) => event.clientX >= left && event.clientX < right && event.clientY >= top && event.clientY < bottom);
  const pointers = misses(missed);
  const pressed = (event: PointerEvent) => { if (on) pointers.pressed(event.pointerType === 'mouse', ours(event)); };
  const moved = (event: PointerEvent) => { if (on) pointers.moved(event.pointerType === 'mouse', ours(event)); };
  const heard: [keyof DocumentEventMap, EventListener][] = [['pointerdown', pressed as EventListener], ['pointerup', pointers.lifted], ['pointercancel', pointers.lifted], ['pointermove', moved as EventListener]];
  for (const [type, listener] of heard) document.addEventListener(type, listener, { capture: true, passive: true });
  const watching = new MutationObserver(tell);
  watching.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
  const sized = new ResizeObserver(tell);
  sized.observe(document.documentElement);

  return {
    document: {
      ...wrap(body, root),
      createElement: async (tag: string) => safe(document.createElement(REFUSED.has(tag.toLowerCase()) ? 'div' : tag)),
      createAnchorElement: async (href: string) => {
        const anchor = document.createElement('a');
        anchor.target = '_blank';
        anchor.rel = 'noreferrer';
        try { const url = new URL(href); anchor.href = url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '#'; } catch { anchor.href = '#'; }
        return safe(anchor);
      },
    },
    screen: {
      // The chat's rows as the app draws them now, css the sheet they share. A row that reads as before stays the
      // node it was, with the marks a plugin left on it and whoever watches it.
      show(drawn: ScreenRow[], css: string) {
        const next = drawn.map(({ index, id, html, text }) => {
          let held = rows.get(id);
          if (!held) {
            const row = mirror.createElement('div');
            row.className = 'risu-chat';
            row.setAttribute('data-chat-id', id);
            const body = row.appendChild(mirror.createElement('div'));
            body.className = 'chattext';
            const box = index < 0 ? null : mirror.createElement('div');
            if (box) {
              box.className = 'chat-message-container';
              box.append(row);
              boxed.set(box, row);
            }
            rows.set(id, held = { row, body, box, html: null });
          }
          if (held.row.getAttribute('data-chat-index') !== String(index)) held.row.setAttribute('data-chat-index', String(index));
          if (held.html !== html) held.body.innerHTML = held.html = html;
          const hash = String(hashed(`${html}${id}${index}`));
          if (held.box && held.box.getAttribute('x-hashed') !== hash) held.box.setAttribute('x-hashed', hash);
          for (const node of [held.row, held.body, held.box]) if (node) texts.set(node, text);
          return held;
        });
        const greeting = next.find(({ box }) => !box)?.row;
        if (greeting && greeting.previousElementSibling !== newest) newest.after(greeting);
        let at = newest.firstElementChild;
        for (const { box } of next.reverse()) {
          if (!box) continue;
          if (box === at) at = at.nextElementSibling;
          else newest.insertBefore(box, at);
        }
        // What is left is a row no longer drawn, or a plugin's mark, which stays.
        const left = [...(greeting ? [] : screen.querySelectorAll(':scope > .risu-chat'))];
        for (; at; at = at.nextElementSibling) if (boxed.has(at)) left.push(boxed.get(at)!);
        for (const gone of left) {
          rows.delete(gone.getAttribute('data-chat-id')!);
          (gone.parentElement === screen ? gone : gone.parentElement!).remove();
        }
        if (sheet.textContent !== css) sheet.textContent = css;
        if (!css) sheet.remove();
        else if (!sheet.parentNode) mirror.head.append(sheet);
      },
      querySelector: (selector: string) => safe(mirror.querySelector(selector)),
      querySelectorAll: (selector: string) => [...mirror.querySelectorAll(selector)].map(safe),
    },
    // Risu's SafeMutationObserver over this document's nodes, the chat's rows among them, its records as Risu's.
    observer(callback: (records: unknown) => void) {
      const elements = (nodes: NodeList) => all([...nodes].filter((node) => node instanceof HTMLElement));
      const watcher = new MutationObserver((records) => callback(list(records.map(({ type, target, addedNodes, removedNodes }) => ({
        getType: async () => type,
        getTarget: async () => safe(target instanceof Element ? target : target.parentElement),
        getAddedNodes: async () => elements(addedNodes),
        getRemovedNodes: async () => elements(removedNodes),
      })))));
      watchers.add(watcher);
      return {
        observe: async (target: Safe, options: MutationObserverInit) => { watcher.observe(seenNodes.get(target) ?? target[NODE], options); },
        disconnect: async () => { watcher.disconnect(); },
      };
    },
    // Whether the layer is what the frame shows, in place of the plugin's own page, and in which mode: a frame whose
    // scheme is not the app's is given an opaque backdrop.
    panel(id: string, html: string | null, className = '') {
      const held = [...dock.children].find((each) => each.getAttribute('data-plugin-chat-panel') === id);
      if (html === null) held?.remove();
      else {
        const section = held ?? dock.appendChild(document.createElement('section'));
        section.setAttribute('data-plugin-chat-panel', id);
        section.className = className;
        section.innerHTML = html;
      }
      // A plugin that emptied its body took the dock with it.
      if (dock.childElementCount && !dock.isConnected) body.append(dock);
      if (dock.childElementCount) docking ??= setInterval(() => { void moor(); }, DOCK_EVERY);
      else if (docking !== null) { clearInterval(docking); docking = null; }
      void moor();
    },
    wear: (colors: Hazelle.Colors) => wear(host, colors),
    lay(shown: boolean, theme: 'dark' | 'light') {
      on = shown;
      void moor();
      pointers.laid();
      document.documentElement.toggleAttribute('data-hazelle-layer', shown);
      document.documentElement.style.colorScheme = shown ? theme : '';
      host.style.display = shown ? 'block' : 'none';
      // Chromium: a frame the app let go of keeps its own scrollers out of a wheel's and a swipe's aim after the app
      // gives its input back, until it is composited anew. A change of style that composites nothing does not do it.
      if (shown) {
        const page = document.documentElement;
        page.style.opacity = '0.999';
        requestAnimationFrame(() => requestAnimationFrame(() => { page.style.opacity = ''; }));
      }
      tell();
    },
    // A press on the chat's messages, which the app tells of: heard by whoever listens on the document, as one on the
    // layer's own boxes is. It leaves the layer's root for no one, the frame's own listeners least of all.
    pressed(press: Hazelle.LayerPress) {
      if (on) root.dispatchEvent(new PointerEvent(press.type, press));
    },
    close() {
      if (docking !== null) clearInterval(docking);
      watching.disconnect();
      for (const watcher of watchers) watcher.disconnect();
      sized.disconnect();
      for (const id of [...listeners.keys()]) unlisten(id);
      for (const [type, listener] of heard) document.removeEventListener(type, listener, { capture: true });
      host.remove();
      mode.remove();
    },
  };
}
