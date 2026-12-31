import { describe, expect, it } from 'vitest';
import { matches } from '../../common/search';
import { CONNECTION_TYPES } from '../../../connectors/registry';
import type { Starred } from '../../../connectors/types';
import { CHAT_HOME, FEATURE_NAMES, PAGES, PICTURE_PLACE, READ_TEXT, TOOL_PAGES, VOICE } from '../../common/words';
import { FEATURES } from '../../../model/features';
import { EMPTY_SETTINGS } from '../../../model/settings';
import type { Route, SettingsPage } from '../routes';
import { hitKey, hitsOf, hitTexts, subpages } from './terms';

const PLACES = [
  ...(['models', 'connections', 'chat', 'labs', 'prompts', 'personas', 'modules', 'plugins', 'theme', 'display', 'controls', 'sounds', 'account', 'admin'] satisfies SettingsPage[]).map((page) => ({ page, label: PAGES[page] })),
  ...FEATURES.map((page) => ({ page, label: FEATURE_NAMES[page] })),
].map((place) => ({ ...place, route: { kind: 'settings' } as const }));
const TOOL_PLACES = (['translator', 'speaker', 'calculator'] as const).map((page) => ({ page, label: TOOL_PAGES[page], route: { kind: page } }));
const home = { page: 'features', label: CHAT_HOME, route: { kind: 'features', here: true } } as const;
const hits = hitsOf([home, ...PLACES, ...TOOL_PLACES], subpages({ ...EMPTY_SETTINGS, profile: 'main' }, [{ id: 'main' }], [], true));
const search = (words: string) => hits.filter((hit) => matches(words, ...hitTexts(hit)));

