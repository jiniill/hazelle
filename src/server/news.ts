import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.1',
  title: 'TTS 기능이 업그레이드됐어요',
  text: `## 음성

- **캐릭터별 목소리**: 캐릭터 편집에서 캐릭터마다 목소리를 따로 정할 수 있고, 비워 두면 기본 목소리로 읽어요.
- **서술 목소리**: 따옴표 밖 서술만 다른 목소리로 읽게 설정할 수 있어요.
- **배역**: 여러 인물이 나오는 봇은 캐릭터 편집에서 인물별 목소리를 등록해 두면 판단 모델이 대사와 속마음을 구분해 각자의 목소리로 읽어 줘요.
- **목소리 메뉴**: 지원하는 목소리는 성별·억양·나이 꼬리표를 보고 '미리 듣기'로 먼저 들어 볼 수 있어요.
- **재생 캡슐**: 메시지를 읽는 동안 입력창 도구 줄에서 일시정지와 이어 듣기, 속도 조절, 읽는 메시지로 가기, 멈추기를 바로 할 수 있어요.
- **읽을 부분**: 따옴표 밖 서술, 큰따옴표 대사, 작은따옴표 속마음 가운데 들을 부분만 골라 켤 수 있어요.
- **읽는 언어**: '보이는 대로'나 '원문'뿐 아니라 원하는 언어를 고르면 번역 모델로 옮겨 읽어 줘요.

## 공식 플러그인 「잠깐 질문」

- **대화 밖에서 물어보기**: 둘러보기에서 설치하면 대화에 남거나 다음 응답에 영향을 주지 않고 봇 소개나 지금까지의 줄거리를 따로 물어볼 수 있어요.
- **질문 패널**: 입력창의 '질문' 버튼을 누르면 대화 옆에 패널이 열려 봇 카드, 로어북, 스크립트와 대화 내용을 읽고 답해 줘요.
- **참고 범위 선택**: '대화 읽기'와 '스포일러 허용' 스위치로 답할 때 어디까지 참고할지 직접 정할 수 있어요.
- **지난 질문과 되돌리기**: '새 질문'으로 질문 묶음을 나누고 '지난 질문'에서 이어 물을 수 있고, 삭제한 질문은 '되돌리기'로 되돌릴 수 있어요.
- **모델과 답변 방식**: 플러그인 페이지에서 '질문 모델'을 따로 고르거나 '원하는 답변 방식'을 미리 적어 둘 수 있어요.

## 플러그인 제작자용

- **모델 응답 스트리밍과 중단**: \`chat.model\`에 \`{ onText, signal }\`을 넘기면 응답이 쓰이는 대로 받고 중간에 멈출 수 있어요.
- **카드·모듈 정보 확장**: \`chat.card()\`로 카드의 모든 칸과 모듈의 Lua·토글까지 함께 읽을 수 있어요.
- **역할별 모델 토큰 한도 확인**: \`chat.setup().models\`에서 역할별 모델의 토큰 한도를 확인할 수 있어요.
- **여러 줄 설정 입력 지원**: \`//@setting\`의 글 칸에 \`"lines"\`를 지정하면 여러 줄 입력 칸으로 표시돼요.
- **삭제 되돌리기 알림**: \`chat.undoable\`을 쓰면 플러그인 페이지나 화면에서도 확인 창 없이 바로 삭제하고 앱의 '되돌리기' 알림을 띄울 수 있어요.

## 그 밖의 개선

- **선택 창 닫기 오류 수정**: 봇이 띄운 선택 창을 고르지 않고 닫았을 때 스크립트가 잘못된 값을 받던 문제를 고쳤어요.
- **접힌 서랍 표시 수정**: 봇 메시지에서 닫혀 있는 서랍이 열린 것으로 인식돼 빈 자리를 차지하던 문제를 고쳤어요.`,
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
