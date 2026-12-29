import { useMemo, useState } from 'react';
import { factKey, isChapter, type Carry } from '../../engine/memory';
import { emptyMemory } from '../../model/memory';
import type { ApiFailure } from '../../runtime/api';
import { carrySends, carryStart } from '../../runtime/tasks/memory-view';
import { ACTS } from '../common/acts';
import { describeFailure } from '../common/failure';
import { tokens } from '../common/receipt';
import { useLoad } from '../common/useLoaded';
import { CHAPTER, FEATURE_NAMES, MEMORY_NOW, MEMORY_SO_FAR, OPEN_THREADS } from '../common/words';
import { useChatMemory, useSession } from '../session';
import { Button, Callout, Checkbox, CheckGroup, Dialog, Empty, Gauge, Section, Stack, type CheckRow } from '../ui';
import { useChatEdits } from './ChatEdits';
import { memoryRows, recordScene, recordTitle, STALE, statusWord } from './memory';

const NO_MEMORY = emptyMemory();
const ALWAYS = '항상 보냄';
const UNREAD = '보낼 기억 분량을 계산하지 못했어요.';

// 이어가기 (design §6.2, Carried on): what of this chat's memory a new chat starts from, and whether the messages no
// record holds yet go with it. A stale record starts unticked: carried, nothing could tell it from its messages again.
export function ChatCarry({ chat, onClose }: { chat: string; onClose: () => void }) {
  const session = useSession();
  const edits = useChatEdits();
  const memory = useChatMemory(chat) ?? NO_MEMORY;
  const [tail, setTail] = useState(true);
  const [changed, setChanged] = useState<ReadonlySet<string> | null>(null);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const start = useLoad((signal) => carryStart(session, chat, signal), [chat, memory], { describe: () => UNREAD, keep: true });
  const rows = useMemo(() => memoryRows(memory).filter(({ forgotten }) => !forgotten), [memory]);
  const stale = start.data?.stale;
  const off = useMemo(() => changed ?? new Set(rows.flatMap(({ id }) => (stale?.has(id) ? [`record:${id}`] : []))), [changed, rows, stale]);
  const picked = useMemo((): Carry => ({
    facts: new Set(memory.state.map(factKey).filter((key) => !off.has(`fact:${key}`))),
    threads: new Set(memory.threads.flatMap(({ id }) => (off.has(`thread:${id}`) ? [] : [id]))),
    records: new Set(rows.filter(({ id }) => !off.has(`record:${id}`)).flatMap((row) => (isChapter(row) ? row.records.map(({ id }) => id) : [row.id]))),
  }), [memory, rows, off]);
  const sends = useLoad((signal) => carrySends(session, chat, picked, signal), [chat, picked], { describe: () => UNREAD, keep: true, skip: !start.data || working });
  const checked = useMemo(() => {
    const all = [...memory.state.map((fact) => `fact:${factKey(fact)}`), ...memory.threads.map(({ id }) => `thread:${id}`), ...rows.map(({ id }) => `record:${id}`)];
    return new Set(all.filter((id) => !off.has(id)));
  }, [memory, rows, off]);

  const check = (ids: readonly string[], on: boolean) => {
    const next = new Set(off);
    for (const id of ids) {
      if (on) next.delete(id);
      else next.add(id);
    }
    setChanged(next);
  };
  async function carry() {
    setWorking(true);
    setFailure(null);
    const made = await edits.carry(chat, { picked, tail });
    setWorking(false);
    if (made.ok) onClose();
    else setFailure(made);
  }

  const facts: CheckRow[] = memory.state.map((fact) => ({ id: `fact:${factKey(fact)}`, label: `${fact.about} · ${fact.field}`, note: fact.value }));
  const threads: CheckRow[] = memory.threads.map(({ id, text }) => ({ id: `thread:${id}`, label: text }));
  const records: CheckRow[] = rows.map((row) => ({
    id: `record:${row.id}`,
    label: recordTitle(row),
    note: isChapter(row) ? `${CHAPTER} · 기록 ${row.records.length}개` : recordScene(row) || undefined,
    tag: stale?.has(row.id) ? STALE : sends.data?.records.get(row.id) === 'over' ? statusWord('over', undefined)[0] : undefined,
  }));
  const tailOf = start.data?.tail;
  const taking = checked.size > 0 || (tail && (tailOf?.messages ?? 0) > 0);
  const sent = sends.data?.tokens;

  return (
    <Dialog
      title={ACTS.carry.label}
      note={`${FEATURE_NAMES.memory}을 가져와 요금 없이 새 채팅을 만들어요.`}
      size="wide"
      onClose={working ? undefined : onClose}
      footer={sent && <Gauge label="새 채팅이 보낼 기억" share={sent.budget ? sent.used / sent.budget : undefined} tone={sent.used > sent.budget ? 'warn' : 'plain'} amount={`약 ${tokens(sent.used)}`} of={`/ ${tokens(sent.budget)} 토큰`} />}
      actions={
        <>
          <Button variant="secondary" disabled={working} onClick={onClose}>취소</Button>
          <Button icon={ACTS.carry.icon} busy={working} disabled={!taking} onClick={() => void carry()}>{ACTS.carry.label}</Button>
        </>
      }
    >
      <Stack gap="group">
        {failure && (
          <Callout tone="warn" action={{ label: ACTS.retry.label, onClick: () => void carry() }}>
            {`이어갈 채팅을 만들지 못했어요. ${describeFailure(failure)}`}
          </Callout>
        )}
        {start.failure}
        {tailOf && tailOf.messages > 0 && (
          <Stack gap="related">
            <Checkbox label="최근 대화도 가져가기" note={`메시지 ${tailOf.messages}개 · 약 ${tokens(tailOf.tokens)} 토큰 · 원문`} checked={tail} onChange={setTail} />
            {!tail && <Callout tone="warn">{`최근 메시지 ${tailOf.messages}개는 ${FEATURE_NAMES.memory}에 없어 새 채팅에 이어지지 않아요.`}</Callout>}
          </Stack>
        )}
        <Section level={3} title="가져갈 기억">
          {facts.length > 0 && <CheckGroup label={MEMORY_NOW} tag={ALWAYS} rows={facts} checked={checked} onCheck={check} />}
          {threads.length > 0 && <CheckGroup label={OPEN_THREADS} tag={ALWAYS} rows={threads} checked={checked} onCheck={check} />}
          {records.length > 0 && <CheckGroup label={MEMORY_SO_FAR} rows={records} checked={checked} onCheck={check} />}
          {facts.length + threads.length + records.length === 0 && <Empty variant="section">가져갈 기억이 없어요.</Empty>}
          {sends.failure}
        </Section>
      </Stack>
    </Dialog>
  );
}
