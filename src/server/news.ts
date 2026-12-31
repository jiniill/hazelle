import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.20',
  title: '삭제·설정·메뉴 조작이 더 편해졌어요',
  text: `## 답과 글

- **답 버전 골라 삭제**: 다시 생성한 답에서 '이 버전만 삭제'로 지금 보는 버전만 지우면 다른 버전과 이어지는 이야기가 남고, 되돌리기도 돼요.
- **수정 중인 글 유지**: 메시지를 고치다가 Esc를 누르거나 채팅을 나가도 고치던 글이 남고, '취소'를 눌러야 버려져요.
- **키 오류 해결**: 키가 틀려 답을 못 받으면 '키 바꾸기'로 새 키를 넣거나, '다른 모델로'에서 고른 모델로 답을 다시 받을 수 있어요.

## 휴대폰 채팅

- **프롬프트와 모델 표시**: 제목 아래에 지금 쓰는 프롬프트와 모델 이름이 보여요.
- **정리된 메뉴와 제목**: 채팅 이름 바꾸기는 '⋯' 메뉴의 '채팅 관리' 안에 있고, 제목을 누르면 캐릭터가 열려요.

## 설정

- **이 채팅 설정 유지**: 채팅에서 연 설정은 다른 메뉴에 다녀와도 '공용'으로 바뀌지 않고 계속 '이 채팅' 설정으로 남아요.
- **비밀번호 변경**: '설정 › 계정'에 '비밀번호 변경'이 생겼고, 바꾸면 다른 기기에서는 로그아웃돼요.

## 그 밖의 개선

- **여러 개 한꺼번에 삭제**: 캐릭터와 로어북 항목을 여러 개 골라 지우고 한 번에 되돌릴 수 있어요.
- **배경 위 글 읽기**: 밝은 화면에 어두운 배경 이미지를 써도 잘 읽히게 글 뒤에 은은한 바탕이 깔려요.`,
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
