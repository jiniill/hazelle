import type { MarketSort, PluginPlace } from '../../contracts/plugins';
import type { LeftOut } from '../../runtime/export/risu-export';
import type { Role } from '../../connectors/assignment';
import type { RegexScript } from '../../engine/import/types';
import type { Feature } from '../../model/features';
import type { LoreWhen } from '../../model/lore';
import type { PrereadParts } from '../../model/settings';
import type { SpeechPart, SpeechVoices } from '../../model/speech';
import type { AgentStage } from '../../model/prompt';
import type { Use } from '../../model/usage';
import { KEEP_DAYS, type Removable } from '../../model/library';
import { FIRST_PROFILE_NAME } from '../../model/profile';
import { PULSE_PAGE } from '../../contracts/pulse';
import { NEWEST_RESTORE_MINUTES, OLDEST_RESTORE_DAYS } from '../../contracts/admin';
import type { Category, Status } from '../../contracts/board';
import type { ToolUse } from '../../tool-api/manifest';
import { withParticle } from './particles';

// Sentences stay in their screen and are built from these; the phrases these replaced are refused by lint
// (RETIRED_COPY in eslint.config.js).
// Kept apart on purpose, not variants of one word: 빼기 takes out of a list, 삭제 deletes. 편집 opens an item's
// editor, 수정 changes a message in place. 다시 생성 asks for another reply, 다시 시도 repeats a failed or stopped
// one. 컨텍스트 길이 is the model's own, 컨텍스트 한도 the setting. 원문 is what a translation came from, 요청 원문
// the request a reply was asked with, 응답 원문 the provider's answer as it came. 사용 중 marks what is in use, 생성 중 a reply being written.

export const MODEL_ROLES: Record<Role, string> = { main: '대화 모델', aux: '보조 모델', embed: '임베딩 모델', decide: '판단 모델' };
export const ROLE_TAGS: Record<Role, string> = { main: '대화', aux: '보조', embed: '임베딩', decide: '판단' };
// A conversation prompt that picks its own models (model/prompt pinsModels), marked wherever it stands.
export const MODEL_PINNED = '모델 고정';

export const NO_PICTURES = '이 모델은 이미지를 읽을 수 없어요.';
export const PICTURE_INPUT = '이미지 읽기';
// Who serves a model behind a gateway (ConnectionType hosts).
export const HOST = '제공자';
export const UNKNOWN_PICTURES = `이 모델이 이미지 입력을 지원하는지 확인할 수 없어요. 이미지를 지원하는 모델이라면 모델 설정 화면에서 ${PICTURE_INPUT}를 켜 주세요.`;

// 웹 검색: the provider's own search a chat's replies go with (model/chat Chat webSearch).
export const WEB_SEARCH = '웹 검색';
export const NO_WEB_SEARCH = `이 모델은 ${WEB_SEARCH}을 할 수 없어요.`;
export const UNKNOWN_WEB_SEARCH = `이 모델이 ${WEB_SEARCH}을 지원하는지 확인할 수 없어요. 지원하지 않으면 응답을 받지 못해요.`;

export const MAIN_HELP = '프롬프트나 채팅에서 모델을 따로 정하지 않았을 때 쓰는 모델이에요.';
export const AUX_HELP = '번역이나 장기 기억 정리처럼 대화 밖의 작업에 써요.';
export const EMBED_HELP = '장기 기억과 추가 설명, 플러그인이 비슷한 내용을 찾을 때 써요. 모델을 바꾸면 임베딩을 다시 만들어요.';
export const DECIDE_HELP = '플러그인이 글 대신 예/아니오, 선택, 점수만 빠르게 받을 때 써요.';

export const BOT_MODELS = '봇의 모델 호출';
export const BOT_MODELS_HELP = '봇 스크립트가 대화 응답과 별개로 모델을 호출해요. 호출할 때마다 토큰과 비용이 추가로 사용돼요.';
// Risu's additionalText (runtime/chat/additional).
export const ADDITIONAL_TEXT = '추가 설명';
export const CARD_WRITES = '카드 내용 수정 허용';
export const CARD_WRITES_HELP = '봇 스크립트나 플러그인이 배경 HTML, 설명, 첫인사 같은 카드 내용을 바꿔 저장할 수 있어요. 바뀐 내용은 이 캐릭터의 모든 채팅에 적용돼요.';
const CHANGE_LATER = '캐릭터 편집에서 바꿀 수 있어요.';
export const CARD_WRITE_ASK_HELP = `허용하면 바뀐 카드 내용이 이 캐릭터의 모든 채팅에 적용돼요. ${CHANGE_LATER}`;
const REGEX_LUA = '정규식·Lua';
const SCRIPTS_STAY = '바뀐 스크립트는 플러그인을 삭제해도 남고, 이 캐릭터의 권한으로 모든 채팅에서 실행돼요.';
export const SCRIPT_WRITES = `${REGEX_LUA} 수정 허용`;
export const SCRIPT_WRITES_HELP = `봇 스크립트나 플러그인이 이 캐릭터의 ${REGEX_LUA} 스크립트를 바꿔 저장할 수 있어요. ${SCRIPTS_STAY}`;
export const SCRIPT_WRITE_ASK_HELP = `허용하면 ${SCRIPTS_STAY} ${CHANGE_LATER}`;
export const BOT_STUCK = '봇 스크립트가 끝나지 않아서 멈췄어요';
// What a chat judged stuck says above the composer, and in its memory panel, where the verdict refuses the work.
export const REGEX_OFF = '봇 스크립트가 끝나지 않아서 정규식을 껐어요';

