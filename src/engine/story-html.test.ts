import { describe, expect, it } from 'vitest';
import { storyHtml } from './story-html';

describe('storyHtml', () => {
  it('shows each line as its own paragraph, with actions, bold and dialogue marked, and Korean marks read', () => {
    expect(storyHtml('*고개를 끄덕였다.*그리고 **굵게**\n"좋아."그리고 “네” 했다.', true)).toBe(
      '<p><em>고개를 끄덕였다.</em>그리고 <strong>굵게</strong></p>\n<p><mark risu-mark="quote2">&quot;좋아.&quot;</mark>그리고 <mark risu-mark="quote2">“네”</mark> 했다.</p>\n',
    );
  });

  it('closes a straight opening at a curly closer, so two such quotes in a paragraph leave the narration between them unmarked', () => {
    expect(storyHtml('"가자!” 그가 말했다. "어서!”', true)).toBe('<p><mark risu-mark="quote2">&quot;가자!”</mark> 그가 말했다. <mark risu-mark="quote2">&quot;어서!”</mark></p>\n');
    expect(storyHtml("'설마’ 싶었다. “그가 \"응\"이랬어”", true)).toBe('<p><mark risu-mark="quote1">\'설마’</mark> 싶었다. <mark risu-mark="quote2">“그가 <mark risu-mark="quote2">&quot;응&quot;</mark>이랬어”</mark></p>\n');
  });

  it('runs a mark left open to the end of its line, and closes and reopens one a closing mark cuts through', () => {
    expect(storyHtml('*그녀가 "안녕\n다음 줄', true)).toBe('<p><em>그녀가 <mark risu-mark="quote2">&quot;안녕</mark></em></p>\n<p>다음 줄</p>\n');
    expect(storyHtml('*a "b* c"', true)).toBe('<p><em>a <mark risu-mark="quote2">&quot;b</mark></em><mark risu-mark="quote2"> c&quot;</mark></p>\n');
  });

  it('runs a mark closed later in its paragraph across its line breaks as one element, cutting one left open at its line’s end', () => {
    expect(storyHtml('"첫 줄\n둘째 줄" 그리고\n셋째', true)).toBe('<p><mark risu-mark="quote2">&quot;첫 줄<br>\n둘째 줄&quot;</mark> 그리고</p>\n<p>셋째</p>\n');
    expect(storyHtml('*a "b\nc" d', true)).toBe('<p><em>a <mark risu-mark="quote2">&quot;b</mark></em><br>\n<mark risu-mark="quote2">c&quot;</mark> d</p>\n');
  });

  it('marks 속마음 in single quotes as Risu’s quote1, and leaves an apostrophe and a lone trailing quote as text', () => {
    expect(storyHtml(`"왜?" '신경 쓰이네'라고 생각했다. ‘정말’`, true)).toBe(
      '<p><mark risu-mark="quote2">&quot;왜?&quot;</mark> <mark risu-mark="quote1">\'신경 쓰이네\'</mark>라고 생각했다. <mark risu-mark="quote1">‘정말’</mark></p>\n',
    );
    expect(storyHtml(`I don't know, it’s the users' book.`, true)).toBe(`<p>I don't know, it’s the users' book.</p>\n`);
  });

  it('keeps a paragraph of block-level HTML whole, joined by <br> as Risu does, so a line indented with non-breaking spaces stays beside its siblings', () => {
    expect(storyHtml('\u00a0<div class="w">\n\u00a0<input id="t">\n\u00a0</div>', true)).toBe('<p>\u00a0<div class="w"><br>\n\u00a0<input id="t"><br>\n\u00a0</div></p>\n');
    expect(storyHtml('a <p-chip>x</p-chip>\nb', true)).toBe('<p>a <p-chip>x</p-chip></p>\n<p>b</p>\n');
    expect(storyHtml('\u00a0<fieldset>\n\u00a0<input id="t">\n\u00a0</fieldset>', true)).toBe('<p>\u00a0<fieldset><br>\n\u00a0<input id="t"><br>\n\u00a0</fieldset></p>\n');
  });

  it('keeps a bot’s HTML block as written and escapes it without bot', () => {
    expect(storyHtml('<div class="box">\n*raw*\n</div>\n\n*act*', true)).toBe('<div class="box">\n*raw*\n</div>\n<p><em>act</em></p>\n');
    expect(storyHtml('<b>x</b> \\*y\\*', false)).toBe('<p>&lt;b&gt;x&lt;/b&gt; *y*</p>\n');
  });

  it('stands a bot’s picture at the start of a line as its own line, and leaves two on one block as written', () => {
    expect(storyHtml('<img src="a.png">\n\n본문', true)).toBe('<p><img src="a.png"></p>\n<p>본문</p>\n');
    expect(storyHtml('<img src="a.png"> "네." 본문 <img src="b.png">', true)).toBe(
      '<p><img src="a.png"></p>\n<p><mark risu-mark="quote2">&quot;네.&quot;</mark> 본문 <img src="b.png"></p>\n',
    );
    expect(storyHtml('<img src="a.png">\n<img src="b.png">', true)).toBe('<img src="a.png">\n<img src="b.png">');
  });

  it('marks a closed $$ pair outside code as a formula, as written, with no escape or mark read inside it', () => {
    expect(storyHtml('값 $$\\{a\\}*"b"*$$ `$$c$$` $$d', false)).toBe('<p>값 <span data-tex>$$\\{a\\}*&quot;b&quot;*$$</span> <code>$$c$$</code> $$d</p>\n');
  });
});
