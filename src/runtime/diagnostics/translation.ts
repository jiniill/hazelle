import { pageTranslated, tallyStep } from './auto-diagnosis';

// Chrome's page translation puts its own <font> in place of each text node it translates, so React later removes, or
// inserts before, a node that is no longer the child it remembers, and the DOM's NotFoundError takes the screen down.
// While the page is translated those two calls let it through: a removal of a node already gone does nothing, as the
// workaround in React's issue 11538 does, and an insertion before one goes at the end rather than nowhere, so a node
// React holds as this one's child is one, and shows. Every other call, and every call on a page not translated, is the
// browser's own. Each let through is tallied for
// 자동 진단. A plugin's frame is another document, with a Node of its own, and is left as it is.
export function tolerateTranslation() {
  const { removeChild, insertBefore } = Node.prototype;
  const strayed = (parent: Node, child: unknown) => child instanceof Node && child.parentNode !== parent && pageTranslated();
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (!strayed(this, child)) return removeChild.call(this, child) as T;
    tallyStep('translated:remove');
    return child;
  };
  Node.prototype.insertBefore = function <T extends Node>(this: Node, node: T, child: Node | null): T {
    if (!strayed(this, child)) return insertBefore.call(this, node, child) as T;
    tallyStep('translated:insert');
    return insertBefore.call(this, node, null) as T;
  };
}
