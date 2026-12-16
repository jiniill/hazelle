import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ToolSetting } from './ToolSetting';

vi.mock('../session', () => ({ useSession: () => ({}) }));
vi.mock('./useAutosave', () => ({ useAutosave: () => ({ unsaved: {} }) }));

it('asks for an integer where a Risu plugin takes only those, and takes a decimal elsewhere', () => {
  const shown = (value: number, whole: boolean) => renderToStaticMarkup(<ToolSetting module="m" field={{ key: 'heat', type: 'number', label: 'Heat' }} value={value} whole={whole} />);
  expect(shown(0.5, true)).toContain('정수를 입력해 주세요.');
  expect(shown(7, true)).not.toContain('입력해 주세요.');
  expect(shown(0.5, false)).not.toContain('입력해 주세요.');
});
