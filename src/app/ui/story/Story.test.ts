import { expect, it } from 'vitest';
import { cleanCss, formFields, groundRules, groundStyle, setStylesAside } from './Story';
import shadowCss from './Story.shadow.css?raw';

it("keeps the rule after an @import whose font URL holds a ;", () => {
  const css = "@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&display=swap');\n.vp{background:#ffffff;color:#222222}";
  expect(cleanCss(css, false)).toBe('@import none;\n.vp{background:#ffffff;color:#222222}');
});

it('reads the non-breaking spaces a bot indents its CSS with as spaces, as Risu’s parser drops them', () => {
  expect(cleanCss('\u00a0\u00a0.a { color: red }', false)).toBe('  .a { color: red }');
  expect(cleanCss("/* don't */\u00a0.a {}", false)).toBe("/* don't */ .a {}");
  expect(cleanCss('.a { content: "a\\\n\u00a0b" }', false)).toBe('.a { content: "a\\\n\u00a0b" }');
  expect(cleanCss('.a { content: "x\n\u00a0.b {}', false)).toBe('.a { content: "x\n .b {}');
  expect(cleanCss('[title="a\u00a0b"] { content: \'\u00a0\' }', false)).toBe('[title="a\u00a0b"] { content: \'\u00a0\' }');
});

it('takes an url( never closed to the end, in one pass however many follow', () => {
  expect(cleanCss('a{background:url(x.png)} b{background:url(https://e', false)).toBe('a{background:none} b{background:none');
  const start = performance.now();
  expect(cleanCss('url('.repeat(64 * 1024), false)).toBe('none');
  expect(performance.now() - start).toBeLessThan(200);
});

it('sets every style attribute of a tag aside and nothing inside a quoted value, in one pass over tags never closed', () => {
  expect(setStylesAside('<P STYLE="a" title="x style=y" style =b>style=c</p><br\nstyle=d>')).toBe('<P data-style="a" title="x style=y" data-style =b>style=c</p><br\ndata-style=d>');
  expect(setStylesAside('<i title="a>b" style="c"><b data-tip=\'<u style="d">\'class="e"style="f"/style=g/style=h><s style>')).toBe('<i title="a>b" data-style="c"><b data-tip=\'<u style="d">\'class="e"data-style="f"/data-style=g/style=h><s style>');
  const start = performance.now();
  for (const unclosed of ['<div title="' + '<b '.repeat(64 * 1024), '<a "'.repeat(64 * 1024), '<a ' + '= '.repeat(64 * 1024), '<a style=x '.repeat(64 * 1024)]) setStylesAside(unclosed);
  expect(performance.now() - start).toBeLessThan(200);
});

