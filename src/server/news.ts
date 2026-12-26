import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.15',
  title: '번역·삽화 프롬프트 토글을 쓸 수 있어요',
  text: `## 번역과 삽화에도 적용되는 토글
- **프롬프트 설정 반영**: "프롬프트"에서 만든 토글과 기본값이 번역과 삽화에도 반영돼요.
- **채팅에서 바로 켜고 끄기**: 채팅의 "토글"에 "번역 프롬프트"와 "삽화 프롬프트" 묶음이 생겨 대화하면서 켜고 끌 수 있어요.

## 방해 없이 읽는 긴 메시지
- **읽기 진행 표시 끄기**: 긴 메시지를 읽을 때 왼쪽에 보이는 선이 거슬린다면 "디스플레이" 설정에서 끌 수 있어요.

## 그 밖의 개선
- **더 빨라진 봇과 프롬프트**: 봇과 프롬프트에 쓰이는 문법을 전보다 빠르게 처리하고, 중간에 멈추던 문제도 고쳤어요.`,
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
