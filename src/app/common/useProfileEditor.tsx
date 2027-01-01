import { useState, type ReactNode } from 'react';
import { modelSettings } from '../../connectors/registry';
import { fit, SERVICE_TIERS, VERBOSITY, WHOLE, type Accepts, type Change, type ModelSettings, type PdfKeep, type Reasoning, type SettingsSchema } from '../../connectors/settings';
import { entryName, replyLimit, type Starred } from '../../connectors/types';
import type { Stored } from '../../model/kinds';
import { profileUsers, renameProfile, setProfileSettings, withSettings, type ProfileUser } from '../../runtime/models/profiles';
import { choices } from './reading';
import { DetailFold } from './DetailFold';
import { RetriesRow } from './RetriesRow';
import { typedText } from './typed';
import { useAutosave } from './useAutosave';
import { DEFERRED, DISCOUNT, PDF_SEND, UNSET } from './words';
import { useConnections, useSettings, useStore } from '../session';
import { ChoiceGroup, NumberInput, PhraseField, Section, SettingGroup, SettingRow, Switch, TextField } from '../ui';
import { CACHE, changeLine, EXTRA_LABEL, extraError, followsRetries, DETAIL, LEVELS, levelName, MAIN, NUMBER, PDF_KEEP_WORDS, PROFILE_ROWS, SERVICE_TIER_LABEL, SERVICE_TIER_WORDS, VERBOSITY_LABEL, VERBOSITY_WORDS, type Field } from './settingWords';
import { count, readCount, readOptional, readTyped } from './typedNumber';

const whole = (field: Field | 'budget') => field === 'budget' || field === 'context' || WHOLE.has(field);
// undefined: left empty, which unsets it. null: not a number the field takes.
const readNumber = (text: string, field: Field | 'budget') => readOptional(text, whole(field));
const BUDGET_START = 8000;
const RECENT_START = 20;
// 100 would leave nothing to pack.
const readRecent = (text: string) => {
  const share = readCount(text);
  return share !== null && share <= 99 ? share : null;
};

type Choice = 'unset' | 'off' | 'adaptive' | 'budget' | `level:${string}`;
const choiceOf = (reasoning: Reasoning | undefined): Choice => (!reasoning ? 'unset' : reasoning.kind === 'level' ? `level:${reasoning.level}` : reasoning.kind);

// schema null: this version cannot call it.
export type User = ProfileUser & { schema: SettingsSchema | null; changes: Change[] };

// The name rides in the settings' patch, so one queue orders both writes.
type Saved = ModelSettings & { name: string };
const split = ({ name, ...settings }: Partial<Saved>): { name?: string; settings: ModelSettings } => ({ name, settings });

