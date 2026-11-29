import { hex } from '../hex';
import { describe, expect, it } from 'vitest';
import { backdrop, resolveAssets } from './assets';
import { evaluate } from './cbs/evaluate';
import { display, DisplayPass, onboardingPage, readingOf, storyHtml, stripStyles } from './display';
import type { HistoryMessage } from './history';
import { blankCard } from './import/card';
import type { Card } from './import/types';
import { onProgress } from './progress';
import { contexts, renderChat, type ChatScope, type LuaDisplay } from './render';

const card: Card = {
  ...blankCard('Luna'),
  regex: [
    { id: 'regex-0', name: 'hp', find: '\\[HP (\\d+)\\]', replace: '{{setvar::hp::$1}}<style>.x-risu-box { color: red }</style><div class="box">HP $1</div>', stage: 'output', flags: null },
    { id: 'regex-1', name: 'box', find: 'BOX', replace: '<style>.x-risu-box { color: red }</style><div class="box">box</div>', stage: 'display', flags: null },
  ],
  background: '<style>.hp::after { content: "{{getvar::hp}}" }',
};
const message = (id: string, role: HistoryMessage['role'], text: string): HistoryMessage => ({ id, message: id, seed: id, role, text, time: null });
const scope: ChatScope = {
  card,
  cast: [],
  packs: [card],
  persona: { name: 'jin', description: '' },
  prompt: null,
  promptOut: false,
  note: null,
  lore: [],
  loreFolders: {},
  loreScan: { scanDepth: 5, tokenBudget: 800, recursive: true, fullWordMatching: false },
  messages: [message('a1', 'assistant', 'BOX'), message('a2', 'assistant', 'The lamp. [HP 7]')],
  status: { definitions: [], state: {} },
  greeting: null,
  toggles: new Map(),
  model: null,
  axModel: null,
  clock: { now: 0, timeZone: 'UTC' },
  assets: [],
  inlays: [], textfiles: [],
  modules: [],
  faces: { char: null, user: null },
  screen: null,
  pick: 'luna:chat',
  variables: [],
};

describe('display', () => {
  it('says whether a text of it read the screen\'s size, in a message or outside one, known or not', () => {
    expect(display(scope).sized).toBe(false);
    const read = display({ ...scope, screen: { width: 400, height: 800 }, messages: [message('a1', 'assistant', 'w {{screenwidth}}')] });
    expect(read.sized).toBe(true);
    expect(read.texts[0]).toContain('400');
    expect(display({ ...scope, packs: [{ ...card, background: '<style>.a { height: {{screenheight}}px }</style>' }] }).sized).toBe(true);
  });

  it('passes the backgroundHTML through the display scripts, which fill its placeholders, repeating nothing there', () => {
    const regex = [
      { id: 'regex-2', name: 'border', find: '{border}', replace: '3px solid red', stage: 'display' as const, flags: null },
      { id: 'regex-3', name: 'again', find: 'zzz', replace: 'end', stage: 'display' as const, flags: '<repeat_back>' },
    ];
    const { css } = display({ ...scope, packs: [{ ...card, background: '<style>.frame { border: {border} }</style>', regex }] });
    expect(css.split('\n')[0]).toBe('.frame { border: 3px solid red }');
  });

  it('takes every <style>, one left open too, out of the texts into one stylesheet for the chat, the backgroundHTML’s first, read with the last variables', () => {
    const { texts, css } = display(scope);
    expect(texts).toEqual(['<div class="box">box</div>\n', 'The lamp. <div class="box">HP 7</div>\n']);
    expect(css.split('\n')).toEqual(['.hp::after { content: "7" }', '.x-risu-box { color: red }']);
  });

  it('keeps the backgroundHTML’s markup past its styles, the character’s before the modules’, read as its styles are', () => {
    expect(display(scope).background).toBe('');
    const module = { regex: [], triggers: [], toggles: [], background: '\n<p>two</p>\n' };
    const { background, css } = display({ ...scope, packs: [{ ...card, background: '<style>.a{}</style><div style="color: red">{{getvar::hp}}</div>' }, module] });
    expect(background).toBe('<div style="color: red">7</div>\n\n<p>two</p>');
    expect(css.split('\n')[0]).toBe('.a{}');
  });

  it('reads a new chat’s 시작 전 설문 page with what the chat starts from, its styles apart, and says when its CBS runs away', () => {
    const start = { ...scope, messages: [], variables: [['lang', 'ko']] as [string, string][] };
    expect(onboardingPage(start, '<style>.selected{color:{{getvar::lang}}}</style><div risu-change-var-name="lang">{{char}} {{getvar::lang}}</div>')).toEqual({ html: '<div risu-change-var-name="lang">Luna ko</div>', css: '.selected{color:ko}' });
    expect(onboardingPage(start, '{{settempvar::x::ab}}' + '{{settempvar::x::{{gettempvar::x}}{{gettempvar::x}}}}'.repeat(24))).toEqual({ kind: 'runaway' });
  });

  it('reads a <risu-style> a message holds with the chat’s last variables', () => {
    const style = hex(new TextEncoder().encode('.hp{order:{{getvar::hp}}}'));
    const { css } = display({ ...scope, messages: [message('s', 'assistant', `<risu-style>${style}</risu-style>`), ...scope.messages] });
    expect(css.split('\n')).toContain('.hp{order:7}');
  });
});

