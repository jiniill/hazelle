import { normalize } from './tags';

// The whole tree is read before anything is evaluated, so a #when evaluates only the branch it takes and a pure
// block still has its source.
export type Node = string | Tag | Block | Legacy;
// at: where the tag's `{{` stands in the text it was read from; it places the tag's random rolls. end: just past its `}}`.
export type Tag = { kind: 'tag'; at: number; end: number; parts: Node[] };
// Close a # block at any same-level {{/…}}, regardless of its name. raw preserves the unevaluated body.
export type Block = { kind: 'block'; at: number; end: number; head: Tag; body: Node[]; raw: string; close: Tag };
// Risu's deprecated `{#if condition` newline body `#}`, still in imported bots. at: where its `{#` stands, end: just past its `#}`.
export type Legacy = { kind: 'legacy'; at: number; end: number; parts: Node[] };

// source: the block stands in a body kept as source (a raw one, or #each's or #func's, which run later), where Risu
// reads every # head as opening a block (its pure mode), so the closes pair as written.
type Frame = { nodes: Node[] } & ({ kind: 'root' } | { kind: 'tag' | 'legacy'; at: number } | { kind: 'block'; head: Tag; from: number; source: boolean });

const RAW = ['escape', 'pure', 'puredisplay'] as const;
const SOURCE = [...RAW, 'each', 'func'] as const;
export const BLOCK_NAMES = [...SOURCE, 'when', 'if', 'ifpure', 'code'] as const;
export type BlockName = (typeof BLOCK_NAMES)[number];
const among =
  <T extends string>(names: readonly T[]) =>
  (name: string): name is T =>
    (names as readonly string[]).includes(name);
// The blocks whose body is taken as its source and never evaluated, so a tag written in one is text.
export const isRawBlock = among(RAW);
export const isBlockName = among(BLOCK_NAMES);
const isSource = among(SOURCE);

export function blockHead(content: string): { name: string; rest: string } | null {
  const match = /^\s*#([^\s:]*)/.exec(content);
  return match && { name: normalize(match[1]!), rest: content.slice(match[0].length) };
}

const TOKEN = /\{\{|\{#|\}\}|#\}/g;

export function parse(text: string): Node[] {
  const root: Frame = { kind: 'root', nodes: [] };
  const stack: Frame[] = [root];
  const top = () => stack.at(-1)!;
  let at = 0;
  let from = 0;

  for (;;) {
    TOKEN.lastIndex = at;
    if (!TOKEN.test(text)) break;
    // Every token is two characters long.
    const index = TOKEN.lastIndex - 2;
    const token = text.slice(index, index + 2);
    if (token === '{{' || token === '{#') {
      append(top().nodes, text.slice(from, index));
      stack.push({ kind: token === '{{' ? 'tag' : 'legacy', at: index, nodes: [] });
      at = from = index + 2;
      continue;
    }
    if (token === '#}') {
      const frame = top();
      // A `#}` that closes no `{#` is text, and its `}` may start a `}}`.
      if (frame.kind !== 'legacy') {
        at = index + 1;
        continue;
      }
      append(frame.nodes, text.slice(from, index));
      at = from = index + 2;
      stack.pop();
      append(top().nodes, { kind: 'legacy', at: frame.at, end: at, parts: frame.nodes });
      continue;
    }
    at = index + 2;
    const frame = top();
    // A `}}` that closes no tag is text.
    if (frame.kind !== 'tag') continue;
    append(frame.nodes, text.slice(from, index));
    from = at;
    stack.pop();
    const tag: Tag = { kind: 'tag', at: frame.at, end: at, parts: frame.nodes };
    const first = tag.parts[0];
    const lead = typeof first === 'string' ? first.trimStart() : '';
    const parent = top();
    const name = lead.startsWith('#') ? blockHead(lead)!.name : null;
    const source = name !== null && stack.some((open) => open.kind === 'block' && open.source);
    // A head that names no block is a lone tag, as Risu opens none for it, so a close after it closes the block around it.
    if (name !== null && (source || isBlockName(name))) {
      stack.push({ kind: 'block', head: tag, from: at, nodes: [], source: source || isSource(name) });
    } else if (lead.startsWith('/') && !lead.startsWith('//') && parent.kind === 'block') {
      stack.pop();
      append(top().nodes, { kind: 'block', at: parent.head.at, end: tag.end, head: parent.head, body: parent.nodes, raw: text.slice(parent.from, tag.at), close: tag });
    } else {
      append(parent.nodes, tag);
    }
  }
  append(top().nodes, text.slice(from));

  // Unclosed tags/legacy if openers stay literal; unclosed block heads become lone tags.
  // Reparse their contents so one stray opener cannot swallow later valid tags.
  while (stack.length > 1) {
    const frame = stack.pop()!;
    const parent = top().nodes;
    if (frame.kind === 'tag') append(parent, '{{');
    if (frame.kind === 'legacy') append(parent, '{#');
    if (frame.kind === 'block') append(parent, frame.head);
    for (const node of frame.nodes) append(parent, node);
  }
  return root.nodes;
}

// Adjacent text is kept as one string, so a block's body starts and ends with its own text.
function append(nodes: Node[], node: Node) {
  if (node === '') return;
  const last = nodes.at(-1);
  if (typeof node === 'string' && typeof last === 'string') nodes[nodes.length - 1] = last + node;
  else nodes.push(node);
}

// Search-only stripping must match CBS comment syntax: first }} closes, even inside a nested tag.
const COMMENT = /\{\{(?:\/\/|comment:)[\s\S]*?\}\}/gi;
export const stripComments = (text: string) => text.replace(COMMENT, '');
