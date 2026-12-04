import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.6',
  title: '토글 기본값을 채팅 화면에서 바로 저장할 수 있어요',
  text: `## 토글 기본값 바로 저장하기

- **편집 화면 없이 바로 저장**: 토글에서 값을 바꾸면 생기는 "기본값으로 저장" 버튼으로 켜고 끄기, 선택, 텍스트 기본값을 바로 바꿀 수 있어요.
- **다른 채팅에도 자동 적용**: 저장한 기본값은 따로 설정하지 않은 다른 채팅과 캐릭터에도 적용되고, 직접 바꿔 둔 곳은 그대로 유지돼요.
- **실수해도 바로 되돌리기**: 확인 창 없이 바로 저장되고, 알림에서 "되돌리기"를 누르면 이전 기본값으로 돌아가요.`,
};

// Once per version: a restart finds the post there. Nothing before an operator exists, since the operator writes it.
export function publishNews(db: DatabaseSync, version: string | null, news: ReleaseNews | null, now: number) {
  if (version === null || news === null || news.version !== version) return;
  db.prepare(
    `INSERT INTO posts (account_id, title, text, category, version, visibility, created_at)
     SELECT operator_account, ?, ?, 'news', ?, 'public', ? FROM installation
     WHERE operator_account IS NOT NULL AND NOT EXISTS (SELECT 1 FROM posts WHERE category = 'news' AND version = ?)`,
  ).run(news.title, news.text, version, now, version);
}
