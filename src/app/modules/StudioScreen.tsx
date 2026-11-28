import { ArrowUp, Link2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ModelRef } from '../../connectors/assignment';
import { entryName } from '../../connectors/types';
import { cacheDiff, changedLines } from '../../engine/cache-diff';
import { toolSource } from '../../engine/import/tool';
import type { Stored } from '../../model/kinds';
import type { DraftAsk, ToolDraft, ToolIdentity } from '../../model/tool';
import type { ObjectStore } from '../../runtime/store/store';
import { routeOf, sharedModel } from '../../runtime/models/assignment';
import { writeWhole } from '../../runtime/export/export-file';
import { addDraftAsk, applyPreview, deleteDraft, draftState, restoreDraft, saveDraft, type DraftFile } from '../../runtime/tools/drafts';
import { askPlugin, type PluginAsked, type TestRun } from '../../runtime/tools/plugin-writer';
import { ACTS } from '../common/acts';
import { jsLanguage } from '../common/code/javascript';
import { fileNamed } from '../common/download';
import { describeAskFailure } from '../common/failure';
import { describeImportFailure } from '../common/importFailure';
import { ModelMenu } from '../common/ModelMenu';
import { FileExport } from '../common/FileExport';
import { cost } from '../common/receipt';
import { useAutosave } from '../common/useAutosave';
import { SAVE_FAILED, SHARE, STOP, TOOL, TOOL_FACTS, toolVersion, GENERATING, TRIAL } from '../common/words';
import { UseTags } from '../common/UseTags';
import { useChats, useConnections, useSession, useStore } from '../session';
import { backBar, navigate } from '../shell/router';
import type { Back } from '../shell/routes';
import { useRemoval } from '../common/useRemoval';
import { useToast } from '../toast';
import { Button, Callout, CodeField, CommentBox, Empty, Exchange, Facts, MenuItem, NavBar, Row, Screen, Section, Stack, TextDiff, TextField, type CodeAside } from '../ui';
import { ApplyDialog } from './ApplyDialog';
import { draftTitle, lineRange, SEE_IN_CODE } from './studio';
import { askHint, useAskEstimate } from './useAskEstimate';
import { TestPane, TestRuns, testRunner, type TestSetup } from './StudioTest';
import { useSendKeys } from '../shortcuts';
import { OPENS } from './PluginExport';

function askFoot(store: ObjectStore, ask: Pick<DraftAsk, 'model' | 'cost'>): string {
  const route = routeOf(store, ask.model);
  return ['kind' in route ? ask.model.model : entryName(route.model), ask.cost && cost(ask.cost)].filter(Boolean).join(' · ');
}

