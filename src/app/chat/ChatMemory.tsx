import { useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { factKey, isChapter, memoryWhole, untilSpan } from '../../engine/memory';
import type { Chat, ChatItem } from '../../model/chat';
import { emptyMemory, type Chapter, type Fact, type MemoryRecord, type MemorySettings, type Thread } from '../../model/memory';
import { embedModel } from '../../runtime/models/assignment';
import { memoryOwner, memorySetup, memoryWriter } from '../../runtime/tasks/memory-read';
import { memoryView, type MemoryView } from '../../runtime/tasks/memory-view';
import { editRecord, removeFact, removeThread, setChatMemory, setFact, setThread, type MemoryFailure, type RecordPatch } from '../../runtime/tasks/memory';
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
import { Button, Callout, ConfirmDialog, Disclosure, Empty, IconButton, LineField, MenuItem, MoreMenu, Progress, Row, Section, SidePanel, Stack, Tag, Text, TextField, Timeline, TimelineItem, useWide } from '../ui';
import { ChatMemoryLore, type LoreFrom } from './ChatMemoryLore';
import type { ChatMemoryRecord } from './ChatMemoryRecord';
import { answeredCall, brought, factGroups, lastChanges, LEAVING, memoryRows, MessagePositions, messagesSince, openThreads, overNote, ownFailure, placeOf, recordScene, recordTags } from './memory';
import type { OpenChat } from './useChat';
import { useTakenUp } from './useDraft';

const NO_MEMORY = emptyMemory();
const NOW = '지금';
const SO_FAR = '지금까지';
const OPEN_THREADS = '아직 안 풀린 일';

// 장기 기억 as a document (design §6.2): what stands now, then what happened so far in order, each line written in
// where it stands. Without memoryView's answer nothing is said about what is sent: no status, no tokens, no missing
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
  const copy = useCopy();
  const memory = useChatMemory(id) ?? NO_MEMORY;
  const settings = useSettings();
  const prompts = usePrompts();
  const { running, failed, chapterFailed, indexing, indexFailed } = useRemembering();
  const logged = useSyncExternalStore(session.log.subscribe, () => session.log.of(id));
  const [messagePositions] = useState(() => new MessagePositions());
  const positions = messagePositions.read(messages);
  // A tool holding the slot leaves these records as they are, readable, until the slot is theirs again (design §6.10).
  const { owner, embeds } = useCaptured((store) => ({ owner: memoryOwner(store, own), embeds: !('kind' in embedModel(store)) }), [own]);
  const holder = owner?.kind === 'tool' ? owner.unit : null;
  // While a reply streams the last answer stands, since every chunk changes the messages.
  const loaded = useLoad(() => memoryView(session, id), [id, memory, own, messages, settings, prompts, stuck], { describe: () => '보낼 기억을 계산하지 못했어요.', skip: busy, keep: true });
  const view = loaded.data ?? null;
  const retry = { label: ACTS.retry.label, onClick: () => session.memory.retry(id) };
  // The chat's verdict refuses this read as it does the work: its notice stands for both, and 다시 시도 clears it.
  const unread = stuck ? <Callout tone="warn" action={retry}>{`${REGEX_OFF}.`}</Callout> : loaded.failure;
  const [rebuilding, setRebuilding] = useState(false);
  const [setting, setSetting] = useState(false);
  // Each group of 지금 stands open until shut.
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const [putting, setPutting] = useState<LoreFrom | null>(null);
  const wide = useWide();

  const opened = record === null ? undefined : [...memory.records, ...memory.chapters].find((each) => each.id === record);
  if (opened) return renderRecord({ chat: id, item: opened, memory, view, failure: unread, positions });
  if (setting && !holder) return <MemorySetup item={item} view={view} failure={unread} builtIn={owner?.kind === 'built-in'} embeds={embeds} onBack={() => setSetting(false)} onClose={onClose} />;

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
  const groups = factGroups(memory.state);
  const threads = openThreads(memory);
  const changes = lastChanges(memory);
  // The messages after the latest record, which a request sends as they are.
  const raw = view?.slot && owner?.kind === 'built-in' && changes ? messagesSince(changes.record, positions) : null;
  // A narrow panel covers the story, so it steps aside for the messages it points at.
  const find = (found: string[]) => {
    onFind(found);
    if (!wide) onClose();
  };
  const fold = (group: string) => ({
    open: !shut.has(group),
    onOpen: (open: boolean) => setShut((current) => new Set(open ? [...current].filter((each) => each !== group) : [...current, group])),
  });
  const actions = (
    <>
      <IconButton icon={ACTS.settings.icon} label={`${FEATURE_NAMES.memory} ${ACTS.settings.label}`} size="sm" onClick={() => setSetting(true)} />
      <MoreMenu of={FEATURE_NAMES.memory}>
        <MenuItem label={ACTS.carry.label} onClick={onCarry} />
        <MenuItem label={`전체 ${ACTS.copy.label}`} disabled={whole === ''} onClick={() => copy(whole)} />
        <MenuItem label="원문에서 전부 다시 만들기" onClick={() => setRebuilding(true)} />
      </MoreMenu>
    </>
  );

  return (
    <SidePanel title={FEATURE_NAMES.memory} actions={holder ? undefined : actions} onClose={onClose}>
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
      {!owner && <Text variant="note">이 채팅은 장기 기억을 쓰지 않아요.</Text>}
      {unread}
      {owner && view && !view.slot && (
        <Callout tone="warn" action={onEditPrompt ? { label: '프롬프트 열기', onClick: onEditPrompt } : undefined}>
          {LEAVING['no-slot'].why}
        </Callout>
      )}

      {(!holder || memory.state.length > 0 || threads.length > 0) && (
        <Section level={3} title={NOW} help="관계, 호칭, 소지품, 부상처럼 이야기가 지금 서 있는 자리와 아직 끝나지 않은 일이에요. 요청마다 전부 보내요.">
          {view && !holder && view.tokens.state > view.tokens.stateLimit && <Callout tone="warn">{`${NOW}에 적힌 것이 한도를 넘었어요. 필요 없는 줄을 삭제하거나 내용을 줄여 주세요.`}</Callout>}
          {groups.map(({ about, facts }) => (
            <Disclosure
              key={about}
              label={about}
              {...fold(`about:${about}`)}
              menu={
                <MoreMenu of={about}>
                  <MenuItem icon={ACTS.toLore.icon} label={ACTS.toLore.label} onClick={() => setPutting({ kind: 'facts', about, facts })} />
                </MoreMenu>
              }
            >
              <Stack gap="related">
                {facts.map((fact) => <FactRow key={fact.field} chat={id} fact={fact} was={changes?.was.get(factKey(fact))} />)}
              </Stack>
            </Disclosure>
          ))}
          {threads.length > 0 && (
            <Disclosure label={OPEN_THREADS} {...fold('threads')}>
              <Stack gap="related">
                {threads.map((thread, index) => <ThreadRow key={thread.id} chat={id} thread={thread} name={`${OPEN_THREADS} ${index + 1}`} />)}
              </Stack>
            </Disclosure>
          )}
          {groups.length === 0 && threads.length === 0 && <Empty variant="section">아직 적힌 것이 없어요.</Empty>}
          {!holder && <NewLine chat={id} />}
        </Section>
      )}

      {(!holder || memory.records.length > 0) && (
        <Section level={3} title={SO_FAR} note={`${rows.filter((each) => !each.forgotten).length}개`} help="지난 장면을 일어난 순서대로 적은 기록이에요. 정해 둔 분량 안에서 보내요.">
          {view?.crowded ? <Callout tone="warn">고정한 기록이 한도를 다 채워서 나머지 기록은 보내지 않아요.</Callout> : over && <Callout tone="warn">{over}</Callout>}
          {rows.length ? (
            <Timeline label={SO_FAR}>
              {rows.map((each, index) => (
                <RecordItem key={each.id} chat={id} item={each} name={`${index + 1}번째 기록`} latest={each.id === changes?.record.id} view={view} positions={positions} onOpen={() => onRecord(each.id)} onFind={find} />
              ))}
            </Timeline>
          ) : (
            <Empty variant="section">대화가 쌓이면 지난 이야기가 여기에 적혀요.</Empty>
          )}
          {raw ? <Text variant="note">{`여기부터는 최근 대화를 그대로 보내요 · 메시지 ${count(raw)}개`}</Text> : null}
        </Section>
      )}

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

// How much a request sends and who writes the memory, on a page behind the document.
function MemorySetup({ item: { id, chat }, view, failure, builtIn, embeds, onBack, onClose }: { item: ChatItem; view: MemoryView | null; failure: ReactNode; builtIn: boolean; embeds: boolean; onBack: () => void; onClose: () => void }) {
  const { store } = useSession();
  const toast = useToast();
  const setup = useCaptured((store) => memorySetup(store, chat), [chat]);
  const [resets, setResets] = useState(0);
  const save = useAutosave<MemorySettings>(`chat-memory:${id}`, (patch) => {
    const current = store.get('chat', id);
    if (!current) return Promise.resolve({ ok: false, error: 'gone' } as const);
    return setChatMemory(store, id, { ...settingsOf(memorySetup(store, current.value)), ...patch });
  });

  async function revert() {
    if (!(await save.flush())) return;
    toast.settled(setChatMemory(store, id, null), UNDO_FAILED);
    setResets((count) => count + 1);
  }

  return (
    <SidePanel title={FEATURE_NAMES.memory} nav={{ title: ACTS.settings.label, backLabel: FEATURE_NAMES.memory, onBack, status: save.words }} page="settings" onClose={onClose}>
      {failure}
      {view && builtIn && <MemoryFill view={view} />}
      {view && <Text variant="note">{`${NOW} · 약 ${tokens(view.tokens.state)} / ${tokens(view.tokens.stateLimit)} 토큰`}</Text>}
      {builtIn && <WriterRow chat={chat} />}
      {builtIn && !embeds && (
        <Row kind="spread">
          <Text variant="note">{`${MODEL_ROLES.embed}을 선택하면 지금 대화와 관련된 지난 기록을 찾아 넣어요.`}</Text>
          <Button variant="link" size="sm" onClick={() => navigate({ kind: 'models' })}>
            {opens(inSettings('models'))}
          </Button>
        </Row>
      )}
      <Section
        level={3}
        title="사용과 분량"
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
      </Section>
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

// Whom a fact concerns and which field stay, so a rename is a delete and an add. was: the value it held before the
// latest record changed it (lastChanges).
function FactRow({ chat, fact, was }: { chat: string; fact: Fact; was: string | undefined }) {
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
    toast.undoable(`'${name}' 줄을 삭제했어요.`, () => setFact(store, chat, removed.data, null));
  }

  return (
    <LineField
      label={fact.field}
      value={value}
      onChange={type}
      hint={was === undefined ? undefined : `전에는 ${was}`}
      error={value.trim() ? undefined : '값을 입력해 주세요.'}
      action={<IconButton icon={ACTS.remove.icon} label={`${name} ${ACTS.remove.label}`} size="sm" onClick={() => void remove()} />}
    />
  );
}

// A thread reads as a line of the document. Its ⋯ asks the next reply to take it up (이번 턴에 다루기), which the line
// then says under it.
function ThreadRow({ chat, thread, name }: { chat: string; thread: Thread; name: string }) {
  const store = useStore();
  const toast = useToast();
  const takenUp = useTakenUp(chat);
  const save = useAutosave<Pick<Thread, 'text'>>(`thread:${chat}:${thread.id}`, (patch) => setThread(store, chat, { ...thread, ...patch }, true));
  const [typed, setTyped] = useState<string>();
  const text = typedText(typed, filled, save.unsaved.text ?? thread.text, String);
  const on = takenUp.threads.includes(thread.id);

  function type(next: string) {
    setTyped(next);
    save.change({ text: next }, next.trim() !== '');
  }

  async function remove() {
    const removed = await save.remove(() => removeThread(store, chat, thread.id));
    if (!removed) return;
    if (!removed.ok) return toast.failed(removed, REMOVE_FAILED);
    takenUp.take(thread.id, false);
    toast.undoable(`${OPEN_THREADS} 한 줄을 삭제했어요.`, () => setThread(store, chat, removed.data, false));
  }

  return (
    <LineField
      label={name}
      showLabel={false}
      value={text}
      onChange={type}
      tag={on ? { words: TAKE_UP, tone: 'accent' } : undefined}
      error={text.trim() ? undefined : '내용을 입력해 주세요.'}
      action={
        <MoreMenu of={name}>
          <MenuItem icon={ACTS.takeUp.icon} label={ACTS.takeUp.label} checked={on} multiple onClick={() => takenUp.take(thread.id, !on)} />
          <MenuItem icon={ACTS.remove.icon} label={ACTS.remove.label} tone="warn" onClick={() => void remove()} />
        </MoreMenu>
      }
    />
  );
}

// A line added to 지금 by hand: a fact of someone, or a thing still open.
function NewLine({ chat }: { chat: string }) {
  const store = useStore();
  const toast = useToast();
  const [draft, setDraft] = useState<Omit<Fact, 'record'> | { text: string } | null>(null);
  if (!draft) {
    return (
      <Row kind="actions">
        <Button variant="secondary" size="sm" icon={ACTS.create.icon} onClick={() => setDraft({ about: '', field: '', value: '' })}>
          {addOf('상태')}
        </Button>
        <Button variant="secondary" size="sm" icon={ACTS.create.icon} onClick={() => setDraft({ text: '' })}>
          {addOf(OPEN_THREADS)}
        </Button>
      </Row>
    );
  }
  const thread = 'text' in draft ? draft : null;
  const fact = 'text' in draft ? null : draft;
  const ready = thread ? thread.text.trim() !== '' : fact!.about.trim() !== '' && fact!.field.trim() !== '' && fact!.value.trim() !== '';
  function add() {
    toast.settled(thread ? setThread(store, chat, { id: crypto.randomUUID(), text: thread.text, opened: null }, false) : setFact(store, chat, { ...fact!, record: null }, null), SAVE_FAILED);
    setDraft(null);
  }
  return (
    <Stack gap="related">
      {thread && <TextField label={OPEN_THREADS} lines={2} focus value={thread.text} onChange={(text) => setDraft({ text })} />}
      {fact && (
        <>
          <TextField label="대상" placeholder="예: 이름이나 장소" value={fact.about} onChange={(about) => setDraft({ ...fact, about })} />
          <TextField label="항목" placeholder="예: 호칭" value={fact.field} onChange={(field) => setDraft({ ...fact, field })} />
          <TextField label="값" value={fact.value} onChange={(value) => setDraft({ ...fact, value })} />
        </>
      )}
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

// A record or a chapter as a passage of 지금까지: when and where over what happened, its key lines under it, then the
// way to its messages and to its own page, which holds the rest of it. A forgotten one is only read.
function RecordItem({ chat, item, name, latest, view, positions, onOpen, onFind }: { chat: string; item: MemoryRecord | Chapter; name: string; latest: boolean; view: MemoryView | null; positions: ReadonlyMap<string, number>; onOpen: () => void; onFind: (messages: string[]) => void }) {
  const store = useStore();
  const save = useAutosave<RecordPatch>(`record:${chat}:${item.id}`, (patch) => editRecord(store, chat, item.id, patch));
  const scene = recordScene(item);
  const tags = recordTags(item, view);
  return (
    <TimelineItem
      tone={item.forgotten ? 'muted' : 'plain'}
      head={
        (scene || latest || tags.length > 0) && (
          <>
            {scene}
            {latest && <Tag tone="accent">최근</Tag>}
            {tags.map((each) => (
              <Tag key={each}>{each}</Tag>
            ))}
          </>
        )
      }
      foot={
        <>
          <Place record={item} positions={positions} onFind={onFind} />
          {isChapter(item) && `기록 ${item.records.length}개`}
          <Button variant="link" size="xs" place label={`자세히 · ${name}`} onClick={onOpen}>
            자세히
          </Button>
        </>
      }
    >
      <LineField label={name} showLabel={false} breaks value={save.unsaved.what ?? item.what} placeholder="내용이 없어요" onChange={item.forgotten ? undefined : (what) => save.change({ what })} />
      {item.lines.map(({ speaker, text }, at) => (
        <Text key={at} variant="note">
          {speaker ? `${speaker}: ${text}` : text}
        </Text>
      ))}
    </TimelineItem>
  );
}

// Where a record's story stands, a way to its messages while any of them are here.
function Place({ record, positions, onFind }: { record: MemoryRecord | Chapter; positions: ReadonlyMap<string, number>; onFind: (messages: string[]) => void }) {
  const { words, there } = placeOf(record, positions);
  if (!there.length) return words;
  return (
    <Button variant="link" size="xs" onClick={() => onFind(there)}>
      {words}
    </Button>
  );
}
