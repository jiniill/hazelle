import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { tolerateTranslation } from './translation';

// The two DOM calls as a browser makes them: a child that is not this node's throws NotFoundError.
class Element {
  parentNode: Element | null = null;
  childNodes: Element[] = [];
  removeChild(child: Element) {
    const at = this.childNodes.indexOf(child);
    if (at === -1) throw new DOMException('not a child', 'NotFoundError');
    this.childNodes.splice(at, 1);
    child.parentNode = null;
    return child;
  }
  insertBefore(node: Element, child: Element | null) {
    if (child !== null && child.parentNode !== this) throw new DOMException('not a child', 'NotFoundError');
    node.parentNode?.removeChild(node);
    this.childNodes.splice(child ? this.childNodes.indexOf(child) : this.childNodes.length, 0, node);
    node.parentNode = this;
    return node;
  }
}

let translated = true;
beforeAll(() => {
  vi.stubGlobal('Node', Element);
  vi.stubGlobal('document', { documentElement: { classList: { contains: (mark: string) => translated && mark === 'translated-ltr' } } });
  tolerateTranslation();
});
afterAll(() => vi.unstubAllGlobals());

const parentOf = (...children: Element[]) => {
  const parent = new Element();
  for (const child of children) parent.insertBefore(child, null);
  return parent;
};

it('lets React remove or insert before a node the translator took away, and leaves every other call as it was', () => {
  const [text, span, font] = [new Element(), new Element(), new Element()];
  const parent = parentOf(text, span);
  // The translator puts its <font> where the text was.
  parent.insertBefore(font, text);
  parent.removeChild(text);
  expect(parent.removeChild(text)).toBe(text);
  expect(parent.childNodes).toEqual([font, span]);
  const added = new Element();
  expect(parent.insertBefore(added, text)).toBe(added);
  expect(parent.childNodes).toEqual([font, span, added]);
  expect(added.parentNode).toBe(parent);
  // A call that would have worked works as before.
  parent.removeChild(span);
  const first = new Element();
  parent.insertBefore(first, font);
  expect(parent.childNodes).toEqual([first, font, added]);
  // What is not a node is never let through.
  expect(() => parent.removeChild(null as unknown as Element)).toThrow();
});

it('throws as before on a page not translated', () => {
  translated = false;
  const parent = parentOf(new Element());
  expect(() => parent.removeChild(new Element())).toThrow(DOMException);
  expect(() => parent.insertBefore(new Element(), new Element())).toThrow(DOMException);
  translated = true;
});