export const TOOL = '플러그인';
// What a plugin's file says of itself, as its page, its share and 게시 list it.
export const TOOL_FACTS = { name: '이름', version: '버전', author: '제작자', uses: '권한', none: '권한 없음', change: '바뀐 점' };
export const RISU_PLUGIN = 'Risu 플러그인';
export const MODULE_MODELS = '모델 호출';
export const DECIDE_CALLS = `${MODEL_ROLES.decide} 호출`;
export const PLUGIN_DRAWS = '이미지 생성';
export const PLUGIN_SPEAKS = '음성 생성';
export const MODULE_MODEL_HELP = `${MODEL_ROLES.aux} 호출에만 써요.`;
export const OUTGOING = '보낼 메시지';
// A script's or a plugin's 테스트, run on a chat without saving.
export const TRIAL = { name: '테스트', chat: '채팅', when: '실행 시점', whenHelp: '플러그인은 대화의 정해진 시점마다 실행돼요. 고른 시점의 코드를 한 번 실행해 보고 결과를 보여줘요. 채팅과 저장소는 바뀌지 않아요.', run: '테스트 실행', running: '실행 중…', noChat: '채팅을 열지 못했어요.', failed: '테스트를 실행하지 못했어요.', stale: '코드가 바뀌었어요. 다시 실행하면 지금 코드로 테스트해요.', unchanged: '바뀌는 내용이 없어요.' };
// Who a script's question or switch speaks for; a module that holds a tool is a plugin. Each noun takes 이.
const ASKER = { character: '봇', module: '모듈', plugin: TOOL };
export type Asker = keyof typeof ASKER;
export const modelsHelp = (asker: Asker) => (asker === 'character' ? BOT_MODELS_HELP : `이 ${ASKER[asker]}이 대화 응답과 별개로 모델을 호출해요. 호출한 만큼 요금이 더 나올 수 있어요.`);
export const modelConsent = (asker: Asker) => `이 ${ASKER[asker]}이 모델을 추가로 호출하려고 해요`;
export const cardWriteConsent = (asker: Asker, name: string) => `이 ${ASKER[asker]}이 '${name}'의 캐릭터 카드 내용을 수정하려고 해요`;
export const scriptWriteConsent = (asker: Asker, name: string) => `이 ${ASKER[asker]}이 '${name}'의 ${REGEX_LUA} 스크립트를 수정하려고 해요`;
const ILLUSTRATE_CLAIM_HELP = '허용하면 이 플러그인을 사용하는 채팅에서 자동 삽화와 삽화 메뉴를 대신 맡아요. 이미 만든 삽화는 삭제되지 않아요.';
const MEMORY_CLAIM_HELP = '허용하면 이 플러그인을 사용하는 채팅에서는 기본 장기 기억이 일시 중지돼요. 기존 기록은 삭제되지 않아요.';
export const CHATS_READ = '다른 채팅 읽기';
const CHATS_READ_HELP = '채팅 목록과 내용을 읽기만 하고 바꾸지는 못해요.';
const REQUESTS_READ = '요청·응답 기록 읽기';
const REQUESTS_READ_HELP = '이 기기에서 모델에 보낸 요청 원문과 받은 응답 원문만 읽어요. 연결한 키는 읽지 못해요.';
const BODY_REWRITE = '요청 원문 바꾸기';
const BODY_REWRITE_HELP = '모델에 보내기 직전에 캐시 위치나 온도 같은 샘플링 값까지 바꿀 수 있어요. 실제로 보낸 내용은 응답 정보의 요청 원문에서 볼 수 있어요.';
export const MODULES_MADE = '모듈 만들고 켜기';
const MODULES_MADE_HELP = '다른 모듈은 읽기만 하고, 이 플러그인이 만든 모듈만 수정하거나 모든 채팅에 켤 수 있어요. 만든 모듈은 모듈 목록에 보여요.';
const PLUGIN_INLAY = '채팅에 이미지 저장';
const PLUGIN_TRANSLATION = '번역 요청과 결과 바꾸기';
const PLUGINS_TALK = '다른 플러그인과 내용 주고받기';
const PLUGINS_TALK_HELP = '이 플러그인이 미리 정해 둔 플러그인하고만 주고받아요. 받은 플러그인은 그 내용을 자기 권한으로 쓸 수 있어요.';
export const NETWORK = '외부 연결';
export const DEVICE = '이 기기';
export const DEVICE_SERVICES = `${DEVICE}의 서비스`;
export const SERVICE_EDIT = '수정·삭제 허용';
export const COMPATIBILITY_CHECK = '호환성 점검';
export const SEND_IMPORTED_IMAGES = '가져온 이미지도 보내기';
export const SERVICE_FAILED = '서비스가 실행 중인지와 브라우저의 로컬 네트워크 권한, CORS 설정을 확인해 주세요. 일부 브라우저에서는 HTTPS 주소가 필요해요.';
const NETWORK_RESOURCES = `Risu 플러그인은 외부 이미지, 글꼴, 스타일시트, 음성·영상을 불러올 수 있어요. '${DEVICE_SERVICES}'는 주소마다 직접 허용해야 해요.`;
const NETWORK_HELP = `켜면 이 플러그인이 대화 내용을 외부 서버로 전송할 수 있어요. ${NETWORK_RESOURCES}`;
// A plugin's one card (design §6.10). The ruling is that it says plainly what it allows, so its line names each grant,
// the network first.
const GRANT_CLAUSES = {
  network: ['대화 내용을 앱 밖으로 보내고', '대화 내용을 외부 서버로 전송할 수 있어요'],
  model: ['모델을 추가로 호출하고', '모델을 추가로 호출할 수 있어요'],
  memory: ['장기 기억을 대신 맡고', '기본 장기 기억 대신 기억을 관리할 수 있어요'],
  illustrate: ['삽화를 대신 맡고', '기본 삽화 대신 삽화를 만들 수 있어요'],
  chats: ['다른 채팅을 읽고', '열려 있는 채팅 말고 다른 채팅도 읽을 수 있어요'],
  requests: ['요청·응답 기록을 읽고', '채팅의 요청 원문과 응답 원문을 읽을 수 있어요'],
  body: ['요청 원문을 바꾸고', '모델에 보내는 요청 원문을 바꿀 수 있어요'],
  modules: ['모듈을 만들어 모든 채팅에 켜고', '모듈을 만들어 모든 채팅에 켤 수 있어요'],
  inlay: ['채팅에 이미지를 저장하고', '채팅에 이미지를 저장할 수 있어요'],
  translation: ['번역 요청과 결과를 바꾸고', '번역 모델에 보낼 내용과 번역 결과를 바꿀 수 있어요'],
  plugins: ['다른 플러그인과 내용을 주고받고', '다른 플러그인과 내용을 주고받을 수 있어요'],
} as const;
const GRANT_HELP = {
  network: NETWORK_RESOURCES,
  model: '내 메시지를 대신 보내 응답을 받을 수도 있어요. 호출한 만큼 요금이 더 나올 수 있어요.',
  memory: MEMORY_CLAIM_HELP,
  illustrate: ILLUSTRATE_CLAIM_HELP,
  chats: CHATS_READ_HELP,
  requests: REQUESTS_READ_HELP,
  body: BODY_REWRITE_HELP,
  modules: MODULES_MADE_HELP,
  plugins: PLUGINS_TALK_HELP,
  inlay: `이 플러그인을 켠 채팅에 저장되며 계정의 이미지 저장 공간을 사용해요. '${SEND_IMPORTED_IMAGES}'를 켠 채팅에서는 메시지에 넣은 이미지를 모델에 보낼 수 있어요.`,
  translation: '이 플러그인을 켠 채팅에서 번역할 원문과 번역 지침, 번역 결과를 읽고 바꿀 수 있어요.',
};
// A grant's help beside its switch on the plugin's own page: the network's says what it sends too, which an install's
// card says in its line.
export const GRANT_SWITCH_HELP = { ...GRANT_HELP, network: NETWORK_HELP };
export const pluginConsent = (grants: (keyof typeof GRANT_CLAUSES)[]) => `이 플러그인이 ${grants.map((grant, index) => GRANT_CLAUSES[grant][index === grants.length - 1 ? 1 : 0]).join(', ')}`;
const hostsLine = (hosts: string[]) => (hosts.length ? [`코드에 적힌 주소: ${hosts.join(', ')}.`] : []);
export const pluginConsentHelp = (grants: (keyof typeof GRANT_CLAUSES)[], hosts: string[]) =>
  [...grants.map((grant) => GRANT_HELP[grant]), ...hostsLine(hosts), '플러그인마다 한 번만 물어보고, 설정 › 플러그인에서 하나씩 바꿀 수 있어요.'].join(' ');
