import { useMemo, useState } from 'react';
import type { Lore, LoreOwner } from '../../model/library';
import type { Chapter, Fact, MemoryRecord } from '../../model/memory';
import { allWritten, type ApiFailure } from '../../runtime/api';
import { blankLore, putLore, undoLorePut } from '../../runtime/library/lore';
import { removeFacts, restoreFacts } from '../../runtime/tasks/memory';
import { ACTS } from '../common/acts';
import { describeFailure } from '../common/failure';
import { LoreDraft } from '../common/LoreEditor';
import { CHAT_LORE, SCOPE, LOREBOOK, loreName, NAME } from '../common/words';
import { useChildren, useStore } from '../session';
import { useToast } from '../toast';
import { Button, Callout, Checkbox, ChoiceGroup, Dialog, Stack, TextField } from '../ui';
import { recordScene } from './memory';

// What goes: the state held of one subject, or one record or chapter.
export type LoreFrom = { kind: 'facts'; about: string; facts: Fact[] } | { kind: 'record'; item: MemoryRecord | Chapter };

const CHARACTER_LORE = `캐릭터 ${LOREBOOK}`;

const drafted = (from: LoreFrom): Pick<Lore, 'name' | 'keys' | 'content'> =>
  from.kind === 'facts'
    ? { name: from.about, keys: [from.about], content: [from.about, ...from.facts.map(({ field, value }) => `${field}: ${value}`)].join('\n') }
    : { name: '', keys: from.item.who, content: [recordScene(from.item), from.item.what, from.item.outcome].filter(Boolean).join('\n') };

// 로어북에 추가 (design §6.2): what 장기 기억 holds as settled is made a lorebook entry, the user's to word before it
// goes. State goes to the character's lorebook, where every chat reads it, and leaves memory, so it is not sent twice;
// a record goes to the chat's and stays, since it stands for its messages.
export function ChatMemoryLore({ chat, character, from, onClose }: { chat: string; character: string | null; from: LoreFrom; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [where, setWhere] = useState<'character' | 'chat'>(from.kind === 'facts' && character !== null ? 'character' : 'chat');
  const owner = useMemo((): LoreOwner => (where === 'character' ? { kind: 'character', id: character! } : { kind: 'chat', id: chat }), [where, character, chat]);
  const entries = useChildren('lore', owner.id);
  const [changed, setChanged] = useState<Partial<Lore>>(() => drafted(from));
  const [adding, setAdding] = useState(true);
  const [taking, setTaking] = useState(true);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const entry: Lore = { ...blankLore(store, owner.id), ...changed };
  const same = entry.name.trim() === '' ? undefined : entries.find(({ value }) => value.name === entry.name);
  const into = same && adding ? same.id : null;
  const change = (patch: Partial<Lore>) => setChanged((current) => ({ ...current, ...patch }));

  async function put() {
    setWorking(true);
    setFailure(null);
    const done = await putLore(store, owner.id, entry, into);
    if (!done.ok) {
      setWorking(false);
      return setFailure(done);
    }
    const taken = from.kind === 'facts' && taking ? await removeFacts(store, chat, from.facts) : null;
    onClose();
    if (taken && !taken.ok) toast.failed(taken, `${LOREBOOK}에는 추가했지만 상태를 장기 기억에서 삭제하지 못했어요.`);
    toast.undoable(`'${loreName(entry.name)}' 항목을 ${where === 'character' ? CHARACTER_LORE : CHAT_LORE}에 추가했어요.`, () =>
      allWritten([undoLorePut(store, done.data), ...(taken?.ok ? [restoreFacts(store, chat, taken.data)] : [])]),
    );
  }

  return (
    <Dialog
      title={ACTS.toLore.label}
      size="wide"
      onClose={working ? undefined : onClose}
      actions={
        <>
          <Button variant="secondary" disabled={working} onClick={onClose}>취소</Button>
          <Button icon={ACTS.toLore.icon} busy={working} disabled={entry.content.trim() === ''} onClick={() => void put()}>{into ? '덧붙이기' : '추가'}</Button>
        </>
      }
    >
      <Stack gap="group">
        {failure && (
          <Callout tone="warn" action={{ label: ACTS.retry.label, onClick: () => void put() }}>
            {`${LOREBOOK}에 추가하지 못했어요. ${describeFailure(failure)}`}
          </Callout>
        )}
        {character !== null && (
          <ChoiceGroup
            layout="segmented"
            label="추가할 곳"
            showLabel
            options={[{ value: 'character', label: CHARACTER_LORE, description: SCOPE.character }, { value: 'chat', label: CHAT_LORE, description: SCOPE.chat }]}
            value={where}
            onChange={setWhere}
          />
        )}
        {same && (
          <ChoiceGroup
            layout="segmented"
            label="같은 이름의 항목이 있어요"
            showLabel
            options={[{ value: 'add', label: '기존 항목에 덧붙이기' }, { value: 'new', label: '새 항목으로 추가' }]}
            value={adding ? 'add' : 'new'}
            onChange={(value) => setAdding(value === 'add')}
          />
        )}
        {into ? (
          <Stack gap="related">
            <TextField label={NAME} value={entry.name} onChange={(name) => change({ name })} />
            <TextField label="덧붙일 내용" lines={8} value={entry.content} onChange={(content) => change({ content })} />
          </Stack>
        ) : (
          <LoreDraft owner={owner} entry={entry} onChange={change} />
        )}
        {from.kind === 'facts' && <Checkbox label="추가한 상태는 장기 기억에서 삭제하기" note={`${from.facts.length}개`} checked={taking} onChange={setTaking} />}
      </Stack>
    </Dialog>
  );
}
