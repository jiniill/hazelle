import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.8',
  title: '장기 기억이 한눈에 보기 쉬워졌어요',
  text: `## 장기 기억
- **이야기 속 지금**: 지금 어떤 상황인지 "현재 상태"에서 한눈에 볼 수 있어요.
- **지나온 이야기**: 그동안 있었던 일을 "지난 기록"에서 순서대로 읽을 수 있어요.
- **틀린 기억 고치기**: 잘못 적힌 줄은 눌러서 고칠 수 있어요.

## 기억으로 할 수 있는 일
- **긴 대화 새로 시작**: 대화가 길어지면 "이어가기"로 기억만 옮겨 비용 없이 새 채팅을 열 수 있어요.
- **중요한 기억 남기기**: 잊지 않았으면 하는 내용은 "로어북에 추가"로 캐릭터나 이 채팅에 계속 남겨 둘 수 있어요.
- **풀리지 않은 이야기**: 해결되지 않은 일에 "다음 응답에서 다루기"를 누르면 캐릭터가 다음 응답에서 꺼내 줘요.

## 그 밖의 개선
- **안드로이드 엔터 입력**: 안드로이드 폰에서 "로어북 키워드"를 키보드 엔터로 추가할 수 있어요.
- **기억 정리 끊김 해결**: "응답 최대 길이"를 짧게 설정해도 기억 정리가 중간에 끊기지 않아요.
- **큰 채팅 내보내기**: 채팅 용량이 너무 커서 내보내지 못할 때 이유를 알려 줘요.`,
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
