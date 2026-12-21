import { useState, type ReactNode } from 'react';
import type { Chat } from '../../model/chat';
import { defaultMemory, memorySetup } from '../../runtime/tasks/memory-read';
import { setChatMemory, withChatMemory } from '../../runtime/tasks/memory';
import { useCaptured, useStore } from '../session';
import { useToast } from '../toast';
import { useFreshChat } from './NewChat';
import { useAutosave } from './useAutosave';
import type { MemorySettings } from '../../model/memory';
import { DetailFold } from './DetailFold';
import { typedText } from './typed';
import { readCount } from './typedNumber';
import { AUTO_MEMORY, MODEL_ROLES, FEATURE_NAMES, MEMORY_BUDGET, SCOPE, resetTo, UNDO_FAILED } from './words';
import { Breakdown, Button, NumberInput, SettingGroup, SettingRow, Switch } from '../ui';

type Count = 'budget' | 'window' | 'batch';

// One name per part, for its row in the split and its setting; the settings keep the split's order, oldest first.
const COUNTS: Record<Count, { label: string; unit: string; help?: string }> = {
  budget: { label: MEMORY_BUDGET, unit: '토큰', help: `메시지를 보낼 때마다 최대 이만큼 넣어요. ${MODEL_ROLES.embed}로 찾은 기록은 이 한도와 별개로 최대 1/5까지 더 들어가요.` },
  batch: { label: '정리 대기 중인 대화', unit: '토큰', help: '오래된 대화가 이만큼 쌓이면 기록으로 정리해요.' },
  window: { label: '원문으로 보낼 최근 대화', unit: '토큰' },
};

const settingsOf = ({ on, budget, window, batch }: MemorySettings): MemorySettings => ({ on, budget, window, batch });

// Both the memory panel and the settings editors share the pending write and the reset.
export function useMemoryEditor(id: string | null, chat: Chat) {
  const store = useStore();
  const toast = useToast();
  const fresh = useFreshChat();
  const setup = useCaptured((store) => memorySetup(store, chat), [chat]);
  const [resets, setResets] = useState(0);
  const save = useAutosave<MemorySettings>(`chat-memory:${id ?? fresh?.id}`, (patch) => setChatMemory(store, id!, patch));
  function apply(change: Partial<MemorySettings> | null) {
    if (id === null) {
      const shared = defaultMemory(store);
      fresh?.change((current) => withChatMemory(current, shared, change));
    } else if (change === null) toast.settled(setChatMemory(store, id, null), UNDO_FAILED);
    else if (change.on !== undefined) void save.save(change);
    else save.change(change);
  }
  async function revert() {
    if (!(await save.flush())) return;
    apply(null);
    setResets((count) => count + 1);
  }
  const reset = setup.own && <Button variant="link" onClick={() => void revert()}>{resetTo(SCOPE.default)}</Button>;
  const fields = <MemoryFields key={resets} value={{ ...settingsOf(setup), ...save.unsaved }} onChange={apply} />;
  return { own: setup.own, reset, fields, words: save.words };
}

type Part = { tokens: number; value: string };

// Match request order: memory, retrieval, waiting messages, raw window.
// found is known only after a request; whole is the denominator for every bar segment.
// total is left out where the split is not what a request sends.
export function MemorySplit({ total, whole, records, found, waiting, recent }: { total?: string; whole: number; records: Part; found?: Part; waiting: Part; recent: Part }) {
  const parts = [
    { ...records, label: COUNTS.budget.label, mark: 'accent' as const },
    ...(found ? [{ ...found, label: `${MODEL_ROLES.embed}로 찾는 기록`, mark: 'outline' as const }] : []),
    { ...waiting, label: COUNTS.batch.label, mark: 'striped' as const },
    { ...recent, label: COUNTS.window.label, mark: 'plain' as const },
  ];
  return <Breakdown total={total === undefined ? undefined : { label: '매번 보내는 기록과 대화', value: total }} shares={parts.map((part) => part.tokens / whole)} parts={parts.map(({ label, value, mark }) => ({ label, value, mark }))} />;
}

const MEMORY_HELP = { text: '오래된 대화를 기록으로 정리해서 모델에게 보내요.', demo: { name: 'memory' } } as const;

type Props = {
  value: MemorySettings;
  onChange: (change: Partial<MemorySettings>) => void;
  // Rows after the on row in its group, such as 설정's 기억 모델.
  rows?: ReactNode;
  // Between the on row and 세부 설정.
  children?: ReactNode;
};

// A number is passed on only once it is valid. A caller that resets the values from outside remounts this, so a number
// typed and not valid does not stand over the reset.
export function MemoryFields({ value, onChange, rows: more, children }: Props) {
  const [drafts, setDrafts] = useState<Partial<Record<Count, string>>>({});
  const row = (field: Count) => {
    const { label, unit, help } = COUNTS[field];
    const draft = typedText(drafts[field], readCount, value[field], String);
    const invalid = readCount(draft) === null;
    const type = (next: string) => {
      setDrafts((current) => ({ ...current, [field]: next }));
      const count = readCount(next);
      if (count !== null) onChange({ [field]: count });
    };
    return (
      <SettingRow
        key={field}
        label={label}
        help={help}
        error={invalid ? readCount.error : undefined}
        control={<NumberInput label={label} unit={unit} value={draft} invalid={invalid} onChange={type} />}
      />
    );
  };
  const rows = [row('budget'), row('batch'), row('window')];
  return (
    <DetailFold
      set={0}
      above={
        <>
          <SettingGroup label={FEATURE_NAMES.memory}>
            <SettingRow label={AUTO_MEMORY} help={MEMORY_HELP} control={<Switch label={AUTO_MEMORY} checked={value.on} onChange={(on) => onChange({ on })} />} />
            {more}
          </SettingGroup>
          {children}
        </>
      }
    >
      {rows}
    </DetailFold>
  );
}
