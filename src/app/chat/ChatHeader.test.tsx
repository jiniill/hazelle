import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ChatHeaderActions } from './ChatHeader';
import type { OpenChat } from './useChat';

const device = { wide: false, fine: false };
vi.mock('../session', () => ({
  useSession: () => ({ tools: { items: () => [{ id: 'one', label: '플러그인 동작' }] } }),
  useToolFrames: () => [],
  useRemembering: () => ({ failed: new Set(['chat']), indexing: new Map() }),
}));
vi.mock('../common/NoticesBox', () => ({ useWaitingNotices: () => 2 }));
vi.mock('./ChatFolderMenu', () => ({ useChatFolders: () => ({ index: { folders: [] } }) }));
vi.mock('./ChatCastMenu', () => ({ ChatCastMenu: () => null }));
vi.mock('../ui', async (original) => ({
  ...await original<typeof import('../ui')>(),
  useWide: () => device.wide,
  hasFinePointer: () => device.fine,
  useMenuOpener: () => ({ onClick: vi.fn() }),
  Menu: () => null,
  MoreMenu: ({ dot, children }: { dot: boolean; children: ReactNode }) => <>{dot && '●'}{children}</>,
}));

it('keeps attention, reading actions and plugin rows ahead of deletion with management and details folded', () => {
  const chat = {
    id: 'chat', item: { id: 'chat', chat: {} }, cast: [], features: { memory: true }, toggles: {}, states: [],
    place: {}, tools: [{ module: 'plugin', manifest: { displayName: '테스트' } }], actions: { flipToggles: vi.fn(), flipSettings: vi.fn(), star: vi.fn(), drop: vi.fn(), bookmarks: vi.fn(), openSearch: vi.fn() },
  } as unknown as OpenChat;
  const draw = () => renderToStaticMarkup(<ChatHeaderActions chat={chat} />).replace(/<[^>]+>/g, '');
  expect(draw()).toMatch(/●채팅 설정새 채팅즐겨찾기알림.*2개검색북마크장기 기억정리 실패등장인물읽기 설정채팅 관리세부 기능플러그인 동작테스트이 채팅 삭제$/);
  expect(draw()).not.toMatch(/단축키|이름 바꾸기|점검/);
  device.wide = device.fine = true;
  expect(draw()).toMatch(/●검색.*정리 실패.*단축키.*이 채팅 삭제$/);
});
