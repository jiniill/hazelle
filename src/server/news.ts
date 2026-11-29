import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.0',
  title: '플러그인 둘러보기가 추가됐어요',
  text: `## 플러그인 둘러보기

- **목록에서 찾아 받기**: 설정 › 플러그인에서 둘러보기를 열면 올라온 플러그인을 검색하거나 나타나는 곳과 권한 여부로 걸러 받을 수 있어요.
- **상세 확인과 사본 만들기**: 플러그인을 열면 스크린샷과 소개, 요구하는 권한, 제작자의 다른 플러그인을 볼 수 있고, '사본 만들기'로 복사해 고쳐 쓸 수 있어요.
- **둘러보기에 올리기**: 플러그인을 게시할 때 '둘러보기에 올리기'를 켜고 나타나는 곳과 소개, 스크린샷을 넣어 공개할 수 있고, 나중에 목록에서만 내릴 수도 있어요.
- **설치할 때 권한 선택**: 플러그인을 받거나 가져오거나 업데이트할 때 열리는 창에서 필요한 권한의 허용 여부를 선택할 수 있고, 나중에 설정 › 플러그인에서 바꿀 수 있어요.

## 공식 플러그인

- **호감도 배지**: 운영자가 둘러보기에 올리는 공식 플러그인으로, 응답마다 캐릭터의 호감도 변화를 판단 모델로 읽어 배지로 보여 줘요.
- **주사위**: 판정이 필요할 때 대화 모델이 결과를 지어내지 않고 실제 주사위를 굴려 이어 쓰게 해 줘요.
- **문장 다듬기**: 입력창의 '다듬기'를 눌러 보내기 전에 입력한 메시지를 보조 모델로 다듬을 수 있어요.

## 알림과 알림함

- **한 번에 하나씩, 입력창 곁에 표시**: 알림이 여럿 쌓여도 최신 알림 하나만 표시되고 나머지는 숫자로 묶이며, 채팅 화면에서는 입력창 곁에 서요.
- **중요도에 따른 알림 구분**: 새 버전 안내나 다른 채팅의 응답 실패처럼 꼭 봐야 하는 알림은 닫을 때까지 남아 있고, 봇이나 플러그인이 응답과 함께 보내는 일반 알림은 화면에 띄우지 않고 알림함에 모아 둬요.
- **알림함**: 왼쪽 레일이나 휴대폰 목록 화면 위쪽의 '알림' 버튼에서 확인이 필요한 알림과 지난 알림을 모아 보고 비울 수 있어요.

## 연결과 모델

- **판단 모델 지원**: 설정 › API 연결에서 TypeSafe AI의 판단 모델 Jev를 연결하거나 OpenRouter의 판단 모델을 추가해 플러그인에서 쓸 수 있어요.
- **NovelAI V5 Effort Medium**: NovelAI 연결에서 V5 Full의 Effort Medium 이미지 모델을 선택해 삽화를 그릴 수 있어요.

## 플러그인 제작자용

- **예제 파일로 시작하기**: 플러그인을 새로 만들 때 자리별 카드의 '예제 파일로 열기'를 누르면 동작하는 예제 코드가 열려요.
- **삽화 생성 옵션 확장**: \`chat.draw\`에서 가로·세로 픽셀 크기와 스텝·스케일·샘플러 같은 생성 설정을 지정할 수 있고, \`chat.setup\`으로 현재 이미지 모델의 인물 상한을 확인할 수 있어요.
- **응답 중 삽화 미리 그리기**: 삽화를 맡은 플러그인은 자동 삽화가 켜져 있을 때 \`illustrating\` 이벤트로 완성된 문단을 미리 받아 응답 중에도 삽화를 붙일 수 있어요.
- **플러그인 알림 표시 방식**: \`chat.say\`는 사용자 조작에 답하거나 오류로 보낼 때만 화면에 뜨고, 응답과 함께 스스로 보내는 일반 알림은 알림함에 쌓여요.

## 그 밖의 개선

- **붙여 넣기 중복 수정**: 화면에 공유 링크나 API 키를 붙여 넣었을 때 새로 열린 창의 입력 칸에 같은 내용이 한 번 더 들어가던 문제를 고쳤어요.
- **봇 서랍 빈 공간 수정**: 봇 메시지의 접힌 서랍이 닫혀 있을 때 메시지 아래에 빈 공간을 차지하던 문제를 고쳤어요.
- **상태창 정규식 중복 수정**: 상태창으로 지정해 본문에서 떼어낸 상자에 메시지의 처음이나 끝에 덧붙이는 정규식이 중복 적용되던 문제를 고쳤어요.
- **차단된 링크와 휴지통 플러그인 표시**: 신고로 보류되거나 차단된 공유 링크의 안내와 운영자가 내려 휴지통으로 옮긴 플러그인의 이름이 올바르게 보이도록 고쳤어요.`,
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
