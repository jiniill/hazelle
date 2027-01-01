import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.22',
  title: '로어북 편집 화면이 새로워졌어요',
  text: `## 로어북 편집

- **보기 쉬운 목록**: 좁은 화면에서도 항목 이름이 잘 보이고, '등장인물 › 사천왕' 같은 폴더는 단계별로 접혀 보여요.
- **넓게 쓰는 편집 창**: 휴대폰과 채팅 옆 패널에서 항목을 누르면 화면 가득 열려 내용을 편하게 쓸 수 있어요.
- **간단해진 사용 설정**: 항목을 언제 쓸지 '키워드 감지', '항상', '꺼짐' 셋 중 하나로 골라요.

## 검색과 정리

- **내용까지 찾는 검색**: 이름과 키워드뿐 아니라 내용까지 찾고, 찾은 말의 앞뒤도 함께 보여 줘요.
- **여러 항목 한 번에 정리**: '⋯'의 '선택'에서 항목이나 폴더를 골라 옮기기, 설정 변경, 삭제를 한 번에 해요.
- **폴더와 전체 삭제**: '폴더와 항목 삭제'와 '항목과 폴더 모두 삭제'가 생겼고, '되돌리기' 한 번으로 모두 살릴 수 있어요.

## 그 밖의 개선

- **되돌리기 다시 시도**: 여러 개를 지운 뒤 '되돌리기'가 실패해도 알림이 남아 '다시 시도'를 누를 수 있어요.
- **점검에서 바로 열기**: '점검' 화면에서 로어북 항목의 '편집'을 누르면 바로 그 항목이 열려요.`,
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