describe('stripStyles', () => {
  it('takes what the style regex takes, in one pass over openers with no > after them', () => {
    const pieces = ['<style>', '<style a="b">', '<STYLE', '</style>', '</style >', '</Style\n>', '>', '<b>', 'x', '<styles>'];
    let state = 7;
    const pick = () => pieces[(state = (state * 1103515245 + 12345) & 0x7fffffff) % pieces.length]!;
    const take = (text: string) => {
      const blocks: string[] = [];
      return { text: stripStyles(text, blocks, (css) => css), blocks };
    };
    for (let n = 0; n < 2000; n++) {
      const text = Array.from({ length: n % 13 }, pick).join('');
      const blocks: string[] = [];
      const kept = text.replace(/<style\b[^>]*>([\s\S]*?)(?:<\/style\s*>|$)/gi, (_, css: string) => (blocks.push(css), ''));
      expect(take(text)).toEqual({ text: kept, blocks });
    }
    const open = '<style '.repeat(150_000);
    expect(take(open)).toEqual({ text: open, blocks: [] });
  });

  it('reads the hex form a bot script writes, in order with plain styles, as far as it reads, its CSS alone given to CBS', () => {
    const encoded = hex(new TextEncoder().encode('.a{content:"한"}'));
    const blocks: string[] = [];
    const cbs = (css: string) => `[${css}]`;
    expect(stripStyles(`x<style>.z{}</style><risu-style>${encoded}</risu-style>y<risu-style>${hex(new TextEncoder().encode('.b{}'))}zz2e63</risu-style><risu-style>2e6</risu-style>`, blocks, cbs)).toBe('xy');
    expect(blocks).toEqual(['.z{}', '[.a{content:"한"}]', '[.b{}]', '[.]']);
  });
});

describe('a message whose commands ran away', () => {
  it('shows as stored, its tags as written, and says the display stopped them', () => {
    const runaway = '{{settempvar::x::ab}}' + '{{settempvar::x::{{gettempvar::x}}{{gettempvar::x}}}}'.repeat(24);
    const shown = display({ ...scope, messages: [message('a1', 'assistant', runaway), message('a2', 'assistant', 'The lamp.')] });
    expect(shown.texts).toEqual([runaway, 'The lamp.']);
    expect(shown.stopped).not.toBeNull();
  });
});

describe('the editDisplay pass', () => {
  it('stamps each message with the variables the chat starts from, so a pass run from other ones is not fresh', () => {
    const stamps = (variables: [string, string][]) => {
      const seen: string[] = [];
      display({ ...scope, variables }, undefined, (_version, _text, stamp) => (seen.push(stamp), null));
      return seen;
    };
    expect(stamps([['mood', 'calm']])).toEqual(stamps([['mood', 'calm']]));
    expect(stamps([['mood', 'calm']])).not.toEqual(stamps([['mood', 'angry']]));
  });
});

it('gives a sign of life per stage of each message, per CBS read, script and finish of it, and for the styles, and likewise per row a Lua pass patches', () => {
  const signs: string[] = [];
  onProgress((kind) => signs.push(kind));
  try {
    const pass = new DisplayPass({ ...scope, messages: [message('a', 'user', 'one'), message('b', 'assistant', 'two')] }, new Set(), () => null);
    expect(signs.splice(0).join(' ')).toBe('message cbs show cbs regex finish message cbs regex show cbs regex finish cbs regex styles');
    pass.patch([{ version: 'b', text: 'done', wrote: [] }]);
    expect(signs.join(' ')).toBe('show cbs regex finish styles');
  } finally {
    onProgress(() => {});
  }
});

