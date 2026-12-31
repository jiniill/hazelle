import { CONNECTION_TYPES } from '../../../connectors/registry';
import { refOf } from '../../../connectors/assignment';
import { entryName, entryTerms, type Connection } from '../../../connectors/types';
import { GUIDE_INDEX } from '../../../contracts/guide-links';
import { ACTS, importOf, newOf } from '../../common/acts';
import { LABS } from '../../common/labs';
import { NUMBER, PROFILE_LABELS, PROFILE_ROWS } from '../../common/settingWords';
import { ARRIVAL_ALERT, AUTO_DIAGNOSIS, AUTO_MEMORY, SETTINGS_GROUP, ANSWER_INSTRUCTION_LABEL, CALL_ROUTE, CHANGE_PASSWORD, BIN, BOARD, CHAT_DETAIL, CHAT_FEATURES, TALK_PROMPT, DEFAULT_MODELS, DIRECT_CONNECTION, CHAT_LOOK, FEATURE_NAMES, FEATURES_TITLE, FINDINGS, IDLE_MODELS, PICTURE_PLACE, READING_RAIL, LORE_SCAN_WORDS, MODEL_ROLES, MODEL_SETTINGS, NETWORK, NOTICES, PAGES, PICTURE_INPUT, HOST, IMAGE_MODEL, SPEECH_MODEL, VOICE, VOICE_NAMES, AUTO_SPEECH, SPEECH_AS, SPEECH_PARTS, SPEECH_PART_NAMES, READ_TEXT, KEY_VIEW, TOKEN_VIEW, COST_ESTIMATE, PRE_READ, PULSE, RETRY_COUNT, SCOPE, SCRIPTS, SET_DEFAULT, SHARE, STAGE_NAMES, STARRED, TASK_MODELS, TOOL, TOOL_PAGES, TRANSLATION_RESULT, TRANSLATOR_NOTE, PROMPT_MODELS } from '../../common/words';
import type { Settings } from '../../../model/settings';
import { BIN_PLACE, href, type Route, type SettingsPage } from '../routes';
import { ROLES_TITLE } from '../../settings/setup';
import { TRANSLATE_SWITCHES } from '../../common/TranslateRows';
import { GLIDE } from '../../common/reading';

