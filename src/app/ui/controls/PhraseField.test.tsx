import { act, useEffect, type RefObject } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { probeRoot } from '../probe';
import { PhraseField } from './PhraseField';

afterEach(() => vi.unstubAllGlobals());

function probe() {
  const root = probeRoot();
  const field = { value: '' };
  const change = vi.fn();
  const flush = vi.fn();
  let input!: { ref: RefObject<typeof field>; onBlur: () => void; onKeyDown: (event: { key: string; nativeEvent: { isComposing: boolean; keyCode: number }; preventDefault: () => void }) => void };
  function Probe({ phrases }: { phrases: string[] }) {
    useEffect(() => () => flush(), []);
    input = PhraseField({ label: '키워드', phrases, onChange: change }).props.children[1].props;
    input.ref.current = field;
    return null;
  }
  const render = (phrases: string[]) => act(() => root.render(<Probe phrases={phrases} />));
  render(['a']);
  return { field, change, flush, render, blur: () => input.onBlur(), enter: (isComposing: boolean) => input.onKeyDown({ key: 'Enter', nativeEvent: { isComposing, keyCode: 13 }, preventDefault() {} }), close: () => act(() => root.unmount()) };
}

it('commits once across composing Enter, Enter, blur and closing, preserving spaces', () => {
  const p = probe();
  p.field.value = '  끝 말  ';
  p.enter(true);
  expect(p.change).not.toHaveBeenCalled();
  p.enter(false);
  p.blur();
  p.close();
  expect(p.change).toHaveBeenCalledExactlyOnceWith(['a', '  끝 말  ']);
});

it('commits on blur except blanks and duplicates', () => {
  const p = probe();
  for (const draft of [' ', 'a', 'b']) {
    p.field.value = draft;
    p.blur();
  }
  expect(p.change).toHaveBeenCalledExactlyOnceWith(['a', 'b']);
  p.close();
});

it('adds to the latest phrases before the editor flushes when the panel disappears without blur', () => {
  const p = probe();
  p.field.value = 'b';
  p.render(['a', 'c']);
  expect(p.change).not.toHaveBeenCalled();
  p.close();
  expect(p.change).toHaveBeenCalledExactlyOnceWith(['a', 'c', 'b']);
  expect(p.change).toHaveBeenCalledBefore(p.flush);
});

it('labels the add input before the chips only when standing as a field', () => {
  const draw = (showLabel: boolean) => renderToStaticMarkup(<PhraseField label="태그" showLabel={showLabel} phrases={['판타지']} onChange={vi.fn()} />);
  expect(draw(true)).toMatch(/<label[^>]*for="([^"]+)">태그<\/label>.*판타지.*<input[^>]*id="\1"/);
  expect(draw(false)).not.toContain('<label');
});

it('allows an exact face and a custom prompt independently of the label', () => {
  const draw = (exact: boolean, placeholder?: string) => renderToStaticMarkup(<PhraseField label="키워드" exact={exact} placeholder={placeholder} phrases={['a']} onChange={vi.fn()} />);
  expect(draw(false)).toContain('placeholder="입력 후 Enter"');
  expect(draw(true, '키워드 입력 후 Enter')).toContain('placeholder="키워드 입력 후 Enter"');
  expect(draw(true)).not.toBe(draw(false));
});