export const MEMORY_CLAIM_LABEL = '장기 기억 맡기기';
// Where an answer given at an install is changed.
export const SET_LATER = `설정 › ${TOOL}에서 바꿀 수 있어요.`;
// A grant's switch by its name, at an install and on the plugin's page.
export const grantLabel = (grant: keyof typeof GRANT_CLAUSES) =>
  ({ network: NETWORK, model: MODULE_MODELS, memory: MEMORY_CLAIM_LABEL, illustrate: ILLUSTRATE_CLAIM_LABEL, chats: CHATS_READ, requests: REQUESTS_READ, body: BODY_REWRITE, modules: MODULES_MADE, plugins: PLUGINS_TALK, inlay: PLUGIN_INLAY, translation: PLUGIN_TRANSLATION })[grant];
// A grant's row where an install asks it: its switch's name, what it allows as the card says it, and the card's help.
export const grantRow = (grant: keyof typeof GRANT_CLAUSES, hosts: string[]) => ({
  label: grantLabel(grant),
  says: GRANT_CLAUSES[grant][1],
  help: [GRANT_HELP[grant], ...(grant === 'network' ? hostsLine(hosts) : []), SET_LATER].join(' '),
});
// Over an install's grant rows: every one a new plugin asks, or those a version adds.
export const GRANTS_ASKED = { all: '요청하는 권한', added: '새 권한' };
export const NETWORK_CALLED = '연결한 주소';
export const TOOL_LATE = '플러그인 응답이 늦어져서 이번에는 빼고 보냈어요';
export const TOOL_STALE = '이미 다음 응답이 나와서 플러그인이 바꾼 내용은 반영하지 않았어요';
export const toolVersion = (version: string) => version || UNKNOWN;
export const TOOL_STUCK = '플러그인이 응답하지 않아서 멈췄어요';
export const TOOL_DISABLED = '플러그인이 세 번 연속 멈춰서 껐어요. 화면을 새로고침하면 다시 켜져요';
export const TOOL_FIELD_CHANGED = '플러그인이 바뀌어서 다시 설정해야 해요.';

export const SETTINGS = '설정';

export const SAVING_FILE = '파일 저장';

export const DIRECT_CONNECTION = '직접 연결';
export const NEEDS_ACCOUNT = '계정이 필요해요';
export const ACCOUNT_ONLY = '계정을 만들면 돼요';
// What a guest cannot do, said where its control would stand.
export const accountOnly = (act: string) => `${withParticle(act, '은/는')} ${ACCOUNT_ONLY}.`;

export const PULSE = { ...PULSE_PAGE, sharing: `${PULSE_PAGE.title} 집계 참여` };
// The times a restore can go back to (contracts/admin).
export const RESTORE_SPAN = `${NEWEST_RESTORE_MINUTES}분 전부터 ${OLDEST_RESTORE_DAYS}일 전 사이`;
export const AUTO_DIAGNOSIS = { label: '자동 진단 보내기', help: '켜 두면 오류가 나거나 기억에 없는 메시지가 생겼을 때 앱 버전, 브라우저 종류, 모델, 설정값, 메시지 수와 토큰 수를 보내요. 아이디, 대화 내용, 이름, 오류 메시지는 보내지 않아요.' };

// A write's failure, before why (toast.failed).
export const SAVE_FAILED = '저장하지 못했어요.';
export const REMOVE_FAILED = '삭제하지 못했어요.';
export const CHANGE_FAILED = '바꾸지 못했어요.';
export const APPLY_FAILED = '적용하지 못했어요.';
// 둘러보기 (the plugin shelf): where a listed plugin shows, and what its card, its page and 게시 say.
export const PLUGIN_PLACE_WORDS: Record<PluginPlace, string> = { badge: '메시지 배지', menu: '메시지 메뉴', composer: '입력창', illustration: '삽화', memory: '장기 기억', page: '자체 화면', background: '화면 없음' };
export const MARKET = {
  title: `${TOOL} 둘러보기`,
  browse: '둘러보기',
  popular: '인기',
  fresh: '최신',
  place: '나타나는 곳',
  plain: '권한 없는 것만',
  sorts: { received: '인기순', newest: '최신순' } satisfies Record<MarketSort, string>,
  installed: '설치됨',
  open: `설치한 ${TOOL} 열기`,
  official: '공식',
  empty: `올라온 ${TOOL}이 없어요.`,
  notAuthor: '올린 계정과 파일의 제작자가 달라서 받을 수 없어요.',
  list: '둘러보기에 올리기',
  listHelp: `켜고 게시하면 누구나 둘러보기에서 이 ${TOOL}을 찾아 받을 수 있어요. 이름과 한 줄 소개, 제작자 아이디가 공개돼요.`,
  unlist: '둘러보기에서 내리기',
  unlisted: '둘러보기에서 내렸어요. 링크는 계속 쓸 수 있어요.',
  line: '한 줄 소개',
  intro: '자세한 소개',
  about: '소개',
  shots: '스크린샷',
  addShot: '스크린샷 추가',
  shotsHint: '첫 번째 스크린샷이 카드에 보여요.',
  shotsFailed: '스크린샷을 불러오지 못했어요.',
  shotShape: '카드 비율',
  card: '카드 미리보기',
  needsPlace: '나타나는 곳을 선택해 주세요.',
  needsLine: '한 줄 소개를 적어 주세요.',
  published: '최근 게시',
  history: '이전 버전',
  copyLink: '링크 복사',
  others: (author: string) => `${author}의 다른 ${TOOL}`,
};
export const INSTALL_NEW = `${TOOL}을 설치할까요?`;
export const UNDO_FAILED = '되돌리지 못했어요.';
export const MOVE_FAILED = '순서를 바꾸지 못했어요.';
// Goes to what a notice or a row points at; not the 보기 a status panel is drawn in (statusWords).
export const SEE = '보기';
// A field left without what it needs.
// A thing's name as a field calls it, and the act that keeps what a form holds.
export const NAME = '이름';
export const SAVE = '저장';
export const FIELD_ERRORS = { name: `${NAME}을 입력해 주세요.`, number: '숫자를 입력해 주세요.' };
export const COUNTING = '계산하는 중…';
// The spans a usage count is read over.
export const SPANS = { hour: '지난 1시간', today: '오늘', week: '이번 주', month: '이번 달', year: '올해', all: '전체' };
export const COST_ESTIMATE = '예상 비용';
// 장기 기억's setting for how much of its records a request takes, as its row and the notes pointing at it name it.
export const MEMORY_BUDGET = '기록';
export const AUTO_MEMORY = '자동 기록';
// Marks a chat shows on trouble, which 운영's 자동 진단 names the same.
export const TURN_FAILED = '응답 실패';
export const MEMORY_GAP = '기억에 없음';
export const MEMORY_WORKING = '기억 정리 중';
export const CACHE_BROKEN = '캐시 깨짐';
// 사용 기록's page on what the cache read and lost over every chat.
export const CACHE_PAGE = '캐시';

