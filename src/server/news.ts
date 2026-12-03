import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.5',
  title: '더 많은 RisuAI 플러그인을 헤이젤에서 쓸 수 있어요',
  text: `## 채팅 화면의 RisuAI 플러그인

- **응답 아래 상자 표시**: Asset Maid의 이미지 버튼처럼 응답 아래에 붙는 플러그인 상자가 이제 메시지 바로 아래에 나와요.
- **상자 접기와 숨기기**: 상자 위 플러그인 이름 줄의 버튼으로 접어 두거나, 메시지의 ⋯ 메뉴 "이 채팅에서 상자 숨기기"로 그 채팅에서 가릴 수 있어요.
- **입력창 위 전용 패널**: 플러그인이 채팅 입력창 바로 위에 자기만의 패널을 띄울 수 있어요.
- **응답 중 플러그인 도구 사용**: 모델이 응답을 쓰는 동안 플러그인의 도구를 바로 불러 쓸 수 있어요.

## 요청 수정과 플러그인 연동

- **보내기 직전 요청 바꾸기**: 캐시 표시를 넣는 등 모델에 보내기 직전 내용을 바꾸는 플러그인을 권한 "요청 원문 바꾸기"로 허용해 쓸 수 있어요.
- **실제 보낸 요청 확인**: 플러그인이 바꾼 실제 내용은 응답 정보의 "요청 원문"에서 그대로 볼 수 있어요.
- **요청을 바꾼 플러그인 표시**: 플러그인이 요청을 바꿨다면 응답 정보의 캐시 탭에서 그 플러그인 이름을 확인할 수 있어요.
- **요청·응답 기록 읽기**: 권한 "요청·응답 기록 읽기"를 켜면 플러그인이 채팅의 모델 요청과 응답을 읽을 수 있고, 연결한 키는 절대 읽히지 않아요.
- **플러그인끼리 내용 주고받기**: 세트로 함께 쓰는 플러그인은 권한 "다른 플러그인과 내용 주고받기"를 켜면 서로 내용을 주고받을 수 있어요.

## 이미 설치한 플러그인 그대로 쓰기

- **다시 가져올 필요 없음**: 이미 설치한 플러그인도 다시 가져오지 않고 새 기능을 바로 쓸 수 있고, 새 권한이 필요하면 채팅을 열 때 한 번만 물어봐요.
- **미지원 알림 감소**: 지원하는 기능이 넓어져 알림 "지원하지 않는 기능을 썼어요"가 훨씬 덜 떠요.

## 그 밖의 개선

- **브라우저 번역 중 화면 유지**: 크롬 브라우저의 페이지 번역을 켠 채로 써도 채팅 화면이 더 이상 꺼지지 않아요.
- **업데이트 후 자동 새로고침**: 업데이트 전부터 열어 둔 탭에서 새 화면을 열지 못하면 화면 "화면을 열지 못했어요"에서 멈추지 않고 새 버전으로 자동 새로고침돼요.
- **새로고침 후 채팅 멈춤 해결**: 메시지에 적힌 이미지 때문에 새로고침 직후 멈추던 채팅이 이제 다시 열려요.
- **사용 불가 연결 미리 안내**: 손님처럼 지금 쓸 수 없는 연결은 키를 묻기 전에 먼저 알려 줘요.
- **개인정보 처리방침 변경**: 자동 진단 항목에 플러그인이 메시지 아래에 띄운 상자 수가 추가되고, 바뀐 개인정보 처리방침은 2026년 12월 3일부터 적용돼요.`,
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
