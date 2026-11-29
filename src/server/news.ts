import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.8.8',
  title: '플러그인 공유 기능이 추가됐어요',
  text: `## 플러그인 공유

- **링크로 게시**: 계정이 있으면 설정 › 플러그인에서 플러그인을 열고 메뉴의 '게시'를 누른 뒤, '바뀐 점'을 적어 '게시'를 누르면 링크가 만들어져요.
- **링크로 설치**: 링크를 열면 설치 전에 버전과 새로 요구하는 권한을 확인할 수 있고, '받기'를 눌러 내 계정에 설치할 수 있어요.
- **업데이트와 되돌리기**: 만든 사람이 '새 버전 게시'를 하면 링크로 받은 사람의 플러그인 화면에 새 버전 안내와 '업데이트' 버튼이 뜨고, 업데이트한 뒤 '이전 버전으로' 되돌릴 수 있어요.
- **게시 대상**: 내가 제작자인 플러그인만 게시할 수 있고, RisuAI 플러그인은 게시할 수 없지만 파일로 내보내기는 그대로 쓸 수 있어요.

## 웹 검색

- **채팅별 웹 검색**: 채팅 입력창 도구의 '웹 검색'에서 '웹 검색 허용'을 켜면 그 채팅에서 모델이 필요할 때 웹을 검색해 답하고, 기본은 꺼져 있어 채팅마다 따로 켤 수 있어요.
- **지원 연결과 사전 안내**: Anthropic, Google, OpenAI, OpenRouter 연결에서 모델 제공자의 검색을 쓸 수 있고, 검색을 못 하는 모델이면 보내기 전에 알려 줘요.
- **출처 확인과 요금**: 응답 정보에서 답변에 쓴 출처와 검색어, 검색 횟수를 볼 수 있고, 검색 요금은 제공자가 따로 매길 수 있어요.

## 음성 만들기

- **채팅 없이 음성 생성**: 설정 › 도구에 '음성 만들기'가 생겨 채팅 없이도 글을 넣고 음성 모델과 목소리를 골라 음성을 만들어 듣고 파일로 내보낼 수 있어요.

## 그 밖의 개선

- **화면 정규식 적용 전 번역**: 설정 › 번역 › 세부 설정에서 '화면 정규식 적용 전 번역'을 켜면 화면 정규식이 꾸미기 전 원문을 번역 모델에 보내고 번역문에 화면 정규식을 적용하며, 기본은 지금까지처럼 꺼져 있어요.
- **좁은 화면 보내기 버튼**: 휴대폰처럼 좁은 화면에서 캐시 표시 같은 전송 표시가 보내기 버튼을 화면 밖으로 밀어내던 문제를 고쳤어요.
- **전송 표시 한 줄 정리**: 입력창의 전송 표시가 여럿이면 아이콘과 숫자로 줄어들어 한 줄에 정리돼요.`,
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
