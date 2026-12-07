import { useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { factKey, memoryWhole, untilSpan } from '../../engine/memory';
import type { Chat, ChatItem } from '../../model/chat';
import { emptyMemory, type Fact, type Memory, type MemoryRecord, type MemorySettings, type Thread } from '../../model/memory';
import { embedModel } from '../../runtime/models/assignment';
import { memoryOwner, memorySetup, memoryWriter } from '../../runtime/tasks/memory-read';
import { memoryView, type MemoryView } from '../../runtime/tasks/memory-view';
import { removeFact, removeThread, setChatMemory, setFact, setThread, type MemoryFailure } from '../../runtime/tasks/memory';
import { ACTS, addOf } from '../common/acts';
import { describeMemoryFailure } from '../common/failure';
import { MemoryFields, MemorySplit, settingsOf } from '../common/MemoryFields';
import { tokens } from '../common/receipt';
import { AccountTaskModel } from '../common/TaskPrompt';
import { taskRuns } from '../common/taskRuns';
import { filled, typedText } from '../common/typed';
import { count } from '../common/typedNumber';
import { useAutosave } from '../common/useAutosave';
import { useCopy } from '../common/useCopy';
import { useLoad } from '../common/useLoaded';
import { CARRIED, CHAPTER, EVERY_CHAT, inFeature, inSettings, MODEL_ROLES, opens, REMOVE_FAILED, resetTo, SAVE_FAILED, SCOPE, scopeTag, FEATURE_NAMES, ONLY_THIS_CHAT, TAKE_UP, UNDO_FAILED, MEMORY_WORKING, REGEX_OFF, RESPONSE_RAW, SEE } from '../common/words';
import { useCaptured, useChatMemory, usePrompts, useRemembering, useSession, useSettings, useStore } from '../session';
import { useToast } from '../toast';
import { navigate } from '../shell/router';
import { Button, Callout, ConfirmDialog, Disclosure, Empty, IconButton, List, MenuItem, MoreMenu, Progress, Row, Section, SidePanel, Stack, Text, TextField, Timeline, TimelineItem, useWide } from '../ui';
import { ChatMemoryLore, type LoreFrom } from './ChatMemoryLore';
import { MemoryRow, type ChatMemoryRecord } from './ChatMemoryRecord';
import { answeredCall, brought, factGroups, lastChanges, LEAVING, memoryRows, MessagePositions, messagesSince, overNote, ownFailure, placeOf, threadBoard, type ClosedThread, type OpenThread } from './memory';
import type { OpenChat } from './useChat';
import { useTakenUp } from './useDraft';

const NO_MEMORY = emptyMemory();

// 장기 기억 (design §6.2). Without memoryView's answer nothing is said about what is sent: no status, no tokens, no missing
// slot.
type Props = Pick<OpenChat, 'messages' | 'busy' | 'stuck'> & {
  item: ChatItem;
  record: string | null;
  onClose: () => void;
  onTool: (id: string) => void;
  onEditPrompt: (() => void) | undefined;
  onRecord: (id: string | null) => void;
  onCarry: () => void;
  // Shows the messages named, in the story.
  onFind: (messages: string[]) => void;
  // Opens 점검's request log at a memory call's entry, by its receipt's id.
  onResponse: (call: string) => void;
  renderRecord: (record: Omit<ComponentProps<typeof ChatMemoryRecord>, 'actions'>) => ReactNode;
};

export function ChatMemory({ record, item, messages, busy, stuck, onClose, onTool, onEditPrompt, onRecord, onCarry, onFind, onResponse, renderRecord }: Props) {
  const { id, chat: own } = item;
  const session = useSession();
  const { store } = session;
  const toast = useToast();
  const copy = useCopy();
  const memory = useChatMemory(id) ?? NO_MEMORY;
  const settings = useSettings();
  const prompts = usePrompts();
  const { running, failed, chapterFailed, indexing, indexFailed } = useRemembering();
  const logged = useSyncExternalStore(session.log.subscribe, () => session.log.of(id));
  const [messagePositions] = useState(() => new MessagePositions());
  const positions = messagePositions.read(messages);
  // A tool holding the slot leaves these records as they are, readable, until the slot is theirs again (design §6.10).
  const { setup, owner, embeds } = useCaptured((store) => ({ setup: memorySetup(store, own), owner: memoryOwner(store, own), embeds: !('kind' in embedModel(store)) }), [own]);
  const holder = owner?.kind === 'tool' ? owner.unit : null;
  // While a reply streams the last answer stands, since every chunk changes the messages.
  const loaded = useLoad(() => memoryView(session, id), [id, memory, own, messages, settings, prompts, stuck], { describe: () => '보낼 기억을 계산하지 못했어요.', skip: busy, keep: true });
  const view = loaded.data ?? null;
  const retry = { label: ACTS.retry.label, onClick: () => session.memory.retry(id) };
  // The chat's verdict refuses this read as it does the work: its notice stands for both, and 다시 시도 clears it.
  const unread = stuck ? <Callout tone="warn" action={retry}>{`${REGEX_OFF}.`}</Callout> : loaded.failure;
  const [rebuilding, setRebuilding] = useState(false);
  // 상태 stands by whom it concerns, each subject's open until shut.
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const [putting, setPutting] = useState<LoreFrom | null>(null);
  const [changedOnly, setChangedOnly] = useState(false);
  const wide = useWide();
  const [resets, setResets] = useState(0);
  const save = useAutosave<MemorySettings>(`chat-memory:${id}`, (patch) => {
    const current = store.get('chat', id);
    if (!current) return Promise.resolve({ ok: false, error: 'gone' } as const);
    return setChatMemory(store, id, { ...settingsOf(memorySetup(store, current.value)), ...patch });
  });

  const opened = record === null ? undefined : [...memory.records, ...memory.chapters].find((each) => each.id === record);
  if (opened) return renderRecord({ chat: id, item: opened, memory, view, failure: unread, positions });

  async function revert() {
    if (!(await save.flush())) return;
    toast.settled(setChatMemory(store, id, null), UNDO_FAILED);
    setResets((count) => count + 1);
  }

  const writing = running.get(id);
  const failure = ownFailure(failed.get(id), stuck);
  const unchaptered = chapterFailed.get(id);
  const embedding = indexing.get(id);
  const unindexed = indexFailed.get(id);
  const rows = memoryRows(memory);
  const acts = (failure: MemoryFailure) => {
    const call = answeredCall(failure, logged.entries);
    return call ? [retry, { label: `${RESPONSE_RAW} ${SEE}`, onClick: () => onResponse(call) }] : retry;
  };
  const over = view && !holder ? overNote(memory, view) : null;
  const whole = memoryWhole(memory);
  const carried = memory.records.filter(brought).length;
  const changes = lastChanges(memory);
  const changed = changes ? changes.set.size + changes.gone.length : 0;
  const onlyChanged = changedOnly && changed > 0;
  // A narrow panel covers the story, so it steps aside for the messages it points at.
  const find = (found: string[]) => {
    onFind(found);
    if (!wide) onClose();
  };
  const more = (
    <MoreMenu of={FEATURE_NAMES.memory}>
      <MenuItem label={ACTS.carry.label} onClick={onCarry} />
      <MenuItem label={`전체 ${ACTS.copy.label}`} disabled={whole === ''} onClick={() => copy(whole)} />
      <MenuItem label="원문에서 전부 다시 만들기" onClick={() => setRebuilding(true)} />
    </MoreMenu>
  );

  return (
    <SidePanel title={FEATURE_NAMES.memory} actions={holder ? undefined : more} onClose={onClose}>
      {holder && (
        <Row kind="spread">
          <Text>{`${holder.tool.manifest.displayName} 플러그인이 장기 기억을 관리하고 있어요.`}</Text>
          {holder.tool.manifest.page && <Button variant="secondary" size="sm" onClick={() => onTool(holder.module)}>플러그인 열기</Button>}
        </Row>
      )}
      {writing ? (
        <Text variant="note">{`${MEMORY_WORKING} · ${writing.model} · ${writing.left}번 남음`}</Text>
      ) : (
        failure && (
          <Callout tone="warn" action={acts(failure)}>
            {`기억을 정리하지 못했어요. ${describeMemoryFailure(failure)}`}
          </Callout>
        )
      )}
      {!writing && unchaptered && (
        <Callout tone="warn" action={acts(unchaptered)}>
          {`${CHAPTER}를 만들지 못했어요. ${describeMemoryFailure(unchaptered)}`}
        </Callout>
      )}
      {embedding !== undefined && <Progress steps={[{ label: '검색 준비 중', ...embedding }]} />}
      {embedding === undefined && unindexed && (
        <Callout tone="warn" action={retry}>
          {`검색할 기록을 준비하지 못했어요. ${describeMemoryFailure(unindexed)}`}
        </Callout>
      )}
      {owner?.kind === 'built-in' && !embeds && (
        <Row kind="spread">
          <Text variant="note">{`${MODEL_ROLES.embed}을 선택하면 지금 대화와 관련된 지난 기록을 찾아 넣어요.`}</Text>
          <Button variant="link" size="sm" onClick={() => navigate({ kind: 'models' })}>
            {opens(inSettings('models'))}
          </Button>
        </Row>
      )}
      {!owner && <Text variant="note">이 채팅은 장기 기억을 쓰지 않아요.</Text>}
      {unread}
      {owner && view && !view.slot && (
        <Callout tone="warn" action={onEditPrompt ? { label: '프롬프트 열기', onClick: onEditPrompt } : undefined}>
          {LEAVING['no-slot'].why}
        </Callout>
      )}
      {view && owner?.kind === 'built-in' && <MemoryFill view={view} />}
      {owner?.kind === 'built-in' && <WriterRow chat={own} />}

      {(!holder || memory.state.length > 0) && <Section
        level={3}
        title="상태"
        note={view && !holder ? `약 ${tokens(view.tokens.state)} / ${tokens(view.tokens.stateLimit)} 토큰` : undefined}
        help="관계, 호칭, 소지품, 부상, 위치 같은 현재 상태예요."
      >
        {view && !holder && view.tokens.state > view.tokens.stateLimit && <Callout tone="warn">상태가 한도를 넘었어요. 필요 없는 상태를 삭제하거나 내용을 줄여 주세요.</Callout>}
        {changes && changed > 0 && (
          <Row kind="toolbar">
            <Button variant="secondary" size="sm" pressed={onlyChanged} onClick={() => setChangedOnly(!onlyChanged)}>
              {`바뀐 것만 ${changed}`}
            </Button>
            <Button variant="link" size="sm" place onClick={() => onRecord(changes.record.id)}>
              {`최근 기록 · ${placeOf(changes.record, positions).words}`}
            </Button>
          </Row>
        )}
        {factGroups(memory.state, changes?.gone).map(({ about, facts, gone }) => {
          const marked = facts.filter((fact) => changes?.set.has(factKey(fact)));
          const marks = marked.length + gone.length;
          if (onlyChanged && marks === 0) return null;
          return (
            <Disclosure
              key={about}
              label={[about, `${facts.length}개`, ...(marks ? [`${marks}개 바뀜`] : [])].join(' · ')}
              open={!shut.has(about)}
              onOpen={(open) => setShut((current) => new Set(open ? [...current].filter((each) => each !== about) : [...current, about]))}
              menu={
                facts.length > 0 && (
                  <MoreMenu of={about}>
                    <MenuItem icon={ACTS.toLore.icon} label={ACTS.toLore.label} onClick={() => setPutting({ kind: 'facts', about, facts })} />
                  </MoreMenu>
                )
              }
            >
              <Stack gap="related">
                {(onlyChanged ? marked : facts).map((fact) => <FactRow key={fact.field} chat={id} fact={fact} change={changes?.set.get(factKey(fact))} />)}
                {gone.map(({ field, was }) => (
                  <TextField key={field} readOnly label={field} tag={{ words: '없어짐', tone: 'faint' }} value={was ?? ''} placeholder="이전 값을 알 수 없어요" onChange={() => {}} />
                ))}
              </Stack>
            </Disclosure>
          );
        })}
        {memory.state.length === 0 && <Empty variant="section">기록된 상태가 없어요.</Empty>}
        {!holder && <NewFact chat={id} />}
      </Section>}

      {(!holder || memory.threads.length > 0) && <Threads chat={id} memory={memory} positions={positions} adding={!holder} onFind={find} />}

      {(!holder || memory.records.length > 0) && <Section level={3} title="기록" note={`${rows.filter((each) => !each.forgotten).length}개`}>
        {view?.crowded ? <Callout tone="warn">고정한 기록이 한도를 다 채워서 나머지 기록은 보내지 않아요.</Callout> : over && <Callout tone="warn">{over}</Callout>}
        {memory.records.length ? (
          <List label="기록" places>
            {rows.map((each) => (
              <MemoryRow key={each.id} item={each} view={view} positions={positions} onOpen={() => onRecord(each.id)} />
            ))}
          </List>
        ) : (
          <Empty variant="section">아직 기록이 없어요.</Empty>
        )}
      </Section>}

      {!holder && <Section
        level={3}
        title="설정"
        tag={scopeTag(setup.own ? 'chat' : 'default')}
        help={{ text: `여기서 바꾸면 ${ONLY_THIS_CHAT}`, open: { label: opens(inFeature('memory')), onClick: () => navigate({ kind: 'feature', feature: 'memory' }) } }}
        action={
          setup.own && (
            <Button variant="link" onClick={() => void revert()}>
              {resetTo(SCOPE.default)}
            </Button>
          )
        }
      >
        <MemoryFields key={resets} value={{ ...settingsOf(setup), ...save.unsaved }} onChange={save.change} />
      </Section>}

      {putting && <ChatMemoryLore chat={id} character={own.character} from={putting} onClose={() => setPutting(null)} />}
      {rebuilding && (
        <ConfirmDialog
          title="대화 원문으로 기억을 전부 다시 만들까요?"
          confirm="다시 만들기"
          icon={ACTS.regenerate.icon}
          onConfirm={() => {
            session.memory.rebuild(id, null);
            setRebuilding(false);
          }}
          onClose={() => setRebuilding(false)}
        >
          {`대화가 길면 요금이 많이 나올 수 있고, 되돌릴 수 없어요.${carried ? ` ${CARRIED} ${carried}개는 이 채팅에 원문이 없어서 그대로 둬요.` : ''}`}
        </ConfirmDialog>
      )}
    </SidePanel>
  );
}

// Without a 장기 기억 slot no summary runs on its own (runtime/tasks/memory), so none is told as next. found is left out: what an
// embedding model adds is known only once a request is made.
function MemoryFill({ view }: { view: MemoryView }) {
  const { used, budget, waiting, recent } = view.tokens;
  const { batch, window } = view.setup;
  const left = untilSpan(view.tokens, view.setup);
  const now = used + waiting + recent;
  const most = budget + batch + window;
  return (
    <Stack gap="related">
      <MemorySplit
        total={view.slot ? `약 ${tokens(now)} / ${tokens(most)} 토큰` : undefined}
        whole={Math.max(most, now)}
        records={{ tokens: used, value: `약 ${tokens(used)} / ${tokens(budget)} 토큰` }}
        waiting={{ tokens: waiting, value: `약 ${tokens(waiting)} / ${tokens(batch)} 토큰` }}
        recent={{ tokens: recent, value: `약 ${tokens(recent)} 토큰` }}
      />
      {view.slot && <Text variant="note">{left > 0 ? `다음 정리까지 약 ${tokens(left)} 토큰` : '기억을 정리할 만큼 대화가 충분히 쌓였어요.'}</Text>}
    </Stack>
  );
}

// 공용's alone, so a pick here holds in every chat; the 설정 section under it is this chat's.
function WriterRow({ chat }: { chat: Chat }) {
  const writer = useCaptured((store) => memoryWriter(store, chat), [chat]);
  return <AccountTaskModel task="memory" help={EVERY_CHAT} runs={taskRuns(writer, describeMemoryFailure)} />;
}

// Whom a fact concerns and which field stay, so a rename is a delete and an add. change: what the latest record did to
// it (lastChanges).
function FactRow({ chat, fact, change }: { chat: string; fact: Fact; change: { was: string | null } | undefined }) {
  const store = useStore();
  const toast = useToast();
  const save = useAutosave<Pick<Fact, 'value'>>(`fact:${chat}:${fact.about}\n${fact.field}`, (patch) => setFact(store, chat, { ...fact, ...patch, record: null }, fact));
  const [typed, setTyped] = useState<string>();
  const value = typedText(typed, filled, save.unsaved.value ?? fact.value, String);
  const name = `${fact.about} · ${fact.field}`;

  function type(next: string) {
    setTyped(next);
    save.change({ value: next }, next.trim() !== '');
  }

  async function remove() {
    const removed = await save.remove(() => removeFact(store, chat, fact));
    if (!removed) return;
    if (!removed.ok) return toast.failed(removed, REMOVE_FAILED);
    toast.undoable(`'${name}' 상태를 삭제했어요.`, () => setFact(store, chat, removed.data, null));
  }

  return (
    <TextField
      label={fact.field}
      tag={change && { words: change.was === null ? '새로 생김' : '바뀜', tone: 'accent' }}
      value={value}
      onChange={type}
      hint={change && change.was !== null ? `이전: ${change.was}` : undefined}
      error={value.trim() ? undefined : '값을 입력해 주세요.'}
      action={<IconButton icon={ACTS.remove.icon} label={`${name} ${ACTS.remove.label}`} size="sm" onClick={() => void remove()} />}
    />
  );
}

function NewFact({ chat }: { chat: string }) {
  const store = useStore();
  const toast = useToast();
  const [draft, setDraft] = useState<Omit<Fact, 'record'> | null>(null);
  if (!draft) {
    return (
      <Row kind="actions">
        <Button variant="secondary" size="sm" icon={ACTS.create.icon} onClick={() => setDraft({ about: '', field: '', value: '' })}>
          {addOf('상태')}
        </Button>
      </Row>
    );
  }
  const ready = draft.about.trim() !== '' && draft.field.trim() !== '' && draft.value.trim() !== '';
  function add() {
    toast.settled(setFact(store, chat, { ...draft!, record: null }, null), SAVE_FAILED);
    setDraft(null);
  }
  return (
    <Stack gap="related">
      <TextField label="대상" placeholder="예: 이름이나 장소" value={draft.about} onChange={(about) => setDraft({ ...draft, about })} />
      <TextField label="항목" placeholder="예: 호칭" value={draft.field} onChange={(field) => setDraft({ ...draft, field })} />
      <TextField label="값" value={draft.value} onChange={(value) => setDraft({ ...draft, value })} />
      <Row kind="actions">
        <Button variant="secondary" size="sm" onClick={() => setDraft(null)}>
          취소
        </Button>
        <Button size="sm" disabled={!ready} onClick={add}>
          추가
        </Button>
      </Row>
    </Stack>
  );
}

// 미해결 사건 as a board (design §6.2, 서사 보드). A blank new thread is page-only until first saved. Later deletion must
// not revive that draft.
function Threads({ chat, memory, positions, adding, onFind }: { chat: string; memory: Memory; positions: ReadonlyMap<string, number>; adding: boolean; onFind: (messages: string[]) => void }) {
  const store = useStore();
  const toast = useToast();
  const [drafts, setDrafts] = useState<Thread[]>([]);
  const { open, closed } = threadBoard(memory);
  const unsaved = drafts.filter((draft) => !memory.threads.some(({ id }) => id === draft.id));
  if (unsaved.length !== drafts.length) setDrafts(unsaved);
  const shown = [...open.map((item) => ({ item, saved: true })), ...unsaved.map((thread) => ({ item: { thread, record: null }, saved: false }))];
  const place = (record: MemoryRecord) => <Place record={record} positions={positions} onFind={onFind} />;
  const reopen = ({ text, opened }: ClosedThread) => toast.settled(setThread(store, chat, { id: crypto.randomUUID(), text, opened: opened?.id ?? null }, false), SAVE_FAILED);
  return (
    <Section level={3} title="미해결 사건" note={closed.length ? `열림 ${open.length}개 · 닫힘 ${closed.length}개` : `${open.length}개`} help="약속이나 복선처럼 아직 끝나지 않은 일이에요.">
      {shown.length > 0 && (
        <Timeline label="미해결 사건">
          {shown.map(({ item, saved }, index) => (
            <ThreadRow
              key={item.thread.id}
              chat={chat}
              item={item}
              saved={saved}
              name={`미해결 사건 ${index + 1}`}
              positions={positions}
              place={place}
              onDrop={() => setDrafts((current) => current.filter(({ id }) => id !== item.thread.id))}
            />
          ))}
        </Timeline>
      )}
      {shown.length === 0 && <Empty variant="section">미해결 사건이 없어요.</Empty>}
      {adding && <Row kind="actions">
        <Button variant="secondary" size="sm" icon={ACTS.create.icon} onClick={() => setDrafts((current) => [...current, { id: crypto.randomUUID(), text: '', opened: null }])}>
          {addOf('미해결 사건')}
        </Button>
      </Row>}
      {closed.length > 0 && (
        <Disclosure label={`닫힌 사건 ${closed.length}개`}>
          <Timeline label="닫힌 사건">
            {closed.map((each, index) => (
              <TimelineItem
                key={`${each.closed.id}:${each.text}`}
                tone="muted"
                control={
                  <MoreMenu of={`닫힌 사건 ${index + 1}`} place="end">
                    <MenuItem label="다시 열기" onClick={() => reopen(each)} />
                  </MoreMenu>
                }
                foot={
                  <>
                    {each.opened && place(each.opened)}
                    {each.opened && '→'}
                    {place(each.closed)}
                  </>
                }
              >
                {each.text}
              </TimelineItem>
            ))}
          </Timeline>
        </Disclosure>
      )}
    </Section>
  );
}

// Where a record's story stands, a way to its messages while any of them are here.
function Place({ record, positions, onFind }: { record: MemoryRecord; positions: ReadonlyMap<string, number>; onFind: (messages: string[]) => void }) {
  const { words, there } = placeOf(record, positions);
  if (!there.length) return words;
  return (
    <Button variant="link" size="xs" onClick={() => onFind(there)}>
      {words}
    </Button>
  );
}

// A thread reads as a line, and is a field from ⋯ › 수정 until 완료; one just added starts as a field. saved: the memory
// holds it. onDrop: it is a draft no more, deleted before anything of it was saved.
function ThreadRow({ chat, item: { thread, record }, saved, name, positions, place, onDrop }: { chat: string; item: OpenThread; saved: boolean; name: string; positions: ReadonlyMap<string, number>; place: (record: MemoryRecord) => ReactNode; onDrop: () => void }) {
  const store = useStore();
  const toast = useToast();
  const takenUp = useTakenUp(chat);
  const save = useAutosave<Pick<Thread, 'text'>>(`thread:${chat}:${thread.id}`, (patch) => setThread(store, chat, { ...thread, ...patch }, saved));
  const [typed, setTyped] = useState<string>();
  const [editing, setEditing] = useState(!saved);
  const text = typedText(typed, filled, save.unsaved.text ?? thread.text, String);

  function type(next: string) {
    setTyped(next);
    save.change({ text: next }, next.trim() !== '');
  }

  function done() {
    setEditing(false);
    if (!saved && !text.trim()) onDrop();
  }

  async function remove() {
    const removed = await save.remove(() => removeThread(store, chat, thread.id));
    if (!removed) return;
    if (!removed.ok) return removed.error === 'gone' ? onDrop() : toast.failed(removed, REMOVE_FAILED);
    takenUp.take(thread.id, false);
    toast.undoable('미해결 사건을 삭제했어요.', () => setThread(store, chat, removed.data, false));
  }

  if (editing) {
    return (
      <TimelineItem
        action={
          <Button variant="secondary" size="xs" onClick={done}>
            완료
          </Button>
        }
      >
        <TextField label={name} showLabel={false} lines={2} focus value={text} onChange={type} />
      </TimelineItem>
    );
  }
  const on = takenUp.threads.includes(thread.id);
  const since = record && messagesSince(record, positions);
  return (
    <TimelineItem
      selected={on}
      control={
        <MoreMenu of={name} place="end">
          <MenuItem label="수정" onClick={() => setEditing(true)} />
          <MenuItem icon={ACTS.remove.icon} label={ACTS.remove.label} tone="warn" onClick={() => void remove()} />
        </MoreMenu>
      }
      foot={
        record ? (
          <>
            {place(record)}
            {since ? `${count(since)}개 전` : null}
          </>
        ) : thread.opened === null ? '직접 추가' : '이어온 사건'
      }
      action={
        <Button variant="secondary" size="xs" icon={ACTS.takeUp.icon} pressed={on} onClick={() => takenUp.take(thread.id, !on)}>
          {TAKE_UP}
        </Button>
      }
    >
      {text}
    </TimelineItem>
  );
}