it('finishes newest-first Lua patches like a full display, including variable history, boxes and CSS order', () => {
  const changed: ChatScope = { ...scope, messages: [
    { ...message('a', 'assistant', '{{setvar::hp::7}}BOX'), after: [['hp', '8']] },
    message('b', 'assistant', '{{setvar::hp::9}}BOX'),
  ] };
  const runaway = '{{settempvar::x::ab}}' + '{{settempvar::x::{{gettempvar::x}}{{gettempvar::x}}}}'.repeat(24);
  const values = new Map<string, string>([['b', runaway]]);
  const complete = new Set<string>();
  const lua: LuaDisplay = (id) => values.has(id) ? { text: values.get(id)!, wrote: [], fresh: complete.has(id) } : null;
  const take = new Set([1]);
  const pass = new DisplayPass(changed, take, lua);
  expect(pass.value.stopped).not.toBeNull();
  for (const [version, text] of [['b', '<style>.last { color: blue }</style>BOX {{getvar::hp}}'], ['a', '<style>.first { color: red }</style>BOX {{getvar::hp}}']]) {
    values.set(version!, text!);
    complete.add(version!);
    pass.patch([{ version: version!, text: text!, wrote: [] }]);
    expect(pass.value).toEqual(display(changed, take, lua));
  }
  expect(pass.value.texts[0]).toContain('8');
  expect(pass.value.texts[1]).toContain('9');
  expect(pass.value.pass).toBe(false);
  expect(pass.value.stopped).toBeNull();
});

describe('a translation', () => {
  const box = { id: 'box', name: 'box', find: '\\[(HP|체력) (\\d+)\\]', replace: '<style>.hp { color: red }</style><div class="hp">$1 $2</div>', stage: 'display' as const, flags: '<no_end_nl>' };
  const edit = { id: 'edit', name: 'edit', find: '여행자', replace: '나그네', stage: 'translation' as const, flags: null };
  const bot = { ...card, regex: [box, edit], background: '' };
  const translated = (translation: HistoryMessage['translation'], take: number[] = [], lua?: LuaDisplay) =>
    new DisplayPass({ ...scope, card: bot, packs: [bot], messages: [{ ...message('a', 'assistant', 'Hello, {{user}}. [HP 7]'), translation }] }, new Set(take), lua);

  it('of the source passes the translation scripts, then the display stage its message’s text passes, its box taken as the text’s is', () => {
    const { value } = translated({ text: '안녕, 여행자 {{user}}. [체력 7]', of: 'source' });
    expect(value.texts).toEqual(['Hello, jin. <div class="hp">HP 7</div>']);
    expect(value.translated).toEqual([{ text: '안녕, 나그네 jin. <div class="hp">체력 7</div>', boxes: [] }]);
    expect(value.css).toBe('.hp { color: red }');
    const taken = translated({ text: '안녕, 여행자. [체력 7]', of: 'source' }, [0]).value;
    expect(taken.translated).toEqual([{ text: '안녕, 나그네. ', boxes: [{ script: 0, html: '<div class="hp">체력 7</div>', at: 'bottom' }] }]);
    expect(readingOf(taken, 0, false)).toEqual(taken.translated[0]);
    expect(readingOf(taken, 0, true)).toEqual({ text: 'Hello, jin. ', boxes: [{ script: 0, html: '<div class="hp">HP 7</div>', at: 'bottom' }] });
  });

  it('of the displayed text is shown as it is through the translation scripts alone, no display script run over it again', () => {
    const { value } = translated({ text: '안녕, 여행자 {{user}}. <div class="hp">[HP 7]</div>' }, [0]);
    expect(value.translated).toEqual([{ text: '안녕, 나그네 {{user}}. <div class="hp">[HP 7]</div>', boxes: [] }]);
    expect(readingOf(value, 0, false)).toEqual({ text: value.translated[0]!.text, boxes: value.boxes[0] });
  });

  it('whose words a status script no longer matches keeps the box its message’s text drew', () => {
    const { value } = translated({ text: '안녕. [생명 7]', of: 'source' }, [0]);
    expect(readingOf(value, 0, false)).toEqual({ text: '안녕. [생명 7]', boxes: [{ script: 0, html: '<div class="hp">HP 7</div>', at: 'bottom' }] });
  });

  it('takes an editDisplay pass of its own beside its text’s, patched apart', () => {
    const asked: [string, string, boolean][] = [];
    const pass = translated({ text: '안녕. [체력 7]', of: 'source' }, [], (version, text, _stamp, translation) => (asked.push([version, text, translation]), null));
    expect(asked).toEqual([['a', 'Hello, jin. [HP 7]', false], ['a', '안녕. [체력 7]', true]]);
    expect(pass.work!.items.map(({ version, translated }) => [version, translated])).toEqual([['a', undefined], ['a', true]]);
    expect(pass.patch([{ version: 'a', text: '안녕! [체력 8]', wrote: [], translated: true }])).toMatchObject({ rows: [{ index: 0, text: '안녕! <div class="hp">체력 8</div>', translated: true }], pass: true });
    expect(pass.value.texts).toEqual(['']);
    expect(pass.patch([{ version: 'a', text: 'Hi. [HP 8]', wrote: [] }]).pass).toBe(false);
    expect([pass.value.texts[0], pass.value.translated[0]!.text]).toEqual(['Hi. <div class="hp">HP 8</div>', '안녕! <div class="hp">체력 8</div>']);
  });

  it('is displayed for the display stage only', () => {
    const messages = [{ ...message('a', 'assistant', 'Hello'), translation: { text: '안녕', of: 'source' as const } }];
    expect(renderChat('prompt', { ...scope, messages }).translated).toEqual([null]);
    expect(renderChat('display', { ...scope, messages }).translated).toEqual([{ text: '안녕', boxes: [], passed: true }]);
  });
});

