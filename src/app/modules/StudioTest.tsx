import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ModelRef } from '../../connectors/assignment';
import { sumCosts } from '../../connectors/pricing';
import { sharedModel } from '../../runtime/models/assignment';
import { splitTool } from '../../engine/import/tool';
import { live } from '../../model/library';
import { chatNow } from '../../runtime/chat/chat-context';
import { blocked, forecastSend } from '../../runtime/chat/turn-context';
import { sentOf, toolRequest } from '../../runtime/scripts/request';
import type { ChatScope } from '../../engine/render';
import type { ToolTrial } from '../../runtime/scripts/preview';
import type { Session } from '../../runtime/session';
import { bodyLine, draftTrial, type DraftFile } from '../../runtime/tools/drafts';
import { ToolFailure, type TrialCalls, type TrialWrite } from '../../runtime/tools/frame-state';
import { trialReport, type PluginRunner, type TestMessage, type TestMoment, type TestRun, type TestStep } from '../../runtime/tools/plugin-writer';
import { errorMessage } from '../../error-message';
import { describeTurnFailure } from '../common/failure';
import { describeImportFailure } from '../common/importFailure';
import { ModelMenu } from '../common/ModelMenu';
import { cost, seconds } from '../common/receipt';
import { trialFacts } from '../common/code/Trial';
import { MODULE_MODELS, TRIAL, OUTGOING } from '../common/words';
import { useShown } from '../common/useLoaded';
import { useChats, useSession } from '../session';
import { Button, Callout, ChoiceGroup, CodeBlock, Disclosure, Empty, Facts, Row, Section, SettingRow, Stack, StepList, Switch, Text, TextField } from '../ui';
import { fixAsk, lineRange, SEE_IN_CODE, TEST_REQUEST, testEvent, testPicks, type TestPick } from './studio';

const REFUSED: Record<Extract<TrialWrite, { kind: 'refused' }>['call'], string> = { 'assets.save': '파일 저장', 'chat.picture': '이미지 넣기', 'chat.send': '메시지 보내기', 'chat.card.edit': '캐릭터 카드 수정', 'chat.portraits.edit': '삽화 프로필 수정', 'module.save': '모듈 만들기', 'module.always': '모듈 항상 켜기' };

// What 테스트 holds across its runs and the AI's: the chat, and the answer for the plugin's model calls, on the 보조 모델
// unless another is picked. chat null: the latest.
export type TestSetup = { chat: string | null; calling: boolean; model: ModelRef | null };

// code: the failure is the file's own, thrown or failed to load, so the AI can be asked to fix it. line: the body's.
// log: what it asked of the app before it failed, absent when it never ran.
type Tested = ToolTrial | null | { failed: string; line: number | null; code: boolean; log?: TrialCalls };

// The draft run on a chat for its moments in order, as ScriptPreview.tool runs them, after the made-up messages: nothing is
// saved. One result per moment run, ending at the first failure.
async function runTest(session: Session, draft: DraftFile, chat: string, moments: TestMoment[], messages: TestMessage[], setup: TestSetup, signal: AbortSignal): Promise<Tested[]> {
  const read = draftTrial(session.store, draft);
  if (!read.ok) return [{ failed: describeImportFailure(read.failure), line: null, code: true }];
  const failed = (error: unknown, log?: TrialCalls): Tested => {
    const code = error instanceof ToolFailure;
    return { failed: errorMessage(error), line: code && error.line !== null ? bodyLine(draft, error.line) : null, code, log };
  };
  try {
    const scope = await chatNow(session, chat, signal);
    if (!scope) return [{ failed: TRIAL.noChat, line: null, code: false }];
    // The request the chat would send next, as it stands before the run, built while the chat is held open.
    let request: Hazelle.RequestMessage[] | null = null;
    if (moments.some(({ moment }) => TEST_REQUEST.has(moment))) {
      const held = await session.store.withChats([chat], async () => ({ ok: true as const, data: await forecastSend(session, chat, { kind: 'answer' }, signal, 'view') }), { signal, summarize: false });
      const sending = held.ok ? held.data : null;
      const stored = live(session.store.get('chat', chat));
      const refused = sending ? ('kind' in sending ? sending : null) : stored && blocked(session, stored.value);
      if (refused) return [{ failed: describeTurnFailure(refused), line: null, code: false }];
      if (!sending || 'kind' in sending) return [{ failed: '이 채팅의 다음 요청을 만들지 못했어요.', line: null, code: false }];
      request = toolRequest(sentOf(sending.prompt));
    }
    const events = moments.map(({ moment, text }) => (at: ChatScope) => testEvent(moment, at, text, read.trial.tool.manifest, request));
    const tried = await session.scriptPreview.tool(chat, scope, read.trial, messages, events, setup.calling ? { model: setup.model } : null, signal);
    const missing = ({ moment }: TestMoment) => (moment.startsWith('tool:') ? '인자가 JSON 객체가 아니에요.' : '이 채팅에는 테스트할 메시지가 없어요.');
    return tried.map((each, at) => (each === 'unheard' ? null : each === 'no-event' ? { failed: missing(moments[at]!), line: null, code: false } : 'error' in each ? failed(each.error, each.log) : each));
  } catch (error) {
    return [failed(error)];
  }
}