it("lets any rule of the bot's beat the story's own looks", () => {
  const open = shadowCss.indexOf('@layer {');
  let close = shadowCss.indexOf('{', open);
  for (let depth = 1; depth > 0; ) {
    const char = shadowCss[++close];
    if (char === '{') depth++;
    if (char === '}') depth--;
  }
  const unlayered = shadowCss.slice(0, open) + shadowCss.slice(close + 1);
  expect(shadowCss.slice(open, close)).toContain('mark[risu-mark]');
  expect(unlayered).not.toMatch(/\bem\b|mark\[|margin|max-width/);
});

const rule = (selectorText: string, declarations: Record<string, string>, important: string[] = []) => {
  const values = new Map(Object.entries(declarations));
  const priorities = new Map(important.map((name) => [name, 'important']));
  const style = {
    getPropertyValue: (name: string) => values.get(name) ?? '',
    getPropertyPriority: (name: string) => priorities.get(name) ?? '',
    setProperty: (name: string, value: string, priority = '') => void (values.set(name, value), priorities.set(name, priority)),
    removeProperty: (name: string) => (values.delete(name), ''),
  };
  return { selectorText, style, values, priorities };
};

it('hides a drawer parked off the screen by its own width until the rule that slides it in, across the message, and leaves a peeking tab shown', () => {
  const panel = rule('.settings-panel', { position: 'fixed', top: '0', width: '33%', height: '100vh', right: '-33%' });
  const opened = rule('.settings-panel[class*="opened"]', { right: '0' });
  const tab = rule('.tab', { position: 'fixed', top: '64%', right: '-23px' });
  groundRules([panel, { cssRules: [opened] }, tab]);
  expect(Object.fromEntries(panel.values)).toEqual({ inset: 'auto', position: 'absolute', visibility: 'hidden' });
  expect(panel.priorities.get('inset')).toBe('important');
  expect(Object.fromEntries(opened.values)).toEqual({ right: '0', position: 'relative', visibility: 'visible' });
  expect(Object.fromEntries(tab.values)).toEqual({ inset: 'auto', position: 'relative' });
});

it('takes a drawer parked past its max-width for one off the screen, whatever unit its width is in', () => {
  const panel = rule('.aff-panel', { position: 'fixed', top: '0', right: '-560px', width: '33%', 'min-width': '520px', 'max-width': '520px', height: '100vh' });
  const opened = rule('#aff-toggle:checked ~ .aff-panel', { right: '0' });
  const peeking = rule('.peek', { position: 'fixed', right: '-40px', width: '33%', 'max-width': '520px' });
  groundRules([panel, opened, peeking]);
  expect(Object.fromEntries(panel.values)).toEqual({ inset: 'auto', position: 'absolute', visibility: 'hidden', 'min-width': '520px', 'max-width': '520px' });
  expect(Object.fromEntries(opened.values)).toEqual({ right: '0', position: 'relative', visibility: 'visible' });
  expect(Object.fromEntries(peeking.values)).toEqual({ inset: 'auto', position: 'relative', width: '33%', 'max-width': '520px' });
});

it('sets a fixed box\'s offsets back whatever rule gives them, grounds what a bot says of it in rules apart from the one that fixes it, and takes a drawer closed by a slide or left unseen out of the flow until its rule opens it', () => {
  const fab = rule('.side-fab', { position: 'fixed', right: '18px', width: '46px' });
  const fabTop = rule('.side-fab', { top: '286px' });
  const fabHover = rule('.side-fab:hover', { transform: 'scale(1.08)' });
  const fabMark = rule('.side-fab::before', { top: '2px', transform: 'translateX(100%)' });
  const card = rule('.side-card', { position: 'fixed', right: '76px', top: '286px', height: 'min(760px, calc(100dvh - 302px))', opacity: '0', visibility: 'hidden' });
  const drawer = rule('.side-wrap .side-card', { top: '0', right: '0', bottom: '0', height: '100dvh', transform: 'translateX(100%)', opacity: '1', visibility: 'hidden' });
  const open = rule('.side-wrap #side-toggle:checked ~ .side-card', { transform: 'translateX(0)', visibility: 'visible' });
  const backdrop = rule('.side-backdrop', { position: 'fixed', top: '0', right: '0', bottom: '0', left: '0', opacity: '0' });
  const backdropOpen = rule('#side-toggle:checked ~ .side-backdrop', { opacity: '1' });
  const toast = rule('.toast', { position: 'fixed', bottom: '20px', opacity: '0', animation: 'rise 1s forwards' });
  const phone = rule('.side-card', { position: 'static', top: '4px' });
  const tag = rule('.side-wrap > label', { position: 'fixed', left: '4px' });
  const tagged = rule('.note label', { top: '6px' });
  groundRules([fab, fabTop, fabHover, fabMark, card, drawer, open, backdrop, backdropOpen, toast, phone, tag, tagged]);
  expect(Object.fromEntries(fab.values)).toEqual({ inset: 'auto', position: 'relative', width: '46px' });
  expect(Object.fromEntries(fabTop.values)).toEqual({ top: '286px' });
  expect(Object.fromEntries(fabHover.values)).toEqual({ transform: 'scale(1.08)' });
  expect(Object.fromEntries(fabMark.values)).toEqual({ top: '2px', transform: 'translateX(100%)' });
  expect(Object.fromEntries(card.values)).toEqual({ inset: 'auto', position: 'absolute', height: 'min(760px, calc(100dvh - 302px))', opacity: '0', visibility: 'hidden' });
  expect(Object.fromEntries(drawer.values)).toEqual({ top: '0', right: '0', bottom: '0', position: 'absolute', opacity: '1', visibility: 'hidden' });
  expect(Object.fromEntries(open.values)).toEqual({ position: 'relative', visibility: 'visible' });
  expect(Object.fromEntries(backdrop.values)).toEqual({ position: 'absolute', top: '0', left: '0', width: '100%', height: '100%', opacity: '0' });
  expect(Object.fromEntries(backdropOpen.values)).toEqual({ opacity: '1' });
  expect(Object.fromEntries(toast.values)).toEqual({ inset: 'auto', position: 'relative', opacity: '0', animation: 'rise 1s forwards' });
  expect(Object.fromEntries(phone.values)).toEqual({ position: 'static', top: '4px' });
  expect(Object.fromEntries(tagged.values)).toEqual({ top: '6px' });
});

it('lays a screen backdrop over the message, and reads vw against the message in widths only', () => {
  const backdrop = rule('.sys-backdrop', { position: 'fixed', top: '0', left: '0', width: '100vw', height: '100vh', 'z-index': '980' });
  const dialog = rule('.dialog', { position: 'fixed', top: '0', right: '0', bottom: '0', left: '0', width: '300px' });
  const box = rule('.box', { width: 'min(94vw, 700px)', 'max-width': '.5vw', 'min-width': 'var(--width-100vw, 80vw)', 'font-size': '2vw' }, ['width']);
  const drawer = rule('.drawer', { position: 'fixed', top: '0', right: '-100vw', width: '100vw', height: '100vh' });
  groundRules([backdrop, dialog, box, drawer]);
  expect(Object.fromEntries(backdrop.values)).toEqual({ position: 'absolute', top: '0', left: '0', width: '100%', height: '100%', 'z-index': '980' });
  expect(Object.fromEntries(dialog.values)).toEqual({ inset: 'auto', position: 'relative', width: '300px' });
  expect(Object.fromEntries(box.values)).toEqual({ width: 'min(94cqw, 700px)', 'max-width': '.5cqw', 'min-width': 'var(--width-100vw, 80cqw)', 'font-size': '2vw' });
  expect(Object.fromEntries(drawer.values)).toEqual({ inset: 'auto', position: 'absolute', visibility: 'hidden' });
  expect(box.priorities.get('width')).toBe('important');
});

it("reads a form's fields as Risu does, a name given again as a list, and __proto__ as a field", () => {
  const fields = formFields([['who', 'Jin'], ['pick', 'a'], ['pick', 'b'], ['pick', 'c'], ['__proto__', 'x']]);
  expect(fields).toEqual({ who: 'Jin', pick: ['a', 'b', 'c'], ['__proto__']: 'x' });
  expect(Object.getPrototypeOf(fields)).toBe(Object.prototype);
});

it('cleans and grounds an inline style a bot repeats only once, and grounds again one that grounding changes', () => {
  const styled = (written: string) => {
    let reads = 0;
    const style = {
      cssText: '',
      getPropertyValue: (property: string) => {
        reads++;
        return new Map(style.cssText.split(';').map((declaration) => declaration.split(':').map((part) => part.trim()) as [string, string])).get(property) ?? '';
      },
      getPropertyPriority: () => '',
      setProperty() {},
      removeProperty: () => '',
    };
    return { element: { style, getAttribute: () => written, removeAttribute() {} } as unknown as HTMLElement, reads: () => reads };
  };
  const [first, again] = [styled('color: red; background: url(https://e/a.png)'), styled('color: red; background: url(https://e/a.png)')];
  groundStyle(first.element, false);
  groundStyle(again.element, false);
  expect(again.element.style.cssText).toBe('color: red; background: none');
  expect([first.reads() > 0, again.reads()]).toEqual([true, 0]);
  const [fixed, fixedAgain] = [styled('position: fixed'), styled('position: fixed')];
  groundStyle(fixed.element, false);
  groundStyle(fixedAgain.element, false);
  expect(fixedAgain.reads()).toBe(fixed.reads());
  const veiled = styled('color: red; background: url(data:,a)');
  groundStyle(styled('color: red; background: url(data:,a)').element, false);
  groundStyle(veiled.element, true);
  expect([veiled.element.style.cssText, veiled.reads() > 0]).toEqual(['color: red; background: none', true]);
});