export const RESTORES = '복원 기록';
export const REPORT_REASON = '신고 이유';
// One named thing as the object of a sentence: '루나' 캐릭터를.
export const namedObject = (name: string, noun: string) => `'${name}' ${withParticle(noun, '을/를')}`;

// A preset of the user's own: 디스플레이's looks and a toggle section's.
export const PRESET = { noun: '프리셋', save: '프리셋으로 저장', rename: '프리셋 이름 바꾸기', named: (count: number) => `내 프리셋 ${count + 1}` };

// What a chat runs on, saved whole: its model, its prompt, that prompt's toggle values and 번역.
export const CHAT_PRESET = '대화 프리셋';

export const BIN = '휴지통';
// importTool refuses an identity whose module is in 휴지통 rather than revive it or keep a second copy.
export const TOOL_IN_BIN = `${BIN}에 같은 ${TOOL}이 있어요. 복원한 뒤에 다시 가져와 주세요.`;
export const PURGE = '영구 삭제';
export const BIN_KEEPS = `${KEEP_DAYS}일 안에 '${BIN}'에서 복원할 수 있어요.`;
export const PURGE_FREES = `${BIN}에서 ${PURGE}하면 공간이 생겨요.`;

export const COMMAND = '명령어';
export const ASSET = '에셋';

export const CHANGE_IMAGE = '이미지 바꾸기';
// Risu's backgroundHTML: a character's or a module's, past CBS and the display regex, drawn behind its chats (design §6.4).
export const BACKGROUND_HTML = '배경 HTML';
// A pick that names a preset no longer there (시스템 따라 바꾸기's slots, a character's 디스플레이).
export const PRESET_GONE = '선택한 프리셋이 삭제됐어요. 다른 프리셋을 선택해 주세요.';
export const PRESET_GONE_CHIP = '삭제된 프리셋';
export const UNREADABLE_IMAGE = '이 이미지는 열 수 없어요.';
export const BAD_PICTURE = '이 사진은 올릴 수 없어요.';
// CropDialog. free: a frame of any shape, beside the shapes its caller names.
export const CROP = { keep: '그대로 쓰기', free: '자유', failed: '이미지를 자르지 못했어요.' };
export const UNREADABLE_FILE = '파일을 읽지 못했어요.';
export const WRONG_PASSWORD = '비밀번호가 맞지 않아요.';
export const RECOVERY_KEY = '복구 키';

export const TRANSLATION_RESULT = '번역 결과';
export const TRANSLATOR_NOTE = '번역가의 노트';
export const NOTE_PLACEHOLDER = 'Master -> 주인님\n존댓말은 그대로 유지해 주세요';
export const noteLines = (note: string | undefined) => (note ?? '').split('\n').filter((line) => line.trim()).length;
export const NOTE_UNSENT = `번역 프롬프트에 '${TRANSLATOR_NOTE}' 블록을 추가해야 노트가 적용돼요.`;
export const ILLUSTRATE_NOTE = '삽화 노트';
export const ILLUSTRATE_NOTE_UNSENT = `삽화 프롬프트에 '${ILLUSTRATE_NOTE}' 블록을 추가해야 노트가 적용돼요.`;

// A row of 설정 that holds two pages, which stand under it as tabs.
export const SETTINGS_GROUP = { display: '화면과 글자', controls: '조작과 소리' };
export const PAGES = { setup: '내 구성', models: '모델 관리', connections: 'API 연결', chat: '대화', prompts: '프롬프트', personas: '페르소나', modules: '모듈', plugins: '플러그인', theme: '테마', display: '디스플레이', controls: '조작', sounds: '소리와 알림', labs: '실험실', account: '계정', usage: '사용 기록', admin: '운영' };
// 요청 경로 (runtime/models/relay CallRoute): where provider calls leave from. ask: what a route other than the server's
// costs, said before it is taken.
export const CALL_ROUTE = {
  label: '요청 경로',
  help: '모델 제공자에게 요청을 보내는 곳을 골라요. 헤이젤 서버가 기본이고, 요청 제한이 잦을 때 다른 경로로 바꿔 쓸 수 있어요.',
  // Short enough for ChoiceGroup's strip, with or without the proxy.
  routes: { server: '서버', browser: '브라우저', proxy: '프록시' },
  ask: {
    browser: { title: '브라우저에서 바로 요청할까요?', cost: `탭을 닫거나 새로고침하면 받던 응답이 끊겨요. 브라우저 요청을 막는 ${PAGES.connections}은 쓸 수 없어요.` },
    proxy: { title: '프록시를 거쳐 요청할까요?', cost: '요청과 키가 헤이젤 서버를 지나 운영자 프록시를 한 번 더 거쳐요. 제공자에게는 프록시 주소로 보여서 요청이 제한되거나 막힐 수 있어요.' },
  },
  confirm: '바꾸기',
} as const;

// Keep always-on module wording consistent: editable only in global settings, read-only marks elsewhere.
export const ALWAYS = '항상';
export const OFF = '꺼짐';
export const NOT_USED = '사용 안 함';

export const DEFAULT_MODELS = '기본 모델';
export const DEFAULT_MODELS_FAILED = `${DEFAULT_MODELS}을 바꾸지 못했어요.`;

export const MODEL_SETTINGS = '모델 설정';
// Choosing a model: the chat's chip with none chosen, and a key form's button, which the tutorial names.
export const PICK_MODEL = '모델 선택';
export const FIRST_KEY = '모델 연결';
export const NO_CHAT_MODELS = `추가한 ${MODEL_ROLES.main}이 없어요.`;
export const FREE_START = 'OpenRouter에서 무료로 시작할 수 있어요.';
export const KEY_KEPT = '키는 암호화해서 저장하고, 서버에는 남기지 않아요.';