// 설정 검색's index: the section titles and setting labels each page shows, beside its own label.
// terms.test.ts fails on a literal label a page shows and this does not hold; a label given as a constant is only held by
// being named here. A row on one item's page (a connection, a model) sits here under the list that leads to it, since no
// item is implied.
const TERMS: Record<SettingsPage, string[]> = {
  setup: [FINDINGS, ROLES_TITLE, STARRED, FEATURES_TITLE],
  models: [DEFAULT_MODELS, SCOPE.default, ...Object.values(MODEL_ROLES), STARRED, IDLE_MODELS, MODEL_SETTINGS, '기능별 모델', PROMPT_MODELS, '모델 이름', '모델 ID', '이미지 설정', PICTURE_INPUT, HOST],
  features: [MODEL_ROLES.main, NUMBER.maxOutput.label, TALK_PROMPT, CHAT_FEATURES],
  connections: ['모델', '계정', '계정 추가', '그룹', '전환일', '사용량과 한도', RETRY_COUNT, '사용 내역', '연결 이름', KEY_VIEW, TOKEN_VIEW, '모델 ID로 추가'],
  chat: [...Object.values(CHAT_DETAIL), RETRY_COUNT, '모델 도구 호출 횟수', ANSWER_INSTRUCTION_LABEL, ...Object.values(LORE_SCAN_WORDS).map(({ label }) => label)],
  translate: [TRANSLATE_SWITCHES.replies, '응답 번역 언어', TRANSLATE_SWITCHES.input, '내 메시지 번역 언어', '원문 함께 보기', TRANSLATE_SWITCHES.reverse, TRANSLATE_SWITCHES.ofSource, TRANSLATOR_NOTE, '번역 프롬프트', TASK_MODELS.translate],
  illustrate: ['자동 삽화', IMAGE_MODEL, '페르소나 시점', '만화 형식', '유료 생성 시 확인 생략', '삽화 프롬프트', TASK_MODELS.illustrate, '삽화 수', PICTURE_PLACE],
  speech: [AUTO_SPEECH, SPEECH_MODEL, ...Object.values(VOICE_NAMES), SPEECH_PARTS, ...Object.values(SPEECH_PART_NAMES), SPEECH_AS],
  memory: [AUTO_MEMORY, '기록', '임베딩 모델로 찾는 기록', '정리 대기 중인 대화', '원문으로 보낼 최근 대화'],
  mascot: [TASK_MODELS.mascot, '마스코트 프롬프트'],
  preread: [TASK_MODELS.preread, '요약할 대상', '원문으로 유지할 최근 대화', '한 번에 요약할 분량', '추론 최소화', `${PRE_READ} 프롬프트`],
  agents: Object.values(STAGE_NAMES),
  status: [TASK_MODELS.status, '상태 프롬프트'],
  labs: ['실험 중인 기능', ...LABS.map(({ name }) => name)],
  prompts: ['기본 프롬프트', 'Risu 프리셋 가져오기', '새 프롬프트'],
  personas: [newOf('페르소나'), importOf('페르소나'), '삽화 프로필'],
  modules: [newOf('모듈'), importOf('모듈'), '로어북', SCRIPTS.regex, SCRIPTS.triggers, '토글', '스타일'],
  plugins: [newOf(TOOL), importOf(PAGES.plugins), NETWORK],
  theme: ['말풍선 나누기'],
  display: [CHAT_LOOK, '사용량 표시', '캐시 표시', '미리보기', '프리셋', '시스템 설정 연동', '밝은 모드일 때', '어두운 모드일 때', '색', '모드', '배경', '글자', '대사', '강조', '이미지', '이미지 가리기', '가로 이미지는 꽉 채우기', '삽화를 본문에 넣기', PICTURE_PLACE, '캐릭터 이미지 크게 보기', '이미지 최대 폭', '텍스트', '글꼴', '글자 크기', '줄 간격', '읽기 폭', '대사 따옴표', READING_RAIL],
  controls: ['스크롤할 때', '응답 수신 시', '자동 스크롤', GLIDE.label, GLIDE.pace, '헤더 숨기기', '입력창 접기', '메시지 도구 따라오기', '빠른 스크롤 막대', '메시지 이동 버튼', '내 메시지에서도 멈추기', '입력창', 'Enter로 보내기', '단축키', '단축키 목록'],
  sounds: ['화면 알림', ARRIVAL_ALERT, '알림음', '세부 설정', '응답이 시작될 때', '응답이 도착했을 때', '번역이 끝났을 때'],
  account: ['저장 공간', '잠그기', '로그아웃', '다른 기기에서 로그아웃', CALL_ROUTE.label, ...Object.values(CALL_ROUTE.routes), '백업', '전체 백업', ACTS.export.label, 'Risu로 옮길 파일', importOf('백업'), '이전 시점으로 복원', SHARE.list, NOTICES.from, BOARD.title, BOARD.mine, BOARD.toOperator, '새 소식', '앱 정보', '버전', PULSE.sharing, AUTO_DIAGNOSIS.label, '문제 진단', '탈퇴', '계정 삭제'],
  translator: ['원문', TRANSLATION_RESULT, '번역할 언어', MODEL_ROLES.aux, TRANSLATOR_NOTE],
  speaker: [SPEECH_MODEL, VOICE, READ_TEXT, '만든 음성'],
  calculator: ['모델', '토큰', '가격', COST_ESTIMATE],
  admin: ['서비스', '가입 정원', '계정당 텍스트 한도', '계정당 이미지 한도', '백업 폴더', '관리 도구', `모두에게 ${NOTICES.send}`, '링크 보류', '파일 차단', '계정', '게시판', '손님 글쓰기', '기록', NOTICES.received, '운영자에게만 온 글', '자동 진단', '방문자 통계', '가입 주별 재방문'],
};

// Words people search for that no screen shows, by the label they find. The result shows the label.
const HIDDEN: Record<string, string[]> = {
  [PROFILE_ROWS.cache]: ['캐싱'],
  글꼴: ['폰트'],
  '글자 크기': ['글씨 크기'],
  [TRANSLATE_SWITCHES.replies]: ['자동 번역', '응답 자동 번역'],
  [TRANSLATE_SWITCHES.input]: ['내 메시지 자동 번역', '영어'],
  모드: ['다크 모드', '라이트 모드', '테마'],
  [AUTO_MEMORY]: ['새 채팅에서 켜기'],
  [FEATURE_NAMES.memory]: ['메모리', '요약'],
  [NUMBER.temperature.label]: ['temperature'],
  [NUMBER.maxOutput.label]: ['최대 토큰', '응답 길이', '답변 길이'],
  [PAGES.connections]: ['API 키', ...CONNECTION_TYPES.map(({ label }) => label)],
  [PAGES.usage]: ['비용', '요금', '사용량'],
  [PAGES.prompts]: ['시스템 프롬프트'],
  [TASK_MODELS.memory]: ['요약 모델'],
  'Enter로 보내기': ['엔터'],
  [BOARD.toOperator]: ['문의'],
  [PICTURE_PLACE]: ['삽화 위치'],
  [READING_RAIL]: ['세로선', '진행바', '읽은 위치', '긴 메시지'],
  [TOOL_PAGES.speaker]: ['음성 생성', 'TTS'],
};