// 테스트 as the AI's run_test: on the code it wrote, under the draft's identity, on the chat 테스트 holds. A first draft's
// code may begin with its identity lines, which the draft's own stand in for.
export function testRunner(session: Session, draft: DraftFile, chat: string | null, setup: TestSetup): PluginRunner | null {
  if (!draftTrial(session.store, draft).ok || chat === null) return null;
  return {
    async run(sent, moments, messages, signal) {
      const split = splitTool(sent);
      const code = split.found.length > 0 ? split.body : sent;
      const tried = { ...draft, body: code };
      const known = draftTrial(session.store, tried);
      const picks = known.ok ? testPicks(known.trial.tool.manifest) : [];
      const pickOf = (moment: string) => picks.find((each) => each.value === moment);
      const missing = known.ok && moments.find(({ moment }) => !pickOf(moment));
      if (missing) return [{ moment: missing.moment, ended: { failed: '이 코드에 없는 실행 시점이에요.', line: null }, report: `Not run: ${missing.moment} is not a moment of this file.` }];
      const ran = await runTest(session, tried, chat, moments, messages, setup, signal);
      return ran.map((result, at) => {
        const { moment } = moments[at]!;
        const label = pickOf(moment)?.label ?? moment;
        if (result === null) return { moment: label, ended: 'unheard', report: `Nothing ran: the file has no handler for the ${moment.split(':')[0]} event.` };
        if ('failed' in result) {
          const line = result.line === null ? undefined : code.split('\n')[result.line - 1];
          return { moment: label, ended: { failed: result.failed, line: result.line }, report: [`Error: ${result.failed}`, line !== undefined && `Line ${result.line}: ${line.trim()}`].filter(Boolean).join('\n') };
        }
        return { moment: label, ended: 'passed', report: trialReport(result) };
      });
    },
  };
}

// The AI's test runs for one ask: what it said before each, the messages it made up, each moment and how it ended.
export function TestRuns({ runs }: { runs: TestRun[] }) {
  if (!runs.length) return null;
  const ended = ({ ended: how }: TestStep) => (how === 'passed' ? '통과' : how === 'unheard' ? '핸들러 없음' : `오류: ${how.failed}${how.line === null ? '' : ` (${how.line}번째 줄)`}`);
  const number = (run: number, steps: TestStep[], at: number) => (steps.length > 1 ? `${run + 1}-${at + 1}` : `${run + 1}`);
  return (
    <Stack gap="related">
      {runs.map(({ said, added, steps }, run) => (
        <Fragment key={run}>
          {said && <Text variant="note">{said}</Text>}
          {added > 0 && <Text variant="note">{`가상 메시지 ${added}개를 채팅 끝에 붙여서 테스트했어요.`}</Text>}
          <Facts items={steps.map((step, at) => ({ label: `테스트 ${number(run, steps, at)} · ${step.moment}`, value: ended(step) }))} />
        </Fragment>
      ))}
    </Stack>
  );
}

type Ran = { body: string; pick: TestPick; result: Tested };

// The code beside the pane: where a failure's line is shown, and the AI asked to fix it.
type TestEditor = { reveal: (at: [number, number]) => void; onFix: (ask: string) => void };

