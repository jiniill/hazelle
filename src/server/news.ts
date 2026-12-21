import type { DatabaseSync } from 'node:sqlite';

// Release copy ships with the build, published once under HAZELLE_VERSION. Deploy updates this text or clears it
// for silent releases; after publication the board post is the editable record (design §6.15).
export type ReleaseNews = { version: string; title: string; text: string };
export const RELEASE_NEWS: ReleaseNews | null = {
  version: 'v0.9.12',
  title: '설정이 채팅 중심으로 바뀌었어요',
  text: `## 한눈에 보고 바로 바꾸는 설정
- **한눈에 보는 채팅 기능**: "설정"의 첫 화면인 "채팅"에서 응답 설정부터 번역, 삽화, 음성, 장기 기억까지 무엇이 켜져 있는지 바로 볼 수 있어요.
- **대화하면서 바로 설정하기**: 대화를 나가지 않아도 "채팅 설정"에서 번역이나 삽화, 음성, 장기 기억을 바로 바꾸고 "전체 설정 열기"로 이동할 수 있어요.
- **공용과 이 채팅 골라 적용하기**: 채팅에서 설정을 열면 맨 위의 "공용"과 "이 채팅"으로 모든 채팅에 적용할지, 지금 채팅에만 적용할지 고를 수 있어요.
- **캐릭터별 맞춤 설정**: 채팅 안에서 바꾼 번역, 삽화, 음성은 그 캐릭터의 채팅에만 적용되고, "공용으로 되돌리기"를 누르면 다시 공용 설정대로 돌아가요.

## 그 밖의 개선
- **로어북 한꺼번에 관리하기**: 로어북에서 "선택"으로 여러 항목을 고른 뒤 "바꾸기"를 누르면 항상 삽입, 키워드로 삽입, 켜기, 끄기를 한 번에 적용할 수 있어요.
- **번역하기 오류 수정**: 캐릭터 화면에서 "번역하기"를 눌러도 지금 보고 있는 부분만 번역되고 실제 채팅에는 영향을 주지 않아, 새 채팅의 첫인사가 깨지지 않아요.
- **더 빨라진 첫 화면과 긴 채팅**: 휴대폰의 첫 화면과 대화가 길어진 채팅을 전보다 빠르게 불러와요.`,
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
