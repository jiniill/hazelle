import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { STARTER_CHARACTER_ID } from '../../model/library';
import { Welcome } from './HomeScreen';

vi.mock('../session', () => ({
  useLibrary: () => ({ characters: [{ id: STARTER_CHARACTER_ID, chats: [], character: { card: { name: '아린' } } }] }),
  useConnections: () => [], useChats: () => [],
}));
vi.mock('../common/Tutorial', () => ({ useTutorials: () => ({ offered: [] }) }));
vi.mock('../common/GuestNotice', () => ({ GuestAgreement: () => null, GuestLine: () => null }));
vi.mock('../common/importing', () => ({ useImport: () => ({}) }));
vi.mock('./useCharacterActions', () => ({ useNewCharacter: () => vi.fn() }));

it('invites a start with the free route, Risu move and untouched starter together', () => {
  const home = renderToStaticMarkup(<Welcome />);
  expect(home).toContain('어떻게 시작할까요?');
  expect(home).toContain('OpenRouter에서 무료');
  expect(home).toContain('Risu에서 이사');
  expect(home).toContain('아린과 대화');
});
