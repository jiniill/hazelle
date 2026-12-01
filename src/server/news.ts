import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.2',
  title: '플러그인 API가 훨씬 넓어졌어요',
  text: `## 플러그인 제작자용

- **이미지 모델 확인**: \`chat.setup().illustrate.model\`로 현재 채팅에서 쓰는 이미지 모델과 샘플러 정보를 읽을 수 있어요.
- **이미지 생성 옵션**: \`chat.draw\`에 제공자 고유의 \`options\`를 그대로 넘길 수 있고, 캐릭터 \`center\`를 비우면 모델이 배치를 직접 정해요.
- **웹 검색 응답**: \`chat.model(..., { search: true })\`로 제공자의 웹 검색을 쓰고 출처인 \`sources\`를 함께 받을 수 있어요.
- **번역 호출**: \`chat.translate(text)\`로 현재 채팅의 번역 설정에 맞춰 텍스트를 번역할 수 있어요.
- **음성 합성**: \`//@uses speak\`를 선언하고 \`chat.speak(text)\`를 쓰면 채팅의 음성 설정으로 읽은 결과를 오디오 파일 하나로 받을 수 있어요.
- **장기 기억 읽기**: \`chat.memory()\`로 장기 기억에 쌓인 기록, 챕터, 상태, 미해결 사건을 읽어올 수 있어요.
- **응답 호출 정보**: \`chat.messages()\`의 각 메시지에서 모델, 토큰, 비용, 소요 시간이 담긴 \`calls\`를 확인할 수 있어요.
- **로어북 전체 읽기·쓰기**: 보조 키워드, 정규식, 순서, 폴더 이름 등 로어북 항목의 모든 설정을 그대로 읽고 쓸 수 있어요.
- **채팅 이벤트**: 채팅을 열 때의 \`opened\`와 응답을 쓰는 동안 현재 텍스트를 전하는 \`writing\` 이벤트가 생겼어요.
- **플러그인 화면 열기**: 백그라운드에서 \`chat.openPage()\`를 호출해 채팅 옆에 플러그인 화면을 바로 열 수 있어요.

## 알림

- **연속 알림 묶기**: 봇이 연달아 보낸 알림은 쌓이지 않고 개수와 함께 하나로 묶여요.
- **입력창 위 알림**: 알림이 한 줄로 표시되며, '펼치기'로 나머지 내용을 보거나 마우스를 올려 이전 줄을 확인할 수 있어요.
- **모바일 알림함**: 모바일 채팅 메뉴에 '알림함'이 추가돼 지난 알림을 모아볼 수 있어요.

## 플러그인

- **잠깐 질문 읽는 내용**: 공식 플러그인 「잠깐 질문」의 '읽는 내용'에서 모델이 읽지 않을 카드 항목, 로어북, 스크립트를 캐릭터별로 선택 해제해 둘 수 있어요.
- **플러그인 둘러보기**: 목록이 한 줄에 하나씩 보이도록 바뀌었고, 검색창 옆에 '정렬'과 권한 스위치가 생겼어요.
- **스크린샷 자르기**: 플러그인을 올릴 때 '자르기'로 목록 카드 비율에 맞춰 이미지를 다듬고, 나중에 다시 자를 수도 있어요.

## 그 밖의 개선

- **체크박스 드래그 선택**: 체크박스를 누른 채 드래그하면 앱과 플러그인 화면에서 여러 항목을 한 번에 선택하거나 해제할 수 있어요.
- **음성 재생 중 입력창**: 메시지를 음성으로 읽는 동안 채팅 입력창이 예전처럼 다시 접혀요.
- **이미지 자르기 핸들**: 이미지를 자를 때 조절 핸들이 사진 가장자리에서 잘리지 않아요.
- **음성 재생 표시 위치**: 음성으로 읽고 있는 메시지의 재생 표시가 숨겨진 시간 옆 제자리에 맞게 표시돼요.`,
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