// A kind of the user's own things: what it is called and what it is counted in.
export const THINGS: Record<Removable, { noun: string; unit: string }> = {
  character: { noun: '캐릭터', unit: '명' },
  chat: { noun: '채팅', unit: '개' },
  prompt: { noun: PAGES.prompts, unit: '개' },
  module: { noun: PAGES.modules, unit: '개' },
  persona: { noun: PAGES.personas, unit: '개' },
  profile: { noun: MODEL_SETTINGS, unit: '개' },
};
// The character's editor, a page or the chat's side panel.
export const CHARACTER_EDIT = `${THINGS.character.noun} 편집`;
export const makeFailed = (kind: Removable) => `${withParticle(THINGS[kind].noun, '을/를')} 만들지 못했어요.`;

// Always name message direction: operator → account, account → operator, or operator sending.
export const ARRIVAL_ALERT = '새 응답 알림';
export const NOTICES = { from: '운영자가 보낸 알림', received: '신고', send: '알림 보내기' };
// 알림함: the notices that hold until closed, over the ones filed with no toast.
export const NOTICE_BOX = { title: '알림', needs: '확인이 필요해요', past: '지난 알림', close: '확인', clear: '모두 삭제', empty: '알림이 없어요.' };

export const REPORT_FAILURE = '오류 제보';
export const PICTURE_NOTE = '사진은 암호화되지 않고 운영자가 볼 수 있어요. 대화 내용이 찍혔는지 확인하고 올려 주세요.';
export const DIAGNOSIS = '진단 정보';
export const DIAGNOSIS_NOTE = '대화 내용과 API 키 없이 설정값, 토큰 수, 모델, 플러그인·모듈 이름, 최근 오류만 들어가요. 오류 메시지에 입력한 내용이 일부 포함될 수 있으니 보내기 전에 확인해 주세요.';

export const BOARD = {
  title: '게시판',
  categories: { bug: '버그', idea: '제안', question: '질문', tip: '팁', news: '소식' } satisfies Record<Category, string>,
  statuses: { open: '열림', seen: '확인함', working: '진행 중', done: '완료', declined: '안 함' } satisfies Record<Status, string>,
  write: '글쓰기',
  mine: '내 글',
  activity: '게시판 알림',
  operatorOnly: '운영자에게만',
  toOperator: '운영자에게만 보내기',
  nickname: '닉네임',
  left: '탈퇴한 사용자',
  unnamed: '닉네임 없음',
  hidden: '가려짐',
  deleted: '삭제됨',
  vote: '추천',
  views: '조회',
  comment: '댓글',
  reply: '답글',
  author: '작성자',
};

export const TOOLS = '도구';

// A search field's name, the heading over its finds and the line when there are none.
export const searchOf = (noun: string) => `${noun} 검색`;
export const SEARCH_RESULTS = '검색 결과';
export const noResults = (words: string) => `'${words}' ${SEARCH_RESULTS}가 없어요.`;
export const CHAT_SEARCH = searchOf(THINGS.chat.noun);
// The composer's field.
export const MESSAGE_FIELD = '메시지';
export const TOOL_PAGES = { translator: '번역기', speaker: '음성 만들기', calculator: '비용 계산기' };

export const FEATURES_TITLE = '기능';
export const DETAIL = '세부 설정';
export const CHAT_HOME = THINGS.chat.noun;
export const CHAT_SETTINGS = `${CHAT_HOME} ${SETTINGS}`;
export const CHAT_FEATURES = `${CHAT_HOME} ${FEATURES_TITLE}`;
export const CHAT_DETAILS = `${CHAT_HOME} ${DETAIL}`;
export const TALK_PROMPT = '대화 프롬프트';
export const CONNECT_MAIN = '대화 모델 연결';
export const NO_PROMPT = '유틸리티 봇처럼';
export const FULL_SETTINGS = '전체 설정 열기';
const inFeatures = (label: string) => `${SETTINGS} › ${CHAT_HOME} › ${label}`;
export const inSettings = (page: keyof typeof PAGES) => {
  if (page === 'chat') return inFeatures(CHAT_DETAILS);
  if (page === 'display' || page === 'theme') return `${SETTINGS} › ${SETTINGS_GROUP.display} › ${PAGES[page]}`;
  if (page === 'controls' || page === 'sounds') return `${SETTINGS} › ${SETTINGS_GROUP.controls} › ${PAGES[page]}`;
  return `${SETTINGS} › ${PAGES[page]}`;
};
export const inFeature = (feature: Feature) => inFeatures(FEATURE_NAMES[feature]);

export const opens = (place: string) => `${place} 열기`;

// The only words for a layer's state, a tag beside the title of a panel that overrides a shared value (design, Secondary
// screens; user 2026-10-15). default: the shared layer's word, re-ruled 2026-10-16 to 공용, leaving 기본값 a field's
// starting value only.
export const EVERY_CHAT = '모든 채팅에 적용돼요.';
export const characterChats = (name: string) => `${name}의 모든 채팅에 적용돼요.`;
export const ONLY_THIS_CHAT = '지금 이 채팅에만 적용돼요.';
export const SCOPE = { default: '공용', chat: '이 채팅', character: '이 캐릭터', device: DEVICE } as const;
export const chatValue = (value: string) => `${SCOPE.chat} · ${value}`;
export const availability = (allowed: boolean) => allowed ? '표시' : '숨김';
export const scopeTag = (scope: keyof typeof SCOPE) => ({ label: SCOPE[scope], tone: scope === 'default' || scope === 'device' ? 'plain' : 'accent' }) as const;
// The layers above a chat that its features and agents come down through, by the name a screen gives each.
export const LAYERS = { settings: SCOPE.default, prompt: THINGS.prompt.noun, character: SCOPE.character } as const;

