// A mouse held down on a checkbox and drawn over others sets each as the press sets the first: one rule for the app's
// document and a plugin page's. A switch is left out, since it takes effect at once; so is a finger, whose drag scrolls.
const BOX = 'input[type="checkbox"]:enabled:not([role="switch"])';

function boxAt({ target }: Event): HTMLInputElement | null {
  const element = target as Element;
  const control = element.closest('label')?.control ?? element;
  return control.matches(BOX) ? (control as HTMLInputElement) : null;
}

export function sweepChecks(root: Document) {
  // from: the box the mouse went down on. to: what the sweep sets, null until it reaches a second box.
  let from: HTMLInputElement | null = null;
  let to: boolean | null = null;
  // A mixed box reads unchecked and a click ticks it, so clearing one takes two.
  const set = (box: HTMLInputElement) => {
    if (box.checked === to && !box.indeterminate) return;
    box.click();
    if (box.checked !== to) queueMicrotask(() => box.click());
  };
  root.addEventListener('pointerdown', (event) => {
    from = event.pointerType === 'mouse' && event.button === 0 ? boxAt(event) : null;
    to = null;
  });
  root.addEventListener('pointerover', (event) => {
    // A release this document never heard of leaves no sweep behind.
    if (!(event.buttons & 1)) from = to = null;
    const box = boxAt(event);
    if (!from || !box || (to === null && box === from)) return;
    if (to !== null) return set(box);
    to = !from.checked;
    root.getSelection()?.removeAllRanges();
    set(from);
    // One click a turn: a list that builds its next value from the one it was drawn with would lose the first.
    queueMicrotask(() => set(box));
  });
  root.addEventListener('pointerup', () => {
    if (to !== null) {
      // The press still ends in a click, which on the first box would undo the sweep there.
      const eat = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
      root.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => root.removeEventListener('click', eat, { capture: true }));
    }
    from = to = null;
  });
  root.addEventListener('selectstart', (event) => { if (from) event.preventDefault(); });
}