describe('asset tags', () => {
  const smile = '11111111-1111-4111-8111-111111111111';
  const wave = '22222222-2222-4222-8222-222222222222';
  const clip = '33333333-3333-4333-8333-333333333333';
  const withAssets: ChatScope = { ...scope, assets: [{ id: smile, name: 'Smile.png', type: 'image/png' }, { id: wave, name: 'wave', type: 'image/png' }, { id: clip, name: 'clip', type: 'video/mp4' }], faces: { char: 'data:char', user: null } };
  const run = (text: string, stage: 'display' | 'prompt') => evaluate(text, contexts(withAssets, stage, null, '', null, null)({ seed: 's' }, new Map()));

  it('show a picture by name in any case, or the nearest name, on screen only, and list the names everywhere', () => {
    expect(run('{{img::smile.png}}|{{raw::smiling}}|{{image::none of these}}|{{source::char}}{{source::user}}', 'display')).toBe(
      `<img src="asset:${smile}"/>|asset:${smile}||data:char`,
    );
    expect(run('{{img::smile.png}} {{assetlist}}', 'prompt')).toBe('{{img::smile.png}} ["Smile.png","wave","clip"]');
  });

  it('show a video as Risu draws it, the asset tag choosing by what the file is', () => {
    expect(run('{{video::clip}}|{{video-img::clip}}|{{asset::clip}}|{{asset::wave}}', 'display')).toBe(
      `<video src="asset:${clip}" controls autoplay loop></video>|<video src="asset:${clip}" autoplay muted loop></video>|<video src="asset:${clip}" autoplay muted loop></video>\n|<img src="asset:${wave}"/>\n`,
    );
  });

  it('tell the names no asset answers, a near one aside, from messages and backgroundHTML', () => {
    const shown = display({ ...withAssets, messages: [message('a1', 'assistant', '{{img::smiel.png}}{{img::night_forest}}')], packs: [{ ...withAssets.packs[0]!, background: '{{raw::backdrop}}' }] });
    expect(shown.unfound).toEqual(['night_forest', 'backdrop']);
  });

  const night = '55555555-5555-4555-8555-555555555555';
  const kept: ChatScope = { ...withAssets, assets: [...withAssets.assets, { id: night, name: 'wave', type: 'image/png', use: 'background' }] };

  it('keep a background out of the asset tags and {{assetlist}}', () => {
    const shown = (text: string, stage: 'display' | 'prompt') => evaluate(text, contexts(kept, stage, null, '', null, null)({ seed: 's' }, new Map()));
    expect(shown('{{raw::wave}}', 'display')).toBe(`asset:${wave}`);
    expect(shown('{{assetlist}}', 'prompt')).toBe('["Smile.png","wave","clip"]');
  });

  it('draw {{bg}} in the backgroundHTML only, the character’s background asset apart as its picture, and nothing for it in a message', () => {
    const shown = display({ ...kept, messages: [message('a1', 'assistant', 'a{{bg::wave}}b')], packs: [{ ...withAssets.packs[0]!, background: '<div>{{bg::wave}}</div>' }] });
    expect(shown.picture).toBe(`asset:${night}`);
    expect(shown.background).toBe(`<div>${backdrop(`asset:${wave}`)}</div>`);
    expect(shown.texts[0]).toBe('ab');
    expect(display(withAssets).background).toBe('');
  });

  it('take the picture’s URL once the chat has it, and nothing before', () => {
    const shown = `<img src="asset:${smile}"><div style="background: url(asset:${wave})">`;
    expect(resolveAssets(shown, (_, id) => (id === smile ? 'blob:smile' : undefined))).toBe('<img src="blob:smile"><div style="background: url()">');
  });
});

describe('storyHtml', () => {
  it('shows each line as its own paragraph, with actions, bold and dialogue marked, and Korean marks read', () => {
    expect(storyHtml('*고개를 끄덕였다.*그리고 **굵게**\n"좋아."그리고 “네” 했다.', true)).toBe(
      '<p><em>고개를 끄덕였다.</em>그리고 <strong>굵게</strong></p>\n<p><mark risu-mark="quote2">&quot;좋아.&quot;</mark>그리고 <mark risu-mark="quote2">“네”</mark> 했다.</p>\n',
    );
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