// A switch's state in a line of facts.
export const onOff = (on: boolean) => (on ? '켬' : '끔');
// 디스플레이's section for how a chat's own lines show, and its row for where pictures stand (the 삽화 page's door to it).
export const CHAT_LOOK = '채팅 화면';
// The switch and its offer (common/release OFFERS) name it alike.
export const REPLY_INK = { label: '응답 부드럽게 표시', help: '응답이 나올 때 서서히 선명해져요.' };
export const PICTURE_PLACE = '이미지 위치';
// 디스플레이's switch for the rail a long message is read down (ui/story/readingRail).
export const READING_RAIL = '읽기 진행 표시';
// 토큰 절약 (runtime/tasks/preread), a 실험실 experiment whose name may still change: every screen names it through this.
export const PRE_READ = '토큰 절약';
export const PRE_READ_HELP = `${MODEL_ROLES.aux}이 긴 내용을 요약해 ${MODEL_ROLES.main}의 입력 토큰을 아껴요. 요약에서 빠진 내용은 반영되지 않을 수 있어요. pdf-pod 플러그인에서 가져온 아이디어예요.`;
export const PRE_READ_PARTS: Record<keyof PrereadParts, string> = { chat: '대화', system: '시스템 프롬프트', lore: '로어북' };
const RESENDING = '응답을 받지 못해서 다시 보내고 있어요';
export const PRE_READ_WAITING = `${MODEL_ROLES.aux}이 긴 내용을 먼저 줄이고 있어요.`;
export const PRE_READ_RETRYING = `${MODEL_ROLES.aux}이 ${RESENDING}.`;
export const AGENTS = '에이전트';
export const AGENTS_HELP = `응답 전에 장면을 정리하거나 응답을 다듬어요. 에이전트마다 모델을 추가로 호출해요. Agents! P! 플러그인에서 가져온 아이디어예요.`;
export const CACHE_GUARD = '캐시 보호';
export const CACHE_GUARD_HELP = '캐시가 깨졌을 때 해결 방법과 절약할 수 있는 금액을 점검 › 캐시에서 알려 줘요.';
export const STAGE_NAMES: Record<AgentStage, string> = { pre: '전처리', post: '후처리' };
export const agentsWaiting = ({ running, retrying, total }: { running: readonly string[]; retrying: readonly string[]; total: number }) => `${withParticle((retrying.length ? retrying : running).join(', '), '이/가')} ${retrying.length ? RESENDING : '먼저 읽고 있어요'}${total > 1 ? ` · ${total - running.length}/${total} 끝남` : '.'}`;
export const polishingNow = ({ name, at, total, retrying }: { name: string; at: number; total: number; retrying?: true }) => `${withParticle(name, '이/가')} ${retrying ? RESENDING : '응답을 다듬고 있어요'}${total > 1 ? ` · ${at}/${total}` : '.'}`;
// note: what the tool says it is doing (Chat.progress), which then stands for the app's own words.
export const toolWaiting = (name: string, note = '보낼 내용 준비 중') => `${name} · ${note}`;
export const HELD_DRAWING = '그리는 중';
export const ILLUSTRATE_CLAIM_LABEL = '삽화 맡기기';
// Which plugin holds a feature the app would else run: a notice's title, and the note under the chat's 삽화.
export const heldBy = (feature: 'memory' | 'illustrate', name: string) => `${withParticle(FEATURE_NAMES[feature], '은/는')} '${name}' ${TOOL}이 맡고 있어요`;
export const toolFinishing = (name: string, note = '실행 중…') => `${name} · ${note}`;
export const STATUS = '상태';
// Placeholders until the copy batch, as every word of 상태 is.
export const STATUS_REWRITE = '상태 다시 쓰기';
export const STATUS_WRITING = '쓰는 중…';
export const STATUS_MISSED = '이번 턴 갱신 안 됨';
export const STATUS_FOLD = { open: '상태창 펼치기', close: '상태창 접기' };
// A plugin's room under a message (MessageRoom): its fold, and the message menu's switch for the chat.
export const ROOM_FOLD = { open: '상자 펼치기', close: '상자 접기' };
export const ROOM_SHOWN = { hide: '이 채팅에서 상자 숨기기', show: '이 채팅에서 상자 보이기' };
export const STATUS_NEXT_VIEW = '다른 보기';
export const STATUS_PIN = '위에 고정';
export const STATUS_DETAIL = '상태 상세';
export const PHONE = '휴대폰';
export const phoneFresh = (count: number) => `새 소식 ${count}`;
export const STATUS_COURSE = '변화';
export const STATUS_START = '시작';
export const STATUS_NONE = '이 채팅에는 상태가 없어요.';
export const statusOpen = (name: string) => `${name} 보기`;
export const statusLeave = (name: string) => `'${name}' 기록을 삭제할까요?`;
export const STATUS_LEAVE_NOTE = '이 기록의 값이 함께 사라져요.';
export const statusTaken = (name: string) => `'${name}' 이름은 이미 있어요.`;
export const statusEdit = (name: string) => `${name} 수정`;
export const STATUS_RANGE = (min: number, max: number) => `${min}에서 ${max} 사이로 적어 주세요.`;
export const STATUS_DONE = '끝낸 것';
export const STATUS_HELP = '봇이나 프롬프트가 정해 둔 상태(호감도, 장소 등)를 응답마다 기록해요. 만드는 중인 기능이라 아직 일부만 동작해요.';
export const FEATURE_NAMES: Record<Feature, string> = { translate: '번역', illustrate: '삽화', speech: '음성', memory: '장기 기억', mascot: '마스코트', preread: PRE_READ, agents: AGENTS, status: STATUS };
// A plugin's uses, as its header declares them, wherever they are listed.
export const USE_TAGS: Record<ToolUse, string> = { model: MODULE_MODELS, embed: ROLE_TAGS.embed, decide: ROLE_TAGS.decide, draw: PLUGIN_DRAWS, speak: PLUGIN_SPEAKS, memory: FEATURE_NAMES.memory, illustrate: FEATURE_NAMES.illustrate, network: NETWORK, chats: CHATS_READ, requests: REQUESTS_READ, body: BODY_REWRITE, modules: MODULES_MADE, plugins: PLUGINS_TALK, inlay: PLUGIN_INLAY, translation: PLUGIN_TRANSLATION };
// A feature's own model row; an agent's model is its prompt's.
export const TASK_MODELS = { translate: '번역 모델', illustrate: '장면 모델', memory: '기억 모델', mascot: '대사 모델', preread: `${PRE_READ} 모델`, status: `${STATUS} 모델` } as const satisfies Partial<Record<Feature, string>>;

// An unset choice takes its value from somewhere else, and names it: 기본 모델 사용, 보조 모델 사용.
export const follows = (source: string) => `${source} 사용`;

export const moduleName = (name: string) => name.trim() || '이름 없는 모듈';
export const promptName = (name: string) => name || '이름 없는 프롬프트';
// What stood where a deleted thing is named.
export const deletedOf = (noun: string) => `삭제된 ${noun}`;
export const DELETED_PROMPT = deletedOf(THINGS.prompt.noun);
export const loreName = (name: string) => name.trim() || '이름 없는 항목';
export const portraitName = (name: string) => name.trim() || '이름 없는 인물';

export const copyName = (name: string) => `${name} (사본)`;
export const copyOf = (name: string) => `'${name}'의 사본`;
export const SEE_ORIGINAL = '원본 보기';
export const RETRANSLATE = '다시 번역';
export const TRANSLATE_FAILED = '번역하지 못했어요.';
// Making a copy of anything: the busy toast, the failure and the result.
export const COPY_SAID = { busy: '사본 만드는 중…', failed: '사본을 만들지 못했어요.', made: '사본을 만들었어요.' };
export const ORIGINAL_GONE = '원본이 삭제됐어요';
// A delete that cannot run now stays in the ⋯, disabled, saying why.
export const cannotRemove = (because: string) => `${withParticle(because, '이라서/라서')} 삭제할 수 없어요`;