// One mounted editor/queue per profile, shared between profile and model frames.
// Model pages explain fit/caps once and show that model's catalog defaults; profile pages cannot promise one
// connection's inherited retry count because profiles span connections.
export function useProfileEditor(stored: Stored<'profile'>, { model, retries }: { model?: Starred; retries?: number } = {}) {
  const store = useStore();
  const settings = useSettings();
  const connections = useConnections();
  const { id } = stored;

  const [drafts, setDrafts] = useState<Partial<Record<Field | 'budget' | 'recent', string>>>({});
  const { status, unsaved, change, save, flush, remove: removing } = useAutosave<Saved>(`profile:${id}`, async (patch) => {
    const { name: renamed, settings: values } = split(patch);
    if (renamed !== undefined) {
      const done = await renameProfile(store, id, renamed);
      if (!done.ok) return done;
    }
    return Object.keys(values).length ? setProfileSettings(store, id, values) : { ok: true };
  });
  const shown = withSettings(stored.value.settings, split(unsaved).settings);
  const name = unsaved.name ?? stored.value.name;
  const set = (values: ModelSettings) => void save(values);

  function type(field: Field | 'budget', draft: string, value: (number: number) => ModelSettings) {
    setDrafts((current) => ({ ...current, [field]: draft }));
    const key = field === 'budget' ? 'reasoning' : field;
    const typed = readTyped(draft, whole(field));
    if (draft.trim() === '' && field !== 'budget') change({ [key]: undefined });
    else change(typed.ok ? value(typed.value) : { [key]: undefined }, typed.ok);
  }

  const rename = (next: string) => change({ name: next.trim() });

  const users: User[] = profileUsers(connections, settings.profile, id).map((user) => {
    const schema = modelSettings(user.connection.value, user.model);
    return { ...user, schema, changes: schema ? fit(schema, shown).changes : [] };
  });
  const callable = users.filter((user): user is User & { schema: SettingsSchema } => user.schema !== null);

  function noteFor(setting: Change['setting']): string | undefined {
    if (model) return undefined;
    const left = users.filter((user) => user.changes.some((change) => change.setting === setting && change.change === 'left-out')).map((user) => entryName(user.model));
    const capped = users.flatMap((user) => user.changes.flatMap((change) => (change.setting === setting && change.change === 'capped' ? [`${entryName(user.model)} ${count(change.to)}`] : [])));
    return changeLine(left, capped);
  }

  function numberRow(field: Field): ReactNode {
    const { label, help, unit, unset } = NUMBER[field];
    const value = shown[field];
    // null: the catalog gave no number, so the field keeps naming where the value comes from.
    const known = (field === 'maxOutput' ? model && replyLimit(model) : field === 'context' ? model?.contextLength : null) ?? undefined;
    const draft = typedText(drafts[field], (text) => readNumber(text, field), value, (number) => (number === undefined ? '' : String(number)));
    const typed = draft.trim() === '' ? null : readTyped(draft, whole(field));
    return (
      <SettingRow
        key={field}
        label={label}
        help={help}
        description={value === undefined && known !== undefined ? (unset ?? UNSET) : undefined}
        changed={value !== undefined}
        error={typed && !typed.ok ? typed.error : undefined}
        note={noteFor(field)}
        control={
          <NumberInput
            label={label}
            value={draft}
            unit={unit}
            placeholder={known === undefined ? (unset ?? UNSET) : count(known)}
            placeholderTone={known === undefined ? 'hint' : 'value'}
            invalid={typed?.ok === false}
            onChange={(next) => type(field, next, (number) => ({ [field]: number }))}
          />
        }
      />
    );
  }

  function reasoningRow(): ReactNode {
    const reasoning = shown.reasoning;
    const current = choiceOf(reasoning);
    const offers = (takes: (rules: SettingsSchema['reasoning']) => boolean) => callable.length === 0 || callable.some((user) => takes(user.schema.reasoning));
    const named = callable.length === 0 ? Object.keys(LEVELS) : [...new Set(callable.flatMap((user) => (user.schema.reasoning.level === false ? [] : user.schema.reasoning.levels)))];
    const known = Object.keys(LEVELS);
    const levels = [...known.filter((level) => named.includes(level)), ...named.filter((level) => !known.includes(level))];
    // One stored elsewhere with a level still names it, so picking another choice never drops it unseen.
    const adaptive = reasoning?.kind === 'adaptive' && reasoning.level !== null ? `적응형 · ${levelName(reasoning.level)}` : '적응형';
    const options: { value: Choice; label: string }[] = [
      { value: 'unset', label: UNSET },
      ...(offers((rules) => rules.off !== false) ? [{ value: 'off' as const, label: '끔' }] : []),
      ...(offers((rules) => rules.adaptive !== false) ? [{ value: 'adaptive' as const, label: adaptive }] : []),
      ...levels.map((level) => ({ value: `level:${level}` as const, label: levelName(level) })),
      ...(offers((rules) => rules.budget.accepted !== false) ? [{ value: 'budget' as const, label: '예산' }] : []),
    ];
    if (!options.some((option) => option.value === current)) options.push({ value: current, label: current === 'adaptive' ? adaptive : current.startsWith('level:') ? levelName(current.slice(6)) : current });

    const pick = (choice: Choice) => {
      setDrafts((drafted) => ({ ...drafted, budget: undefined }));
      if (choice === 'budget') return set({ reasoning: { kind: 'budget', tokens: reasoning?.kind === 'budget' ? reasoning.tokens : BUDGET_START } });
      const next: Reasoning | undefined =
        choice === 'unset' ? undefined : choice === 'off' ? { kind: 'off' } : choice === 'adaptive' ? { kind: 'adaptive', level: null } : { kind: 'level', level: choice.slice('level:'.length) };
      set({ reasoning: next });
    };
    const draft = typedText(drafts.budget, (text) => readNumber(text, 'budget') ?? null, reasoning?.kind === 'budget' ? reasoning.tokens : undefined, (tokens) => (tokens === undefined ? '' : String(tokens)));
    const typed = reasoning?.kind === 'budget' ? readTyped(draft, true) : null;
    return (
      <SettingRow
        key="reasoning"
        label={PROFILE_ROWS.reasoning}
        changed={reasoning !== undefined}
        error={typed && !typed.ok ? typed.error : undefined}
        note={noteFor('reasoning')}
        control={
          <>
            <ChoiceGroup layout="fit" label={PROFILE_ROWS.reasoning} options={options} value={current} onChange={pick} />
            {reasoning?.kind === 'budget' && (
              <NumberInput label={PROFILE_ROWS.budget} unit="토큰" value={draft} invalid={!typed?.ok} onChange={(next) => type('budget', next, (tokens) => ({ reasoning: { kind: 'budget', tokens } }))} />
            )}
          </>
        }
      />
    );
  }

  // Shown where a model on this 설정 can be sent it, or while a value is set, so a stored one is never hidden.
  function choiceRow<V extends string>(setting: 'verbosity' | 'serviceTier', label: string, help: string, values: readonly V[], words: Record<V, string>, value: V | undefined, pick: (value: V | undefined) => ModelSettings): ReactNode {
    if (value === undefined && callable.length > 0 && callable.every((user) => user.schema[setting] === false)) return null;
    return (
      <SettingRow
        key={setting}
        label={label}
        help={help}
        changed={value !== undefined}
        note={noteFor(setting)}
        control={
          <ChoiceGroup<V | 'unset'>
            layout="fit"
            label={label}
            options={[{ value: 'unset', label: UNSET }, ...values.map((choice) => ({ value: choice, label: words[choice] }))]}
            value={value ?? 'unset'}
            onChange={(next) => set(pick(next === 'unset' ? undefined : next))}
          />
        }
      />
    );
  }

  // Shown only where a model on this 설정 may take it, or while it is set, so a stored one is never hidden.
  const offered = (value: unknown, accepts: (schema: SettingsSchema) => Accepts) => Boolean(value) || callable.some((user) => accepts(user.schema) !== false);

  const summaryRow = offered(shown.reasoningSummary, (schema) => schema.reasoning.summary) && (
    <SettingRow
      key="reasoningSummary"
      label={PROFILE_ROWS.summary}
      help="모델이 추론 과정을 요약해서 보내 줘요. OpenAI는 조직 인증을 받지 않은 계정의 요청을 거부할 수 있어요."
      changed={shown.reasoningSummary !== undefined}
      note={noteFor('reasoningSummary')}
      control={<Switch label={PROFILE_ROWS.summary} checked={shown.reasoningSummary === true} onChange={(on) => set({ reasoningSummary: on ? true : undefined })} />}
    />
  );

  const cacheRow = (
    <SettingRow
      key="cache"
      label={PROFILE_ROWS.cache}
      help={{ text: '전송한 프롬프트의 앞부분을 캐시에 저장해 두고 다음 요청에서 저렴하게 읽어요. 처음 캐시에 쓸 때는 비용이 조금 더 발생해요', demo: { name: 'promptCache' } }}
      changed={shown.cache !== undefined}
      note={noteFor('cache')}
      control={
        <ChoiceGroup
          layout="fit"
          label={PROFILE_ROWS.cache}
          options={[{ value: 'off' as const, label: '끔' }, ...choices(CACHE)]}
          value={shown.cache ?? 'off'}
          onChange={(value) => set({ cache: value === 'off' ? undefined : value })}
        />
      }
    />
  );

  const hasDeferred = callable.some((user) => user.schema.deferred);
  const deferred = shown.discount === 'deferred' || hasDeferred;
  const discountRow = offered(shown.discount, (schema) => schema.discount) && (
    <SettingRow
      key="discount"
      label={DISCOUNT}
      help={deferred ? 'Vertex AI 글로벌에서 Deferred를 고르면 대화 응답을 반값에 받아요. 24시간 안에 완료되는 게 목표지만 보장되진 않아요. 웹 검색과 도구는 같이 쓸 수 없고, 번역 같은 보조 작업엔 적용되지 않아요.' : '요금이 절반으로 줄어드는 대신 응답이 느려질 수 있어요. 번역 등 보조 작업은 할인되지 않아요.'}
      description={shown.discount === 'deferred' ? 'Google이 요청과 응답을 7일간 보관해요.' : undefined}
      changed={shown.discount !== undefined}
      note={noteFor('discount')}
      control={deferred ? (
        <ChoiceGroup<'off' | 'default' | 'deferred'>
          layout="fit"
          label={DISCOUNT}
          options={[{ value: 'off', label: '끔' }, { value: 'default', label: hasDeferred && callable.every((user) => user.schema.deferred || user.schema.discount === false) ? 'Flex' : '기본 할인' }, { value: 'deferred', label: DEFERRED }]}
          value={shown.discount === true ? 'default' : shown.discount ?? 'off'}
          onChange={(value) => set({ discount: value === 'off' ? undefined : value === 'default' ? true : value })}
        />
      ) : <Switch label={DISCOUNT} checked={shown.discount === true} onChange={(on) => set({ discount: on ? true : undefined })} />}
    />
  );

  function pdfRow(): ReactNode {
    const pdf = shown.pdf;
    if (!offered(pdf, (schema) => schema.pdf)) return null;
    const draft = typedText(drafts.recent, readRecent, pdf?.keep === 'recent' ? pdf.recent : undefined, (recent) => (recent === undefined ? '' : String(recent)));
    const recent = pdf?.keep === 'recent' ? readRecent(draft) : undefined;
    const pick = (keep: PdfKeep | 'off') => {
      setDrafts((drafted) => ({ ...drafted, recent: undefined }));
      set({ pdf: keep === 'off' ? undefined : { keep, recent: pdf?.recent ?? RECENT_START } });
    };
    const typeRecent = (next: string) => {
      setDrafts((drafted) => ({ ...drafted, recent: next }));
      const typed = readRecent(next);
      change(typed === null || !pdf ? { pdf: undefined } : { pdf: { ...pdf, recent: typed } }, typed !== null);
    };
    return (
      <SettingRow
        key="pdf"
        label={PDF_SEND}
        help={{
          text: '지난 대화를 PDF로 묶어 보내 입력 토큰을 아껴요. 대화를 문서로 인식해 응답이 조금 달라질 수 있어요. pdf-pod 플러그인에서 가져온 아이디어예요.',
          // Credit with its link, as promised to pdf-pod's author when the port was allowed.
          open: { label: 'pdf-pod 보기', onClick: () => window.open('https://arca.live/b/characterai/186333157', '_blank', 'noopener') },
        }}
        changed={pdf !== undefined}
        error={recent === null ? '1부터 99 사이의 값을 입력해 주세요.' : undefined}
        note={noteFor('pdf')}
        control={
          <>
            <ChoiceGroup<PdfKeep | 'off'>
              layout="fit"
              label={PDF_SEND}
              options={[{ value: 'off', label: '끔' }, ...choices(PDF_KEEP_WORDS)]}
              value={pdf?.keep ?? 'off'}
              onChange={pick}
            />
            {pdf?.keep === 'recent' && <NumberInput label={PROFILE_ROWS.recent} unit="%" value={draft} invalid={recent === null} onChange={typeRecent} />}
          </>
        }
      />
    );
  }

  const stopRow = (
    <SettingRow
      key="stop"
      label={PROFILE_ROWS.stop}
      help="이 문구가 나오면 그 자리에서 응답 생성을 멈춰요"
      changed={shown.stop !== undefined}
      note={noteFor('stop')}
      control={<PhraseField exact label={PROFILE_ROWS.stop} phrases={shown.stop ?? []} onChange={(next) => set({ stop: next.length ? next : undefined })} />}
    />
  );

  const systemRow = (
    <SettingRow
      key="system"
      label={PROFILE_ROWS.system}
      help="시스템 메시지를 지원하지 않는 모델에는 사용자 메시지로 바꿔서 보내요"
      changed={shown.systemAsUser !== undefined}
      control={
        <ChoiceGroup
          layout="fit"
          label={PROFILE_ROWS.system}
          options={[
            { value: 'as-is', label: '시스템 메시지로 전송' },
            { value: 'user', label: '사용자 메시지로 전송' },
          ]}
          value={shown.systemAsUser ? 'user' : 'as-is'}
          onChange={(value) => set({ systemAsUser: value === 'user' ? true : undefined })}
        />
      }
    />
  );

  const streamingRow = (
    <SettingRow
      key="streaming"
      label={PROFILE_ROWS.streaming}
      help="프록시 서버에서 응답을 중간에 끊어 버린다면 이 설정을 꺼 주세요"
      changed={shown.streaming !== undefined}
      control={<Switch label={PROFILE_ROWS.streaming} checked={shown.streaming !== false} onChange={(on) => set({ streaming: on ? undefined : false })} />}
    />
  );

  const extraRow = (
    <SettingRow
      key="extra"
      label={EXTRA_LABEL}
      help="API 요청 본문에 추가로 포함할 파라미터예요. 한 줄에 키=값 형식으로 입력하거나 JSON 객체 하나로 작성해요. 줄 단위로 입력할 때 JSON 값은 앞에 json::을 붙이고, 값을 {{none}}으로 지정하면 해당 항목을 요청에서 제외해요. 모델이 지원하지 않는 파라미터를 넣으면 요청이 실패할 수 있어요."
      wide
      changed={shown.extra !== undefined}
      error={extraError(shown.extra)}
      control={<TextField label={EXTRA_LABEL} showLabel={false} kind="key" lines={4} placeholder={'키=값 또는 {"키": 값}'} value={shown.extra ?? ''} onChange={(text) => change({ extra: text.trim() ? text : undefined })} />}
    />
  );

  const detailSet =
    DETAIL.filter((field) => shown[field] !== undefined).length + [shown.stop, shown.verbosity, shown.serviceTier, shown.systemAsUser, shown.streaming === false, shown.retries !== undefined, shown.extra].filter(Boolean).length;
  const rows = (
    <>
      <Section title={PROFILE_ROWS.frequent}>
        <SettingGroup label={PROFILE_ROWS.frequent}>
          {MAIN.map(numberRow)}
          {reasoningRow()}
          {summaryRow}
          {cacheRow}
          {discountRow}
          {pdfRow()}
        </SettingGroup>
      </Section>
      <DetailFold set={detailSet}>
        {DETAIL.map(numberRow)}
        {stopRow}
        {choiceRow('verbosity', VERBOSITY_LABEL, "'간단히'를 선택하면 응답을 더 간결하게 작성해요", VERBOSITY, VERBOSITY_WORDS, shown.verbosity, (verbosity) => ({ verbosity }))}
        {choiceRow('serviceTier', SERVICE_TIER_LABEL, "'자동'으로 설정하면 Anthropic 계정에 우선 처리 용량이 남아 있을 때 그 용량부터 먼저 써요", SERVICE_TIERS, SERVICE_TIER_WORDS, shown.serviceTier, (serviceTier) => ({ serviceTier }))}
        {systemRow}
        {streamingRow}
        <RetriesRow value={shown.retries} follows={retries === undefined ? '연결 설정' : followsRetries('connection', retries)} onChange={(value) => change({ retries: value })} />
        {extraRow}
      </DetailFold>
    </>
  );
  // Every value unset in one save; answers what was set, for an undo, or null when the save failed.
  async function clear(): Promise<ModelSettings | null> {
    const previous = shown;
    const cleared: ModelSettings = {};
    for (const key of Object.keys(shown) as (keyof ModelSettings)[]) cleared[key] = undefined;
    setDrafts({});
    return (await save(cleared)) ? previous : null;
  }
  return { status, name, rename, flush, clear, removing, shown, users, rows, numberRow };
}