// editor: absent where the file is only run, an installed plugin's (PluginTestScreen).
export function TestPane({ draft, setup, onSetup, editor }: { draft: DraftFile; setup: TestSetup; onSetup: (setup: TestSetup) => void; editor?: TestEditor }) {
  const session = useSession();
  const chats = useChats();
  const read = useMemo(() => draftTrial(session.store, draft), [session.store, draft.identity, draft.body]);
  const picks = read.ok ? testPicks(read.trial.tool.manifest) : [];
  const [pick, setPick] = useState('reply');
  const [text, setText] = useState('');
  const [ran, setRan] = useState<Ran | 'running' | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const chosen = chats.find((each) => each.id === setup.chat) ?? chats[0];
  const picked = picks.find((each) => each.value === pick) ?? picks[0];
  if (!read.ok) return <Text variant="note">헤더에 오류가 있어서 테스트할 수 없어요. 정보 탭에서 확인해 주세요.</Text>;
  if (!chosen || !picked) return <Empty>테스트하려면 먼저 채팅을 시작해 주세요.</Empty>;

  async function run(on: string, pick: TestPick) {
    running.current?.abort();
    const stop = (running.current = new AbortController());
    const body = draft.body;
    setRan('running');
    const [result = null] = await runTest(session, draft, on, [{ moment: pick.value, text }], [], setup, stop.signal);
    if (!stop.signal.aborted) setRan({ body, pick, result });
  }

  return (
    <Stack gap="related">
      <SettingRow label={TRIAL.chat} control={<ChoiceGroup label={TRIAL.chat} layout="fit" options={chats.map(({ id, title }) => ({ value: id, label: title }))} value={chosen.id} onChange={(chat) => onSetup({ ...setup, chat })} />} />
      <SettingRow label={TRIAL.when} help={TRIAL.whenHelp} control={<ChoiceGroup label={TRIAL.when} layout="fit" options={picks.map(({ value, label, sub }) => ({ value, label, description: sub }))} value={picked.value} onChange={setPick} />} />
      {picked.text && <TextField label={picked.value === 'sending' ? OUTGOING : picked.sub === 'tool' ? '인자(JSON)' : '입력창 내용'} value={text} onChange={setText} />}
      {read.trial.tool.manifest.uses.includes('model') && (
        <>
          <SettingRow label={MODULE_MODELS} help="플러그인의 모델 호출은 모두 선택한 모델로 보내요. 기본값은 보조 모델이에요." control={<Switch label={MODULE_MODELS} checked={setup.calling} onChange={(calling) => onSetup({ ...setup, calling })} />} />
          {setup.calling && <SettingRow label="모델" control={<ModelMenu route={sharedModel(session.store, 'aux', setup.model)} onPick={(model) => onSetup({ ...setup, model })} />} />}
        </>
      )}
      <Text variant="note">{setup.calling ? '채팅과 저장소는 바뀌지 않아요. 모델은 실제로 호출해서 비용이 들어요.' : '채팅과 저장소는 바뀌지 않고, 모델 호출과 네트워크 요청은 하지 않아요.'}</Text>
      <Button disabled={ran === 'running'} onClick={() => void run(chosen.id, picked)}>
        {ran === 'running' ? TRIAL.running : TRIAL.run}
      </Button>
      {ran !== null && ran !== 'running' && (
        <TestResult
          ran={ran}
          stale={ran.body !== draft.body}
          fix={editor && { onLine: (line) => editor.reveal(lineRange(draft.body, line)), onFix: (failed, line) => editor.onFix(fixAsk(failed, ran.pick.label, ran.body, line)) }}
        />
      )}
    </Stack>
  );
}

type ResultProps = { ran: Ran; stale: boolean; fix?: { onLine: (line: number) => void; onFix: (failed: string, line: number | null) => void } };