// where: names the place when it is not under this page, as 휴지통 is not.
type Destination = Route | { kind: 'guide' };
type Subpage = { label: string; where?: string; route: Destination; terms: string[]; names?: string[]; seek?: string };

// A page's own pages: a hit on one of their labels or terms opens that page. Which 모델 설정 a row's term means is not
// implied either, so it opens the default one, and 모델 when there is none, whose 모델 설정 section makes one.
export const subpages = (settings: Settings, profiles: readonly { id: string }[], connections: readonly { id: string; value: Pick<Connection, 'label' | 'starred'> }[], signedIn: boolean): Partial<Record<SettingsPage, Subpage[]>> => {
  const profile = profiles.find(({ id }) => id === settings.profile);
  return {
    models: [
      ...connections.flatMap(({ id, value }) => value.starred.map((model) => ({
        label: entryName(model), where: value.label, names: entryTerms(model), route: { kind: 'model', ...refOf(id, model) } as const, terms: [],
      }))),
      { label: `기본 ${MODEL_SETTINGS}`, route: profile ? { kind: 'profile', id: profile.id } : { kind: 'models' }, terms: [...PROFILE_LABELS, '사용 중인 모델', SET_DEFAULT] },
    ],
    connections: [
      ...connections.map(({ id, value }) => ({ label: value.label, names: [value.label], route: { kind: 'connection', id } as const, terms: [] })),
      { label: newOf('연결'), route: { kind: 'add-connection' }, terms: ['통합 API 게이트웨이', '제공자 직접 연결', '구독 계정 연결', '이 컴퓨터의 모델 서버', '목록에 없는 제공자', DIRECT_CONNECTION] },
    ],
    memory: [{ label: TASK_MODELS.memory, seek: TASK_MODELS.memory, route: { kind: 'feature', feature: 'memory' }, terms: [] }],
    account: [
      { label: PAGES.usage, route: { kind: 'usage' }, terms: [] },
      { label: GUIDE_INDEX.title, route: { kind: 'guide' }, terms: [] },
      ...(signedIn ? [{ label: CHANGE_PASSWORD, seek: CHANGE_PASSWORD, route: { kind: 'account', section: null } as const, terms: [] }] : []),
      { label: BIN, where: '캐릭터 둘러보기', route: { kind: 'gallery', place: BIN_PLACE }, terms: [] },
    ],
  };
};

// where: what holds the term, from the outside in: its page, unless the term is that page's own label.
// seek: the row or section it names on the page it opens; a page's own label names none.
export type Hit<Place> = { term: string; place: Place; where: readonly string[]; to: Destination; names?: string[]; seek: string | undefined };

export const hitKey = ({ to, where, term }: Hit<unknown>) =>
  to.kind === 'connection' || to.kind === 'model' ? href(to) : `${where}/${term}`;

// The pages come before the rows on them, so a page found by its own name leads the results. The pages a place lists in
// its own body (holds) are sought as it is.
export function hitsOf<Place extends { page: SettingsPage; label: string; route: Route; holds?: readonly Place[] }>(places: readonly Place[], subs: ReturnType<typeof subpages>): Hit<Place>[] {
  const hits = places.flatMap((place) => [place, ...(place.holds ?? [])]).flatMap((place): Hit<Place>[] => [
    ...[place.label, ...TERMS[place.page]].map((term) => ({ term, place, where: term !== place.label ? [place.label] : [], to: place.route, seek: term === place.label ? undefined : term })),
    ...(subs[place.page] ?? []).flatMap((sub) =>
      [sub.label, ...sub.terms].map((term) => ({ term, place, where: term === sub.label ? [sub.where ?? place.label] : [place.label, sub.label], to: sub.route, names: sub.names, seek: term === sub.label ? sub.seek : term })),
    ),
  ]);
  const home = new Set(hits.filter(({ place }) => place.page === 'features').map(({ term }) => term));
  const unique = hits.filter(({ term, place, names }) => names || place.page === 'features' || !home.has(term));
  return [...unique.filter(({ seek, names }) => seek === undefined && !names), ...unique.filter(({ seek, names }) => seek !== undefined || names)];
}

// A row that holds two pages goes by its own name, by which the search finds it too.
const GROUPS: Partial<Record<SettingsPage, string>> = SETTINGS_GROUP;
export const titleOf = ({ page, label }: { page: SettingsPage; label: string }) => GROUPS[page] ?? label;
export const hitTexts = ({ term, where, place, names }: Hit<{ page: SettingsPage }>) => {
  if (names) return names;
  const group = GROUPS[place.page];
  return [term, ...(HIDDEN[term] ?? []), ...(group && !where.length ? [group] : [])];
};
