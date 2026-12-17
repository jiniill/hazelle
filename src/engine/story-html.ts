import MarkdownIt, { type StateCore, type StateInline, type Token } from 'markdown-it';
import { OWN_MARKUP } from './assets';
import { apostrophe, QUOTED, type Quoted } from './quotes';

// Markdown as Risu parses it (markdown-it, soft breaks kept, no indented code), so a bot's HTML blocks and the prose
// between them split where they did there. The prose is the app's: each line its own paragraph, and its marks read
// by `marks` rather than markdown's emphasis, which misses Korean text such as *끄덕였다.*그리고.
function parser(html: boolean) {
  const md = new MarkdownIt({ html, breaks: true, linkify: false, typographer: false });
  md.disable(['code', 'emphasis']);
  md.inline.ruler.before('escape', 'story_formula', formula);
  md.renderer.rules.formula = (tokens, index) => `<span data-tex>${md.utils.escapeHtml(tokens[index]!.content)}</span>`;
  // Before text_join, so an escaped \* is still its own token and not read as a mark. Before story_lines, which splits
  // at the breaks marks leaves soft.
  md.core.ruler.before('text_join', 'story_marks', marks);
  md.core.ruler.after('story_marks', 'story_lines', lines);
  if (html) md.core.ruler.after('story_lines', 'picture_lines', pictureLines);
  else {
    md.inline.ruler.before('html_inline', 'inlay', inlay);
    md.core.ruler.after('story_lines', 'inlay_blocks', inlayBlocks);
  }
  return md;
}

// A picture at the start of a line stands as its own line, as ![]() alone does: the story's picture lines (Story.tsx
// data-picture) are paragraphs holding only a picture, and one left bare or followed by text would escape their cap.
// {{img::}} and {{asset::}} leave one either as an HTML block of its own or ahead of the line's text. One later in the
// line stays in it.
const PICTURE = /^\s*<img\b[^<>]*>\s*$/i;
function pictureLines(state: StateCore) {
  const out: Token[] = [];
  state.tokens.forEach((token, index) => {
    const open = state.tokens[index - 1];
    const [first, ...rest] = token.children ?? [];
    if (token.type === 'html_block' && PICTURE.test(token.content)) token.content = `<p>${token.content.trim()}</p>\n`;
    const leads = token.type === 'inline' && open?.type === 'paragraph_open' && !open.hidden && first?.type === 'html_inline' && PICTURE.test(first.content);
    if (!leads || rest.every((child) => child.type === 'text' && !child.content.trim())) return void out.push(token);
    if (rest[0]!.type === 'text') rest[0]!.content = rest[0]!.content.trimStart();
    out.push(
      Object.assign(new state.Token('inline', '', 0), { children: [first] }),
      Object.assign(new state.Token('paragraph_close', 'p', -1), { block: true }),
      Object.assign(new state.Token('paragraph_open', 'p', 1), { block: true }),
      Object.assign(new state.Token('inline', '', 0), { children: rest }),
    );
  });
  state.tokens = out;
}

// Without the bot's HTML, the chat's inlays and text files still show: their markup alone is kept (engine/assets
// OWN_MARKUP).
function inlay(state: StateInline, silent: boolean) {
  OWN_MARKUP.lastIndex = state.pos;
  const found = OWN_MARKUP.exec(state.src);
  if (!found) return false;
  if (!silent) Object.assign(state.push('html_inline', '', 0), { content: found[0], meta: { block: found[1] !== undefined } });
  state.pos += found[0].length;
  return true;
}

// A line that is only a wrapped inlay stands as its own block, as the bot's HTML parse leaves it, not inside a paragraph.
function inlayBlocks(state: StateCore) {
  state.tokens = state.tokens.flatMap((token, index, tokens) => {
    const lone = (at: number) => {
      const children = tokens[at]?.children;
      return tokens[at - 1]?.type === 'paragraph_open' && children?.length === 1 && (children[0]!.meta as { block?: boolean } | null)?.block === true;
    };
    if (token.type === 'paragraph_open' && lone(index + 1)) return [];
    if (token.type === 'paragraph_close' && lone(index - 1)) return [];
    if (token.type === 'inline' && lone(index)) return [Object.assign(new state.Token('html_block', '', 0), { content: token.children![0]!.content, block: true })];
    return [token];
  });
}
const BOT = parser(true);
const PLAIN = parser(false);

// bot: the bot's HTML is kept, for the sanitizer to take what it allows; without it, tags show as text.
export const storyHtml = (text: string, bot: boolean) => (bot ? BOT : PLAIN).render(text);

// $$…$$ is one token, so markdown's escapes and the marks leave a formula's \\, \{, * and " as written. The screen
// draws it (src/app/ui/story/math.ts, which reads this span) and shows it as written until then or when it cannot. A
// pair not yet closed is text, so a streaming reply draws a formula once it is whole.
function formula(state: StateInline, silent: boolean) {
  if (!state.src.startsWith('$$', state.pos)) return false;
  const end = state.src.indexOf('$$', state.pos + 3);
  if (end === -1) return false;
  if (!silent) state.push('formula', '', 0).content = state.src.slice(state.pos, end + 2);
  state.pos = end + 2;
  return true;
}

