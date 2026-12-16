import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.11',
  title: '더 많은 Risu 플러그인을 쓸 수 있어요',
  text: `## Risu 플러그인으로 할 수 있는 일
- **자동식질 플러그인 사용**: 플러그인 설정에서 "외부 연결"을 켜면 Risu에서 쓰던 "RISU MANGA U 자동식질" 플러그인을 쓸 수 있어요.
- **내 컴퓨터 AI 연결**: 플러그인 설정의 "이 기기의 서비스"에서 주소를 허용하면 내 컴퓨터의 AI 프로그램도 Risu 플러그인과 연결할 수 있어요.
- **채팅 번역 바꾸기**: "번역 요청과 결과 바꾸기"를 켜면 원문과 번역문을 나란히 보여 주는 등 Risu 플러그인으로 채팅 번역을 바꿀 수 있어요.
- **채팅에 이미지 넣기**: "채팅에 이미지 저장"을 켜면 Risu 플러그인이 만든 이미지를 채팅에 바로 넣을 수 있어요.
- **주의할 점**: "외부 연결"을 켜면 플러그인이 대화 내용을 외부로 보낼 수 있으니 믿을 수 있는 플러그인만 켜 주세요.

## 그 밖의 개선
- **플러그인 문제 확인**: 플러그인이 잘 안 될 때 무엇이 막혔고 어떻게 하면 되는지 플러그인 설정의 "호환성 점검"에서 볼 수 있어요.
- **저장된 파일 정리**: 플러그인이 저장해 둔 큰 파일을 "플러그인이 저장한 파일"에서 확인하고 지울 수 있어요.
- **긴 대화 캐시 유지 개선**: 컨텍스트 한도가 찰 때 오래된 메시지가 전보다 조금 일찍 빠질 수 있지만, 캐시가 덜 자주 깨져 입력 비용이 줄어들 수 있어요.`,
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
