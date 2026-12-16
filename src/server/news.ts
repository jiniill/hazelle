import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.11',
  title: 'Risu 플러그인 호환성 개선',
  text: `## Risu 플러그인 개선
- **RISU MANGA U 자동식질**은 '외부 연결'을 켜면 모델 파일을 받아 쓸 수 있고, 대화 내용이 외부로 전송될 수 있어요.
- **이 기기의 서비스**에서 주소를 허용하면 '외부 연결'을 켠 플러그인이 실시간 응답을 받고 그 주소의 모든 경로에서 데이터를 수정·삭제할 수 있어요.
- **번역 요청과 결과 바꾸기**를 켜면 플러그인이 채팅 번역의 원문·지침·결과를 읽고 바꿔 원문과 번역문을 함께 보여 줄 수 있어요.
- **채팅에 이미지 저장**을 켜면 계정 이미지 공간을 쓰며, 모델에 보내려면 '가져온 이미지도 보내기'가 필요해요.

## 그 밖의 개선
- **플러그인이 저장한 파일**에서 내려받은 파일을 삭제할 수 있으며, 모든 기기에서 사라져요.
- **호환성 점검**과 '실행 기록'에서 실행 중 막힌 기능과 해결 방법을 볼 수 있어요.`,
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
