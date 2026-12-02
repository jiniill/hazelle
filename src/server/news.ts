import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.4',
  title: '헤이젤을 내 기기에 설치하는 가이드가 추가됐어요',
  text: `## 내 기기에 설치하는 가이드

- **새 가이드 페이지**: 가이드에 '헤이젤을 내 기기에 설치하는 법' 페이지가 생겨, 첫 화면과 설정 › 계정 › 앱 정보에서 바로 볼 수 있어요.
- **기기별 설치 방법**: Windows는 Docker 없이 압축을 풀고 더블클릭만으로, Docker와 안드로이드 Termux는 명령어 한 줄로 설치하는 법을 따라 할 수 있어요.
- **업데이트와 백업**: 헤이젤을 업데이트하는 법과 백업을 다른 폴더에 복사해 복원하는 법을 한눈에 볼 수 있어요.
- **로컬 모델과 원격 접속**: Ollama, LM Studio, koboldcpp 같은 로컬 모델 서버를 연결하고, Tailscale로 휴대폰이나 다른 기기에서 여는 법도 확인할 수 있어요.

## 새 ElevenLabs 음성 모델

- **음성 모델 추가**: ElevenLabs에서 Eleven v4, Eleven v4 Turbo, Eleven v3 Conversational 음성 모델을 새로 고를 수 있어요.

## 그 밖의 개선

- **첫 화면 바로 시작**: 앱 첫 화면의 제목 바로 아래에 커다란 '바로 시작하기' 버튼이 생겨, 가입 없이 한 번에 들어갈 수 있어요.
- **RisuAI 플러그인 가져오기**: 파일 맨 위에 안내 문구가 먼저 적힌 RisuAI 플러그인도 이제 문제없이 가져올 수 있어요.
- **RisuAI 플러그인 화면**: 스타일을 직접 추가하는 RisuAI 플러그인이 준비 화면에서 멈추지 않고, 이제 플러그인 화면에 스타일이 제대로 적용돼요.
- **봇 화면 스타일 유지**: 특정 기호가 들어간 일부 봇 화면의 스타일이 사라지지 않고, 이제 원래 모습 그대로 보여요.`,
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
