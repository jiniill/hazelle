import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.9',
  title: '긴 채팅 성능을 최적화했어요',
  text: `## 긴 채팅 성능 개선
- **긴 대화 열기와 스크롤** 중에 화면 끊김이 줄었어요.
- **메시지 입력 반응**이 빨라져 대화가 쌓인 채팅에서 글자가 밀리거나 버벅이는 일이 줄었어요.
- **요청 기록 저장** 때문에 응답을 주고받은 뒤 화면과 입력이 잠깐 멈추는 현상이 줄었어요.

## 그 밖의 개선
- **읽던 위치**가 휴대폰 키보드나 화면 회전, ‘원문 보기’ 전환 때 밀리던 문제를 고쳤어요.
- **동작 줄이기**를 켠 기기에서 긴 채팅을 열면 맨 아래까지 한 번에 이동하도록 고쳤어요.`,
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