// Preserve tight-list breaks and keep inline-parsed block HTML (e.g. NBSP-indented markup) in one paragraph with <br>.
// Wrapping each line in <p> breaks sibling selectors such as an input's :checked ~ panel rule.
const BLOCK_HTML = /^<\/?(?:div|p|fieldset|form|address|table|thead|tbody|tfoot|tr|td|th|section|article|aside|header|footer|nav|main|figure|figcaption|details|summary|ul|ol|li|dl|dt|dd|blockquote|center|h[1-6]|hr|pre)(?=[\s/>])/i;
const holdsMarkup = (token: Token) => token.children!.some((child) => child.type === 'html_inline' && BLOCK_HTML.test(child.content));

function lines(state: StateCore) {
  const out: Token[] = [];
  state.tokens.forEach((token, index) => {
    const open = state.tokens[index - 1]!;
    if (token.type !== 'inline' || open.type !== 'paragraph_open' || open.hidden || (state.md.options.html && holdsMarkup(token))) return void out.push(token);
    const groups: Token[][] = [[]];
    for (const child of token.children!) {
      if (child.type === 'softbreak') groups.push([]);
      else groups.at(-1)!.push(child);
    }
    groups.forEach((children, at) => {
      if (at > 0) out.push(Object.assign(new state.Token('paragraph_close', 'p', -1), { block: true }), Object.assign(new state.Token('paragraph_open', 'p', 1), { block: true }));
      out.push(Object.assign(new state.Token('inline', '', 0), { children }));
    });
  });
  state.tokens = out;
}

type Mark = '**' | '*' | '"' | '“' | "'" | '‘';
const MARK = /\*\*|\*|"|“|”|'|‘|’/g;
const TAGS: Record<Mark, { type: string; tag: string }> = { '**': { type: 'strong', tag: 'strong' }, '*': { type: 'em', tag: 'em' }, '"': { type: 'mark', tag: 'mark' }, '“': { type: 'mark', tag: 'mark' }, "'": { type: 'mark', tag: 'mark' }, '‘': { type: 'mark', tag: 'mark' } };
// Risu's names for the marks.
const RISU_MARK: Record<Quoted, string> = { dialogue: 'quote2', thought: 'quote1' };
const QUOTES: Partial<Record<Mark, Quoted>> = QUOTED;

// *Actions* lose their asterisks and **bold** its pairs; “dialogue” and "dialogue", ‘속마음’ and '속마음' keep their
// quotes, in the marks Risu gives them, so a bot's CSS for them applies. A mark closed later in its paragraph runs
// across the line breaks before it, which stay inside one paragraph so the mark stays one element. A mark left open
// runs to the end of its line, which is how a reply looks while it streams. A ' followed by a space or the line's end
// opens nothing (the users' book).
function marks(state: StateCore) {
  for (const token of state.tokens) {
    if (token.type !== 'inline') continue;
    const { closed } = readMarks(state, token.children!);
    token.children = readMarks(state, token.children!, closed).out;
  }
}

// Without `carried`, breaks cut nothing, and it reads which openings close. Dropping the ones that never close at
// their line's end changes no other pairing: a later same mark would have closed them.
function readMarks(state: StateCore, children: Token[], carried?: Set<number>) {
  const out: Token[] = [];
  const open: { mark: Mark; origin: number }[] = [];
  const closed = new Set<number>();
  let opened = 0;
  const tag = (mark: Mark, nesting: 1 | -1) => {
    const { type, tag } = TAGS[mark];
    const token = new state.Token(nesting === 1 ? `${type}_open` : `${type}_close`, tag, nesting);
    if (nesting === 1 && type === 'mark') token.attrSet('risu-mark', RISU_MARK[QUOTES[mark]!]);
    out.push(token);
  };
  const text = (content: string) => content && out.push(Object.assign(new state.Token('text', '', 0), { content }));
  const close = (from: number) => {
    const above = open.splice(from);
    for (const { mark } of above.toReversed()) tag(mark, -1);
    return above;
  };
  const reopen = (marks: typeof open) => {
    for (const entry of marks) {
      open.push(entry);
      tag(entry.mark, 1);
    }
  };
  for (const child of children) {
    if (carried && (child.type === 'softbreak' || child.type === 'hardbreak')) {
      const cut = open.findIndex(({ origin }) => !carried.has(origin));
      const kept = cut === -1 ? [] : close(cut).filter(({ origin }) => carried.has(origin));
      out.push(open.length + kept.length ? new state.Token('hardbreak', 'br', 0) : child);
      reopen(kept);
      continue;
    }
    if (child.type !== 'text') {
      out.push(child);
      continue;
    }
    let last = 0;
    for (const match of child.content.matchAll(MARK)) {
      const [mark] = match;
      text(child.content.slice(last, match.index));
      last = match.index + mark.length;
      const after = child.content[last] ?? '';
      if ((mark === "'" || mark === '’') && apostrophe(child.content[match.index - 1] ?? '', after)) {
        text(mark);
        continue;
      }
      const found = mark === '”' ? '“' : mark === '’' ? '‘' : (mark as Mark);
      const at = mark === '“' || mark === '‘' ? -1 : open.findLastIndex((entry) => entry.mark === found);
      if (at === -1 && (mark === '”' || mark === '’' || (mark === "'" && !after.trim()))) {
        text(mark);
      } else if (at === -1) {
        open.push({ mark: found, origin: opened++ });
        tag(found, 1);
        if (QUOTES[found]) text(mark);
      } else {
        if (QUOTES[found]) text(mark);
        closed.add(open[at]!.origin);
        // Closing a mark that another opened inside of closes that one too, and opens it again after.
        reopen(close(at).slice(1));
      }
    }
    text(child.content.slice(last));
  }
  close(0);
  return { out, closed };
}