export const NOT_STARRED = '추가한 모델에 없음';
export const STARRED = '추가한 모델';
// Added models that 공용, or the chat looked at, runs nothing on (runtime/tasks/overview `used`).
export const IDLE_MODELS = '안 쓰는 모델';
// 내 구성's list of what fails now.
export const FINDINGS = '고칠 곳';
// A role no layer picks, or a 모델 설정 that sets nothing.
export const NOT_PICKED = '지정 안 함';
export const IMAGE_MODEL = '이미지 모델';
export const NO_IMAGE_MODEL = `연결된 ${IMAGE_MODEL}이 없어요.`;
export const SPEECH_MODEL = '음성 모델';
export const NO_SPEECH_MODEL = `연결된 ${SPEECH_MODEL}이 없어요.`;
export const VOICE = '목소리';
// A voice picked on another connection than the 음성 모델's, said where it is picked.
export const VOICE_ELSEWHERE = `${SPEECH_MODEL}과 다른 연결의 ${VOICE}예요.`;
export const AUTO_SPEECH = '자동 읽기';
export const SPEECH_MAKING = '만드는 중';
export const SPEECH_RATE = '속도';
export const SPEECH_SETTINGS = opens(`${FEATURE_NAMES.speech} 설정`);
// The player's failure, said short: the toast says why.
export const SPEECH_FAILED = '읽지 못했어요.';
export const TO_READING = '읽는 메시지로 가기';
export const SPEECH_PARTS = '읽을 부분';
export const SPEECH_AS = '읽는 언어';
// 읽는 언어's choices that are no language.
export const SPEECH_AS_WORDS = { shown: '보이는 대로', original: '원문' };
export const SPEECH_PART_NAMES: Record<SpeechPart, string> = { narration: '서술', dialogue: '대사', thought: '속마음' };
export const VOICE_NAMES: Record<keyof SpeechVoices, string> = { voice: VOICE, narrator: `${SPEECH_PART_NAMES.narration} ${VOICE}` };
// The people a character plays, each read in a voice of its own.
export const SPEECH_ROLES = '배역';
// 서술 목소리 unset: the 목소리 reads the narration too.
export const SAME_AS_DIALOGUE = `${SPEECH_PART_NAMES.dialogue}와 같음`;
// 음성 만들기's field.
export const READ_TEXT = '읽을 텍스트';
export const CHANGE_PASSWORD = '비밀번호 변경';
export const KEY_VIEW = '키 보기·변경';
export const SIGN_IN_AGAIN = '다시 로그인';
export const TOKEN_VIEW = '토큰 보기';
// A table's column of where a thing is used.
export const USED_IN = '사용처';

export const NO_STARRED = '추가한 모델이 없어요.';
export const NO_STARRED_MENU = `${NO_STARRED} ${inSettings('connections')}에서 추가할 수 있어요.`;

export const CAST = '등장인물';

export const BOOKMARK = '북마크';

export const LINEAGE = '분기 지도';
// A chat carried on from another (이어가기), and what it brought of that chat's memory.
export const carriedOn = (from: string, left: number) => `${from}에서 이어짐${left ? ` · 이전 메시지 ${left}개는 ${FEATURE_NAMES.memory}에 담김` : ''}`;
export const CARRIED = '이어온 기록';
// An open thread the next reply is asked to take up, and the part of the request that asks it (engine/pipeline direction).
export const TAKE_UP = '다음 응답에서 다루기';
// 장기 기억's document (app/chat/ChatMemory): what stands now, the threads still open in it, and what happened so far.
export const MEMORY_NOW = '현재 상태';
export const OPEN_THREADS = '안 풀린 일';
export const MEMORY_SO_FAR = '지난 기록';
export const FORGET_ORIGIN = '원본 연결 끊기';
export const deletedChat = (name: string) => `${deletedOf(THINGS.chat.noun)} '${name}'`;

export const DEFAULT_VARIABLES = '기본 변수';
// A card's own instructions, which stand in for a prompt's 본문 and 글로벌 노트.
export const CARD_INSTRUCTIONS = { systemPrompt: '시스템 프롬프트', postHistoryInstructions: '대화 뒤 지시문' };
// A card's onboarding: questions a new chat asks, whose answers it starts from.
export const ONBOARDING = '시작 전 설문';

export const SCRIPTS = { part: '스크립트', list: '스크립트 목록', regex: '정규식', triggers: '트리거' };
// What 사용 기록's 쓰임 calls each group of calls (model/usage Use), and the calls whose purpose is not known.
export const USE_NAMES: Record<Use, string> = { reply: '대화 응답', ...FEATURE_NAMES, script: `${SCRIPTS.part}·${TOOL}`, embedding: ROLE_TAGS.embed };
export const UNKNOWN_USE = '용도를 알 수 없음';
export const STAGES: Record<RegexScript['stage'], string> = { input: '입력', output: '응답', process: '요청', display: '화면', translation: '번역' };
// One without a name, by its place in its list: the same in the editor and in 상태창 지정.
export const scriptName = (name: string, list: 'regex' | 'triggers', place: number) => name.trim() || `${SCRIPTS[list]} ${place + 1}`;

export const CHAPTER = '챕터';

export const NO_CHARACTER = '캐릭터 없이';

export const EXPORT = '내보내기';
export const CHAT_FILE = '채팅 파일';
export const IMPORT_CHATS = '채팅 가져오기';
// The ways in beside a file: a share or hub link, and Risu's whole library.
export const LINK_IMPORT = '링크로 가져오기';
export const MOVE_IN = 'Risu에서 이사';
export const READ_BACKUP = '백업 읽기';
// An import's state, as a file import and 이사 both title it.
export const IMPORTING = { busy: '가져오는 중', failed: '가져오지 못했어요', empty: '가져올 수 있는 파일이 없어요.' };
export const ARCA_LOG = '아카라이브용 HTML';
// Risu chat files import only through the selected character's chat list, never its card importer.
export const RISU_CHAT_FILE = 'Risu 채팅 파일';
export const RISU_LOSES = 'Risu에서 캐릭터를 선택한 뒤 채팅 목록의 가져오기로 열 수 있어요. 다른 버전, 수정한 첫 메시지, 번역, 이미지·삽화, 장기 기억, 등장인물, 채팅별 프롬프트·페르소나·모델 설정은 제외돼요.';
export const risuLeftOut = ({ greetings, lore, unread }: LeftOut) =>
  [
    greetings ? `수정한 첫 메시지 ${greetings}개는 빠지고 캐릭터 카드의 원래 첫 메시지로 보여요.` : '',
    lore ? `Risu 로어북에서 지원하지 않는 ${CHAT_LORE} 항목 ${lore}개는 빠졌어요.` : '',
    unread ? `열리지 않는 채팅 ${unread}개는 빠졌어요.` : '',
  ].filter(Boolean).join(' ');

