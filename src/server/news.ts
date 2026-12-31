import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.19',
  title: 'Vertex AI Deferred 기능이 추가되었어요.',
  text: `## Vertex AI Deferred 할인

- **대화 토큰 요금 반값**은 Vertex AI 글로벌 지원 모델의 '할인 받기'에서 Deferred를 직접 고르면 적용돼요.
- **기다리는 시간**이 길 수 있지만 스트리밍을 켜면 기다림이 끝난 뒤 생성되는 대로 읽을 수 있어요.
- **요청과 응답은 7일간** Google이 보관하니 Deferred를 고르기 전에 이 조건을 꼭 확인해 주세요.

## 새 응답 표시와 알림

- **캐릭터와 채팅 목록**에 다른 채팅의 새 응답 점이 표시되고 자동 번역 중에는 번역이 끝나야 나타나요.
- **Alt+N 단축키**만 누르면 아직 안 읽은 응답을 먼저 도착한 순서대로 열어 볼 수 있어요.
- **응답 도착 팝업만** 기본으로 꺼졌으니 원하면 '소리와 알림'에서 '새 응답 알림'을 켜서 다시 볼 수 있어요.`,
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