const SHOWN = Object.values(
  import.meta.glob<string>(['/src/app/{settings,models,connections,admin,tools}/*.tsx', '/src/app/common/{TranslateRows,IllustrateRows,MemoryFields,ReadingRows,RetriesRow}.tsx', '!**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }),
);
// The element's own label or title, past attributes before it; an inner control's own label is not it.
const LITERAL = /<(?:SettingRow|CountRow|TaskModelRow|Section|Panel)\s+(?:\w+=(?:\{[^}]*\}|"[^"]*")\s+)*(?:label|title)="([^"]+)"/g;
// Shown, but no one searches by them: the usage page's sections and its cache page's, 장기 기억's on-switch.
const NOT_SOUGHT = new Set(['요일과 시간', '함께한 캐릭터', '요약', '쓰임', '사용', '깨진 곳', '세부 원인']);

describe('설정 검색', () => {
  it('holds every literal title and row label the settings pages show', () => {
    const held = new Set(hits.flatMap(hitTexts));
    const shown = new Set(SHOWN.flatMap((text) => [...text.matchAll(LITERAL)].map((match) => match[1]!)));
    expect(shown.size).toBeGreaterThan(40);
    expect([...shown].filter((label) => !held.has(label) && !NOT_SOUGHT.has(label))).toEqual([]);
  });

  it('finds what people ask for, each hit a label on a page', () => {
    for (const words of ['스트리밍', 'API 키', '온도', 'temperature', 'TEMPERATURE', '최대 토큰', '휴지통', '내보내기', '언어', '캐싱', '폰트', '다크', '라이트', '메모리']) expect(search(words), words).not.toEqual([]);
    expect(search('캐시').map(({ term }) => term)).toEqual(expect.arrayContaining(['캐시', '캐시 보호']));
    expect(search('정규식 적용 전').map(({ term }) => term)).toEqual(['화면 정규식 적용 전 번역']);
  });

  it('shows the real label for a hidden word', () => {
    for (const [word, label] of [['캐싱', '캐시'], ['폰트', '글꼴'], ['다크', '모드'], ['메모리', '장기 기억'], ['temperature', '온도'], ['최대 토큰', '응답 최대 길이'], ['API 키', 'API 연결']] as const) expect(search(word).map(({ term }) => term), word).toEqual([label]);
  });

  it('links everyday words to one editable row and keeps the chat scope', () => {
    for (const words of ['응답 길이', '답변 길이', '최대 토큰']) {
      expect(search(words).map(({ to, seek }) => [to, seek])).toEqual([[home.route, '응답 최대 길이']]);
    }
    expect(search('대화 모델').map(({ to, seek }) => [to, seek])).toEqual([[home.route, '대화 모델']]);
    expect(search('모델 관리').map(({ term }) => term)).toEqual([PAGES.models]);
    expect(search('글씨 크기').map(({ term }) => term)).toEqual(['글자 크기']);
    expect(search('자동 번역').map(({ term }) => term)).toContain('응답 번역');
    expect(search('새 채팅에서 켜기').map(({ term }) => term)).toEqual(['자동 기록']);
    expect(search('번역').map(({ term }) => term)).toContain(TOOL_PAGES.translator);
    expect(search('번역').map(({ term }) => term)).toContain(FEATURE_NAMES.translate);
  });

  it.each(['비용', '요금', '사용량'])('opens the usage report first for %s', (words) => {
    expect(search(words)[0]).toMatchObject({ term: PAGES.usage, to: { kind: 'usage' } });
  });

  it('finds password changes only for signed-in accounts', () => {
    expect(search('비밀번호')[0]).toMatchObject({ seek: '비밀번호 변경', to: { kind: 'account' } });
    expect(hitsOf(PLACES, subpages(EMPTY_SETTINGS, [], [], false)).some((hit) => matches('비밀번호', ...hitTexts(hit)))).toBe(false);
  });

  it('finds every registered provider and everyday names for settings and help', () => {
    for (const { label } of CONNECTION_TYPES) expect(search(label)[0]?.term, label).toBe(PAGES.connections);
    expect(search('영어')[0]?.seek).toBe('내 메시지 번역');
    expect(search('시스템 프롬프트')[0]?.term).toBe(PAGES.prompts);
    expect(search('요약 모델')[0]).toMatchObject({ seek: '기억 모델', to: { kind: 'feature', feature: 'memory' } });
    expect(search('엔터')[0]?.seek).toBe('Enter로 보내기');
    expect(search('가이드')[0]?.to.kind).toBe('guide');
    expect(search('문의')[0]?.seek).toBe('운영자에게만 보내기');
  });

  it('opens connections and model copies by name, even with repeated labels and a catalog alias', () => {
    const model = { name: 'Base Name', id: 'org/model', label: '대화 모델' } as Starred;
    const value = { label: 'My provider', starred: [model, { ...model, entry: 'copy' }] };
    const index = hitsOf([home, ...PLACES], subpages(EMPTY_SETTINGS, [], [{ id: 'a', value }], true));
    expect(new Set(index.map(hitKey)).size).toBe(index.length);
    const find = (words: string) => index.filter((hit) => matches(words, ...hitTexts(hit))).map(({ to }) => to);
    expect(find('my provider')).toEqual([{ kind: 'connection', id: 'a' }]);
    for (const name of ['Base Name', 'org/model', '대화 모델']) {
      expect(find(name)).toEqual(expect.arrayContaining([{ kind: 'model', connection: 'a', model: 'org/model' }, { kind: 'model', connection: 'a', model: 'copy' }]));
    }
  });

  it('opens the tools, pages of 설정 like any other', () => {
    expect(search('계산기').map(({ term, where, to }) => [term, where, to])).toEqual([[TOOL_PAGES.calculator, [], { kind: 'calculator' }]]);
    expect(search(TOOL_PAGES.translator).find(({ term }) => term === TOOL_PAGES.translator)).toMatchObject({ where: [], to: { kind: 'translator' } });
    expect(search('원문').find(({ where }) => where[0] === TOOL_PAGES.translator)?.to).toEqual({ kind: 'translator' });
    expect(search('음성 생성').map(({ term, to }) => [term, to])).toEqual([[TOOL_PAGES.speaker, { kind: 'speaker' }]]);
    expect(search(READ_TEXT).map(({ where, to }) => [where, to])).toEqual([[[TOOL_PAGES.speaker], { kind: 'speaker' }]]);
    expect(search(VOICE).map(({ where }) => where[0])).toEqual(expect.arrayContaining([FEATURE_NAMES.speech, TOOL_PAGES.speaker]));
  });

  it('finds 이미지 위치 by 삽화 위치, on each page that shows it', () => {
    expect(search('삽화 위치').map(({ term, where }) => [term, where])).toEqual(expect.arrayContaining([[PICTURE_PLACE, [FEATURE_NAMES.illustrate]], [PICTURE_PLACE, [PAGES.display]]]));
  });

  it('opens the default 모델 설정 from one of its rows, and 모델 when there is none', () => {
    expect(search('스트리밍').map(({ to }) => to)).toEqual([{ kind: 'profile', id: 'main' }]);
    const none = hitsOf(PLACES, subpages({ ...EMPTY_SETTINGS, profile: 'gone' }, [], [], true));
    expect(none.find(({ term }) => term === '스트리밍')?.to).toEqual({ kind: 'models' });
  });

  it('seeks the row a hit names, and nothing on a hit that names the page itself', () => {
    expect(search('스트리밍')[0]?.seek).toBe('스트리밍');
    expect(search('캐싱')[0]?.seek).toBe('캐시');
    expect(hits.find(({ term, where }) => term === '디스플레이' && where.length === 0)?.seek).toBeUndefined();
  });

  it('leads with the page a search names, before the rows that hold the words', () => {
    expect(search('모델')[0]).toMatchObject({ term: PAGES.models, where: [] });
    expect(search('새 연결')[0]).toMatchObject({ where: [PAGES.connections], to: { kind: 'add-connection' } });
  });

  it('seeks the pages a place lists in its own body as it is, each under its own name', () => {
    type Sought = { page: SettingsPage; label: string; route: Route; holds?: Sought[] };
    const translate: Sought = { page: 'translate', label: FEATURE_NAMES.translate, route: { kind: 'feature', feature: 'translate' } };
    const held = hitsOf<Sought>([{ page: 'features', label: '기능', route: { kind: 'features' }, holds: [translate] }], {});
    expect(held.map(({ term }) => term).slice(0, 2)).toEqual(['기능', FEATURE_NAMES.translate]);
    expect(held.find(({ term }) => term === '응답 번역 언어')).toMatchObject({ where: [FEATURE_NAMES.translate], to: translate.route });
  });

  it('keys each row of a result list apart', () => {
    const keys = hits.map(hitKey);
    expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([]);
  });
});