export function StudioScreen({ stored, back }: { stored: Stored<'tooldraft'>; back: Back }) {
  const store = useStore();
  const removal = useRemoval();
  const { id, value } = stored;
  const autosave = useAutosave<DraftFile>(`tooldraft:${id}`, (patch) => saveDraft(store, id, patch));
  const draft: ToolDraft = { ...value, identity: autosave.unsaved.identity ?? value.identity, body: autosave.unsaved.body ?? value.body };
  const title = draftTitle(draft.identity);
  const language = useMemo(() => jsLanguage(), []);
  const [applying, setApplying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [fix, setFix] = useState<Fix | null>(null);
  const [setup, setSetup] = useState<TestSetup>({ chat: null, calling: false, model: null });
  // 게시 sends the installed file, so only a draft that is what is installed offers it.
  const published = draftState(draft) === 'applied' ? draft.module : null;

  const remove = () =>
    removal({ name: () => title, noun: '초안', task: () => deleteDraft(store, id), queue: autosave.remove, restore: () => restoreDraft(store, id, draft), then: () => navigate({ kind: 'plugins' }) });

  const asides: CodeAside[] = [
    { label: 'AI', body: () => <AiPane id={id} draft={draft} flush={autosave.flush} fix={fix} setup={setup} /> },
    {
      label: TRIAL.name,
      body: (reveal, show) => (
        <TestPane
          draft={draft}
          setup={setup}
          onSetup={setSetup}
          editor={{
            reveal,
            onFix: (ask) => {
              setFix({ ask, at: Date.now() });
              show('AI');
            },
          }}
        />
      ),
    },
    { label: '정보', body: (reveal) => <InfoPane draft={draft} onIdentity={(identity) => autosave.change({ identity })} reveal={reveal} /> },
  ];
  return (
    <Screen
      width="page"
      fill
      top={
        <NavBar
          title={title}
          description={draft.identity.version ? toolVersion(draft.identity.version) : undefined}
          status={autosave.words}
          {...backBar(back)}
          actions={
            <Button
              variant="primary"
              onClick={() =>
                void autosave.flush().then((flushed) => flushed && setApplying(true))
              }
            >
              적용
            </Button>
          }
          menu={{
            of: '초안',
            items: (
              <>
                {published && <MenuItem icon={Link2} label={SHARE.publish} onClick={() => navigate({ kind: 'plugin-publish', id: published })} />}
                <MenuItem icon={ACTS.export.icon} label={ACTS.export.label} onClick={() => setExporting(true)} />
                <MenuItem icon={ACTS.remove.icon} label={`초안 ${ACTS.remove.label}`} tone="warn" onClick={() => void remove()} />
              </>
            ),
          }}
        />
      }
    >
      <CodeField label="코드" value={draft.body} onChange={(body: string) => autosave.change({ body })} language={language} area={() => {}} asides={asides} />
      {applying && <ApplyDialog id={id} draft={draft} onClose={() => setApplying(false)} />}
      {exporting && <DraftExport name={title} text={toolSource(draft.identity, draft.body)} onClose={() => setExporting(false)} />}
    </Screen>
  );
}

// An answer waits here until kept or dropped; either way the ask joins the draft's list, its change only when kept.
type Pending = { ask: string; before: string; asked: Extract<PluginAsked, { ok: true }> };
// AI로 수정 from 테스트: sent as an ask at once, or left in the box while another ask is running or waits to be kept.
type Fix = { ask: string; at: number };
// The asks a new one is sent after, as the conversation so far.
const EARLIER = 5;
type Run = { kind: 'idle' } | { kind: 'running'; ask: string; length: number; runs: TestRun[] } | { kind: 'failed'; ask: string; message: string; runs: TestRun[] } | { kind: 'answered'; pending: Pending };

function AiPane({ id, draft, flush, fix, setup }: { id: string; draft: ToolDraft; flush: () => Promise<boolean>; fix: Fix | null; setup: TestSetup }) {
  const session = useSession();
  const { store } = session;
  useConnections();
  const chats = useChats();
  const toast = useToast();
  const [ask, setAsk] = useState('');
  const [run, setRun] = useState<Run>({ kind: 'idle' });
  const [picked, setPicked] = useState<ModelRef | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const running = run.kind === 'running';
  const sendKeys = useSendKeys();
  const estimate = useAskEstimate(session, ask.trim() ? { body: draft.body, ask, model: picked, earlier: draft.asks.slice(-EARLIER) } : null);

  const pending = run.kind === 'answered' ? run.pending : null;
  // Only a new fix acts; a later change of the run or the answer leaves it be.
  useEffect(() => {
    if (!fix) return;
    if (running || pending) setAsk(fix.ask);
    else void send(fix.ask);
  }, [fix]);

  async function send(asked: string) {
    if (!(await flush())) return;
    const before = draft.body;
    const controller = new AbortController();
    abort.current = controller;
    setAsk('');
    const runs: TestRun[] = [];
    let length = 0;
    const show = () => setRun({ kind: 'running', ask: asked, length, runs: [...runs] });
    show();
    const runner = testRunner(session, draft, setup.chat ?? chats[0]?.id ?? null, setup);
    const answer = await askPlugin(session, { body: before, ask: asked, model: picked, earlier: draft.asks.slice(-EARLIER) }, controller.signal, (live) => { length = live.length; show(); }, runner, (run) => { runs.push(run); show(); });
    abort.current = null;
    if (!answer.ok) {
      if (answer.failure.kind === 'stopped') {
        setAsk(asked);
        return setRun({ kind: 'idle' });
      }
      return setRun({ kind: 'failed', ask: asked, message: describeAskFailure(answer.failure), runs });
    }
    if (!answer.answer.ok) {
      const kept = await addDraftAsk(store, id, { ask: asked, note: answer.answer.note, model: answer.model, cost: answer.cost, at: Date.now() }, null);
      if (!kept.ok) toast.failed(kept, SAVE_FAILED);
      return setRun({ kind: 'idle' });
    }
    setRun({ kind: 'answered', pending: { ask: asked, before, asked: answer } });
  }

  async function settle({ ask: asked, asked: { answer, model, cost: spent } }: Pending, keep: boolean) {
    if (!answer.ok) return;
    const kept = await addDraftAsk(store, id, { ask: asked, note: answer.note, model, cost: spent, at: Date.now() }, keep ? answer.body : null);
    if (!kept.ok) return toast.failed(kept, SAVE_FAILED);
    setRun({ kind: 'idle' });
  }

  const hint = askHint(running ? run.length : null, estimate);
  return (
    <Stack gap="group">
      {draft.asks.length === 0 && !pending && run.kind === 'idle' && <Empty>{`바꾸고 싶은 점을 적으면 AI가 ${TOOL} 코드를 수정해요.`}</Empty>}
      {draft.asks.map((each) => (
        <Exchange key={each.at} ask={each.ask} answer={each.note} foot={askFoot(store, each)} />
      ))}
      {run.kind === 'running' && (
        <Exchange ask={run.ask} answer={GENERATING}>
          <TestRuns runs={run.runs} />
        </Exchange>
      )}
      {run.kind === 'failed' && (
        <Exchange ask={run.ask}>
          <TestRuns runs={run.runs} />
          <Callout tone="warn">{run.message}</Callout>
        </Exchange>
      )}
      {pending && pending.asked.answer.ok && (
        <Exchange ask={pending.ask} answer={pending.asked.answer.note} foot={askFoot(store, pending.asked)}>
          <TestRuns runs={pending.asked.runs} />
          <PendingChange pending={pending} current={draft.body} onSettle={(keep) => void settle(pending, keep)} />
        </Exchange>
      )}
      <CommentBox
        label="수정할 내용"
        send={{ keys: sendKeys, run: running || !ask.trim() || pending !== null ? null : () => void send(ask.trim()) }}
        value={ask}
        onChange={setAsk}
        placeholder="수정할 내용을 입력해 주세요"
        hint={hint}
        actions={
          <>
            <ModelMenu route={sharedModel(store, 'main', picked)} onPick={setPicked} />
            {running ? (
              <Button variant="secondary" onClick={() => abort.current?.abort()}>{STOP}</Button>
            ) : (
              <Button variant="primary" icon={ArrowUp} disabled={!ask.trim() || pending !== null} onClick={() => void send(ask.trim())}>보내기</Button>
            )}
          </>
        }
      />
    </Stack>
  );
}

function PendingChange({ pending, current, onSettle }: { pending: Pending; current: string; onSettle: (keep: boolean) => void }) {
  const { answer } = pending.asked;
  const runs = useMemo(() => (answer.ok ? cacheDiff(pending.before, answer.body).runs : []), [answer, pending.before]);
  if (!answer.ok) return null;
  const lines = changedLines(runs);
  return (
    <Stack gap="related">
      <Row kind="spread">
        <span>{lines ? (lines.from === lines.to ? `${lines.from}번째 줄 변경` : `${lines.from}–${lines.to}번째 줄 변경`) : '바뀐 곳 없음'}</span>
        <Row kind="actions">
          <Button variant="ghost" size="sm" onClick={() => onSettle(false)}>버리기</Button>
          <Button variant="primary" size="sm" onClick={() => onSettle(true)}>반영</Button>
        </Row>
      </Row>
      {current !== pending.before && <Callout tone="warn">응답을 받는 동안 코드를 수정했어요. 반영하면 그사이 바꾼 내용은 사라져요.</Callout>}
      <TextDiff runs={runs} label="AI가 바꾼 코드" />
    </Stack>
  );
}

function InfoPane({ draft, onIdentity, reveal }: { draft: ToolDraft; onIdentity: (identity: ToolIdentity) => void; reveal: (at: [number, number]) => void }) {
  const store = useStore();
  const preview = applyPreview(store, draft);
  const { identity } = draft;
  const none = '없음';
  return (
    <Stack gap="group">
      <Stack gap="related">
        <TextField label={TOOL_FACTS.name} value={identity.displayName} onChange={(displayName) => onIdentity({ ...identity, displayName })} />
        <TextField label="설명" value={identity.description} onChange={(description) => onIdentity({ ...identity, description })} />
        <TextField label={TOOL_FACTS.version} value={identity.version} onChange={(version) => onIdentity({ ...identity, version })} help="바꾸지 않으면 적용할 때마다 자동으로 올라가요." />
        <Facts items={[{ label: TOOL_FACTS.author, value: identity.author }]} />
      </Stack>
      {preview.ok ? (
        <>
          <Section title={TOOL_FACTS.uses} level={3}>
            {preview.manifest.uses.length > 0 ? <UseTags uses={preview.manifest.uses} /> : <Empty>{none}</Empty>}
          </Section>
          <Section title="설정" level={3} note={preview.manifest.settings.length > 0 ? `${preview.manifest.settings.length}개` : undefined}>
            {preview.manifest.settings.length > 0 ? <Facts items={preview.manifest.settings.map((field) => ({ label: field.label, value: field.type }))} /> : <Empty>{none}</Empty>}
          </Section>
          <Section title="메뉴·버튼" level={3}>
            <Facts
              items={[
                { label: '메뉴(⋯)', value: preview.manifest.menu.map((item) => item.label).join(', ') || none },
                { label: '메시지 버튼', value: (preview.manifest.actions ?? []).map((item) => item.label).join(', ') || none },
                { label: '입력창 버튼', value: preview.manifest.composer?.label ?? none },
                { label: '입력창 버튼 항목', value: (preview.manifest.inputs ?? []).map((item) => item.label).join(', ') || none },
                { label: '모델 도구', value: (preview.manifest.functions ?? []).map((item) => item.name).join(', ') || none },
                { label: '전용 화면', value: preview.manifest.page?.label ?? none },
              ]}
            />
          </Section>
        </>
      ) : (
        <Callout tone="warn" action={{ label: SEE_IN_CODE, onClick: () => reveal(lineRange(draft.body, draft.body.split('\n').findIndex((each) => each.trim() === preview.failure.line) + 1)) }}>
          {describeImportFailure(preview.failure)}
        </Callout>
      )}
    </Stack>
  );
}

function DraftExport({ name, text, onClose }: { name: string; text: string; onClose: () => void }) {
  const file = fileNamed(name, TOOL, 'js');
  return (
    <FileExport
      format={`헤이젤 ${TOOL}`}
      file={file}
      help={OPENS.hazelle}
      blocked={null}
      write={(output) => writeWhole(output, new TextEncoder().encode(text))}
      done={() => ({ message: `'${name}' 초안을 내보냈어요.` })}
      onClose={onClose}
    />
  );
}
