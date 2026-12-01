import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.3',
  title: '더 많은 RisuAI 플러그인을 쓸 수 있어요',
  text: `## RisuAI 플러그인 호환 확대

- **채팅 화면과 메시지 읽기**: 가져온 RisuAI 플러그인이 RisuAI 방식 그대로 채팅 화면과 메시지를 찾아 변화를 지켜볼 수 있고, 복사본만 읽어 앱 화면을 바꾸지는 못해요.
- **창 위치 맞추기**: 채팅 화면과 메시지, 봇이 HTML로 표시한 요소의 위치를 전달해 플러그인이 채팅 위에 띄우는 창이 알맞은 자리에 놓여요.
- **메시지 안 버튼 클릭**: 채팅 메시지를 누르면 플러그인에 전달돼, 플러그인 모듈이 메시지 안에 그린 버튼이 바로 반응해요.
- **앱 테마 반영**: 앱의 색상과 다크·라이트 테마를 플러그인에 알려줘 화면 분위기에 맞게 그려져요.
- **Omni Nexus 실행 확인**: 예를 들어 Omni Nexus는 이제 설치하고 모듈을 만들어 메시지 버튼 표시와 패널 열기까지 실행돼요.

## 새 플러그인 권한과 모듈 관리

- **다른 채팅 읽기**: 허용하면 플러그인이 다른 채팅의 목록과 내용을 읽기 전용으로만 확인할 수 있어요.
- **모듈 만들고 켜기**: 허용하면 플러그인이 모듈을 만들어 모든 채팅에 항상 켜기로 설정하고, 직접 만든 모듈만 수정할 수 있어요.
- **권한 관리**: 플러그인을 가져올 때 묻는 권한은 설정 › 플러그인에서 바꿀 수 있고, 이미 가져온 플러그인을 다시 가져오면 새 권한으로 안내해요.
- **플러그인 모듈 확인**: 플러그인이 만든 모듈도 설정 › 모듈 목록에 함께 보이며, 상세 화면의 만든 플러그인 항목에서 출처를 확인할 수 있어요.

## 플러그인 개발자용 API

- **채팅 읽기 API**: \`//@uses chats\`를 선언하면 \`hazelle.chats(characterId)\`와 \`hazelle.read(chatId)\`로 캐릭터의 채팅 목록과 내용을 읽을 수 있어요.
- **모듈 관리 API**: \`//@uses modules\`를 선언하면 \`hazelle.saveModule(file, pictures)\`로 모듈 JSON을 만들거나 덮어쓰고, \`hazelle.modules()\`와 \`hazelle.setModuleAlways(id, on)\`으로 만든 모듈을 조회하거나 항상 켜기로 설정할 수 있어요.

## 그 밖의 개선

- **미지원 기능 안내**: 플러그인을 가져온 뒤 지원하지 않는 기능 목록을 이전보다 구체적으로 알려줘요.
- **자동 진단 항목 추가**: 자동 진단 리포트에 플러그인의 미지원 기능과 파일 읽기 실패 사유가 함께 담기며, 플러그인 이름은 전송되지 않아요.
- **개인정보 처리방침 개정**: 자동 진단 항목 추가에 맞춰 개인정보 처리방침을 업데이트했으며, 2026년 12월 1일부터 적용돼요.`,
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
