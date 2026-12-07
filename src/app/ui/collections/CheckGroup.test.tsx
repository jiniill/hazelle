import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { CheckGroup } from './CheckGroup';

const rows = [{ id: 'a', label: '하나' }, { id: 'b', label: '둘', tag: '한도 넘음' }];
const group = (checked: string[]) => renderToStaticMarkup(<CheckGroup label="기록" tag="항상 보냄" rows={rows} checked={new Set(checked)} onCheck={() => {}} />);

it('stands folded under a head that is ticked only when every row is, saying how many are while some are not', () => {
  const all = group(['a', 'b']);
  expect(all).toContain('checked=""');
  expect(all).not.toContain('선택');
  expect(all).not.toContain('하나');
  const some = group(['a', 'other']);
  expect(some).not.toContain('checked=""');
  expect(some).toContain('1개 선택');
  expect(some).toContain('항상 보냄');
  expect(some).toContain('aria-label="기록 2개"');
});