function TestResult({ ran: { pick, result }, stale, fix }: ResultProps) {
  if (result === null) return <Text variant="note">{`이 코드에는 '${pick.sub.split(' ')[0]!}' 핸들러가 없어요.`}</Text>;
  if ('failed' in result) {
    const { failed, line, code, log } = result;
    return (
      <Stack gap="related">
        <Callout tone="warn">{failed}</Callout>
        {fix && !stale && (code || line !== null) && (
          <Row kind="actions">
            {line !== null && <Button variant="secondary" size="sm" onClick={() => fix.onLine(line)}>{SEE_IN_CODE}</Button>}
            {code && <Button variant="primary" size="sm" onClick={() => fix.onFix(failed, line)}>AI로 수정</Button>}
          </Row>
        )}
        {log && <CallLog log={log} />}
      </Stack>
    );
  }
  const { outcome, writes, called, log, took } = result;
  const answer = answerText(outcome.value);
  const listed = (label: string, items: string[]) => (items.length ? [{ label, value: items.join(' · ') }] : []);
  const count = (label: string, length: number) => (length ? [{ label, value: `${length}개` }] : []);
  const total = sumCosts(called);
  const kept = (kind: 'storage' | 'setting') => writes.flatMap((write) => (write.kind === kind ? [write.key] : []));
  const facts = trialFacts(result, [
    ...count('채팅 상태', outcome.writes.length),
    ...count('채팅 데이터', outcome.tool?.data.length ?? 0),
    ...listed('배지', (outcome.tool?.badges ?? []).flatMap(({ text }) => (text === null ? [] : [text]))),
    ...listed('저장소', kept('storage')),
    ...listed('설정', kept('setting')),
    ...(called.length ? [{ label: MODULE_MODELS, value: [`${called.length}번`, total && cost(total)].filter(Boolean).join(' · ') }] : []),
    ...listed('생략된 동작', writes.flatMap((write) => (write.kind === 'refused' ? [REFUSED[write.call]] : []))),
  ]);
  return (
    <Stack gap="related">
      {stale && <Text variant="note">{TRIAL.stale}</Text>}
      <Callout tone="success">{`오류 없이 끝났어요 · ${seconds(took)}`}</Callout>
      {answer.map(({ label, text, folded }) => (folded ? (
        <Disclosure key={label} label={label}>
          <CodeBlock variant="prose">{text}</CodeBlock>
        </Disclosure>
      ) : (
        <Fragment key={label}>
          <Text variant="note">{label}</Text>
          <CodeBlock variant="prose">{text}</CodeBlock>
        </Fragment>
      )))}
      {facts.length > 0 && <Facts items={facts} />}
      {answer.length === 0 && facts.length === 0 && <Text variant="note">{TRIAL.unchanged}</Text>}
      <CallLog log={log} />
    </Stack>
  );
}

const CALL_ROWS = 20;

// What the run asked of the app, in order, each with its answer. What a handler only stages (a message edit, a badge,
// chat state) is no call: the run's outcome holds it.
function CallLog({ log: { made, omitted } }: { log: TrialCalls }) {
  const shown = useShown(made, CALL_ROWS);
  if (!made.length) return null;
  return (
    <Section title="호출 기록" level={3} note={`${made.length + omitted}번`} help="플러그인이 실행 중에 앱에 요청한 것과 받은 답이에요. 메시지 수정이나 배지처럼 끝날 때 한꺼번에 반영되는 것은 여기에 기록되지 않아요.">
      <StepList
        label="호출 기록"
        steps={shown.rows.map(({ method, args, gave, failed }) => ({ source: `${method}(${args})`, result: gave ?? '', depth: 0, ...(gave === null && { note: '답을 받기 전에 실행이 끝났어요.' }), ...(failed && { tone: 'warn' as const }) }))}
      />
      {shown.more}
      {!shown.more && omitted > 0 && <Text variant="note">{`이후 ${omitted}번은 기록하지 않았어요.`}</Text>}
    </Section>
  );
}

// What the run answered: a prompt's slot texts, the text a sending, replying or input answer puts in place, or the
// list a requesting, calling or showing answer does, folded since a request is long.
function answerText(value: unknown): { label: string; text: string; folded?: true }[] {
  if (typeof value === 'string') return value ? [{ label: '반환값', text: value }] : [];
  if (Array.isArray(value)) {
    const texts = (value as (string | Hazelle.RequestMessage)[]).map((each) => (typeof each === 'string' ? each : `[${each.role}]\n${each.content}`));
    return [{ label: `반환값 · ${value.length}개`, text: texts.join('\n\n'), folded: true }];
  }
  if (value === null || typeof value !== 'object') return [];
  const { tool, memory } = value as Exclude<Hazelle.PromptAnswer, string | null>;
  return [...(tool ? [{ label: '플러그인 블록', text: tool }] : []), ...(memory ? [{ label: '장기 기억 블록', text: memory.text }] : [])];
}