// Unset model settings send nothing and must never look like measured numbers.
// Use 원래 값, not 기본값, which could name the default profile.
export const ORIGINAL = '원래 값';
export const UNSET = `모델 ${ORIGINAL}`;

// A 설정 묶음's discount lane (design §6.7), a reply waiting on its batch, and one whose batch 멈추기 canceled, which
// shows an answer made before the cancel landed.
export const DISCOUNT = '할인 받기';
export const DEFERRED = 'Deferred';
export const DISCOUNT_WAITING = {
  submitting: '할인 요청을 접수하는 중이에요. 끝날 때까지 탭을 열어 두세요.',
  queued: '할인 요청 대기 중',
  streaming: null,
  whole: '할인 요청으로 생성 중이에요. 응답이 완성되면 한 번에 보여요.',
};
export const DISCOUNT_STOPPING = '멈추는 중이에요. 그사이에 응답이 다 만들어지면 완성된 응답을 보여 줘요.';
export const PDF_SEND = 'PDF로 보내기';

export const RETRYING = `${RESENDING}.`;
export const RETRY_COUNT = '실패하면 다시 보내기';
export const RETRY_HELP = '응답이 오기 전에 실패하면 이 횟수만큼 다시 시도해요.';
export const LORE_BUDGET_LABEL = '로어북 최대 분량';
// done: what changing several entries says; counted: how many, such as 항목 3개.
export const LORE_WHEN: { value: LoreWhen; label: string; done: (counted: string) => string }[] = [
  { value: 'keys', label: '키워드 감지', done: (counted) => `${counted}는 키워드가 나오면 넣어요.` },
  { value: 'always', label: ALWAYS, done: (counted) => `${counted}는 항상 넣어요.` },
  { value: 'off', label: OFF, done: (counted) => `${counted}를 껐어요.` },
];
export const LOREBOOK = '로어북';
export const CHAT_DETAIL = { reply: '응답', lore: LOREBOOK };
// A reply's own panel and what it shows of the request and the answer.
export const REPLY_INFO = '응답 정보';
export const RESPONSE_RAW = '응답 원문';
export const CACHE_READ = '캐시에서 읽음';
export const INPUT_TRANSLATION = '입력 번역';
export const LORE_SCAN_WORDS = {
  tokenBudget: { label: LORE_BUDGET_LABEL, help: '켜 둔 로어북 항목을 요청마다 이만큼까지 넣어요.', unit: '토큰', amount: (count: string) => `${count} 토큰`, is: '이에요' },
  scanDepth: { label: '검색 깊이', help: '최근 메시지 몇 개에서 키워드를 찾을지 정해요.', unit: '개', amount: (count: string) => `${count}개`, is: '예요' },
  recursive: { label: '재귀 검색', help: '들어간 항목의 내용에 다른 항목의 키워드가 있으면 그 항목도 이어서 넣어요.' },
  fullWordMatching: { label: '단어 단위 검색', help: "키워드가 다른 단어의 일부일 때는 매칭하지 않아요. 한국어는 조사가 붙어도 다른 단어로 판단하므로, '달'을 키워드로 넣으면 '달빛'이나 '달이'에서는 활성화되지 않아요." },
} as const;
export const ANSWER = '응답 받기';
export const ANSWER_INSTRUCTION_LABEL = `${ANSWER} 지시`;
export const CHAT_LORE = '채팅 로어북';

export const defaultMark = (isDefault: boolean, name: string) => (isDefault && name.trim() !== FIRST_PROFILE_NAME ? '기본' : undefined);

export const detailLabel = (set: number) => (set ? `${DETAIL} · ${set}개 정함` : DETAIL);

export const UNKNOWN = '알 수 없음';
// 으로, not 로: every word it takes ends in a consonant, 기본값, 공용 and 원래 값.
export const resetTo = (value: string) => `${value}으로 되돌리기`;
export const RESET = resetTo('기본값');
export const UNDO = '되돌리기';
export const STOP = '멈추기';
export const CLOSE = '닫기';
export const CLOSE_SETTINGS = `${SETTINGS} ${CLOSE}`;
// What is written in a place taken out whole.
export const CLEAR = '비우기';
export const LOADING = '불러오는 중…';
export const IN_USE = '사용 중';
export const GENERATING = '생성 중…';
export const SAVING = '저장 중';
export const CHAT_LOADING = '채팅을 불러오는 중';
export const CHAT_SHOW_FAILED = '채팅을 화면에 표시하지 못했어요.';
export const USAGE_FAILED = '사용량을 불러오지 못했어요.';
// A loading screen's title, and the first steps of opening an account.
export const LOADING_TITLE = '불러오는 중';
export const OPEN_STEPS = { account: '계정 확인', unlock: '잠금 해제' };
export const READING_SETTINGS = '읽기 설정';
export const SECONDARY_KEYS = '보조 키워드';
// A prompt's note for chats that have none of their own.
export const DEFAULT_NOTE = '기본 노트';
export const EMPTY_VALUE = '비어 있음';
export const NO_TOGGLES = '토글이 없어요.';
export const LAB = '실험';
export const PROMPT_MODELS = '프롬프트별 지정 모델';
export const SEE_ALL = '모두 보기';
// The first few of a run of names, the rest counted.
export const firstOf = (names: string[], shown: number) => `${names.slice(0, shown).join(', ')}${names.length > shown ? ` 외 ${names.length - shown}개` : ''}`;
export const MISSED = '가져오지 못한 항목';
export const EMPTY_FOLDER = '비어 있는 폴더예요.';
export const SET_DEFAULT = '기본으로 지정';
export const SET_DEFAULT_FAILED = `${SET_DEFAULT}하지 못했어요.`;

// A share link: the character ⋯ item and its dialog, 설정 › 계정's list, the link's own page and the operator's inbox.
// held: paused by a report or the operator; removed: blocked by the operator.
export const SHARE = {
  act: '링크로 공유',
  cut: '링크 끊기',
  update: '새 버전으로 업데이트',
  received: '받은 횟수',
  list: '공유한 링크',
  held: '보류 중',
  removed: '운영자가 내림',
  cover: '미리보기 글',
  coverHelp: '링크를 붙여 넣은 곳에 이름과 제작자, 소개 첫 줄이 보여요.',
  heldNote: '신고가 접수되어 운영자가 확인하는 동안 일시 보류된 링크예요.',
  removedNote: '운영자가 내린 링크예요.',
  goneNote: '공유가 중단됐거나 운영자가 내린 링크예요.',
  unreadable: '링크를 열 수 없어요.',
  download: '파일로 받기',
  bring: '헤이젤로 가져오기',
  // A plugin's link (게시): its first version and every one after.
  publish: '게시',
  publishAgain: '새 버전 게시',
  take: '받기',
  // A plugin's 업데이트 undone: the version it had before.
  previous: '이전 버전으로',
  link: '링크',
  cutDone: '링크를 끊었어요.',
};
