import { FolderPlus } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import type { Card } from '../../engine/import/types';
import { lorebookFile, readLorebookText } from '../../engine/import/lorebook';
import type { Stored } from '../../model/kinds';
import type { Lore, LoreFolder, LoreOwner } from '../../model/library';
import { branchIds, loreTree, whenOf, whenPatch, type LoreBranch, type LoreIds } from '../../model/lore';
import { noteStep } from '../../runtime/diagnostics/auto-diagnosis';
import { lorebookOf } from '../../runtime/export/card-file';
import { sharedLoreScan } from '../../runtime/chat/chat-context';
import { addLore, addLoreFolder, editLore, importLore, loreFoldersOf, loreFolderRemoval, patchLore, removeLore, removeLoreFolder, removeLoreItems, renameLoreFolder, restoreLore, restoreLoreFolder, restoreLoreItems, setCharacterLoreScan, undoLorePatch } from '../../runtime/library/lore';
import type { ObjectStore } from '../../runtime/store/store';
import { useChildren, useSaves, useSettings, useStore, useStored } from '../session';
import { SHORTCUTS } from '../shortcuts';
import { useToast } from '../toast';
import { Button, ChipButton, ChoiceGroup, Divider, Empty, List, ListItem, Menu, MenuItem, MoreMenu, NumberInput, PhraseField, pickFiles, Section, SettingRow, Switch, TextField, type CodeAside, type CodeLanguage, type Marked, type NavBarProps } from '../ui';
import { ACTS, addOf, newOf } from './acts';
import { cbsLanguage } from './code/cbs';
import { useTrial } from './code/Trial';
import type { Defaults } from './code/variables';
import { DetailFold } from './DetailFold';
import { download, fileNamed } from './download';
import { folderWithInside, movedToFolder } from './folders/filing';
import { FolderMenu, MoveMenu, useNaming, type FolderActions } from './folders/FolderParts';
import { OpenRow, RowFoot, useOpenRows, useRowEdits, type RowEdits } from './OpenRows';
import { TranslatableField } from './TranslatableField';
import { withParticle } from './particles';
import { SLOT } from './prompt-words';
import { typedText, useTypedNumber } from './typed';
import { count, readCount, readOptional, reader } from './typedNumber';
import { useAutosave, useOptionalAutosave } from './useAutosave';
import { reportRemoval } from './useRemoval';
import { useSearch } from './useSearch';
import { useSelection } from './useSelection';
import { ALWAYS, OFF, CHAT_LORE, follows, LORE_WHEN, LORE_SCAN_WORDS, loreName, NAME, SAVE_FAILED, SCOPE, searchOf, LOREBOOK, FIELD_ERRORS, SECONDARY_KEYS, UNDO_FAILED } from './words';

type Position = Lore['position'];
const POSITIONS: { value: NonNullable<Position> | 'lorebook'; label: string }[] = [
  { value: 'lorebook', label: `${SLOT.lorebook.name} 블록` },
  { value: 'before_char', label: `${SLOT.description.name} 앞` },
  { value: 'after_char', label: `${SLOT.description.name} 뒤` },
];
const NO_FOLDER = '폴더 없음';
const ENTRY = '항목';
const NO_ENTRIES = '항목이 없어요.';

const entryCount = (count: number) => `${ENTRY} ${count}개`;

function deletedObject(entries: number, folders: number, branch?: LoreBranch) {
  const parts: string[] = [];
  if (entries) parts.push(entryCount(entries));
  if (folders) {
    if (!branch) parts.push(`폴더 ${folders}개`);
    else parts.unshift(branch.folder ? folderWithInside(branch.name, folders - 1) : `'${branch.name}' 안의 폴더 ${folders}개`);
  }
  if (!parts.length) return null;
  const object = parts.reduce((a, b) => `${withParticle(a, '과/와')} ${b}`);
  return withParticle(object, '을/를');
}

const readNumber = (draft: string) => readOptional(draft, false);
// undefined: empty, which follows the account's value.
const readOwnCount = reader((draft) => (draft.trim() === '' ? undefined : readCount(draft)), readCount.error);

type Scan = Card['loreSettings'];

// A character's own scan settings, each over the account's in 설정 › 채팅 (runtime/chat/chat-context loreScanOf).
function LoreScanFold({ id }: { id: string }) {
  const store = useStore();
  // Subscribed for sharedLoreScan, which reads the account's from the store.
  useSettings();
  const stored = useStored('character', id);
  const save = useAutosave<Scan>(`character-lore-scan:${id}`, (change) => setCharacterLoreScan(store, id, change));
  if (!stored) return null;
  const own: Scan = { ...stored.value.card.loreSettings, ...save.unsaved };
  const shared = sharedLoreScan(store);
  const flag = (key: 'recursive' | 'fullWordMatching') => {
    const { label, help } = LORE_SCAN_WORDS[key];
    const change = (choice: 'default' | 'on' | 'off') => {
      const patch: Partial<Scan> = {};
      patch[key] = choice === 'default' ? null : choice === 'on';
      save.change(patch);
    };
    return (
      <SettingRow
        label={label}
        help={help}
        changed={own[key] !== null}
        control={
          <ChoiceGroup
            layout="fit"
            label={label}
            options={[
              { value: 'default', label: `${follows(SCOPE.default)} (${shared[key] ? '켜짐' : OFF})` },
              { value: 'on', label: '켜기' },
              { value: 'off', label: '끄기' },
            ]}
            value={own[key] === null ? 'default' : own[key] ? 'on' : 'off'}
            onChange={change}
          />
        }
      />
    );
  };
  const amount = (key: 'tokenBudget' | 'scanDepth') => (
    <OwnScanNumber key={key} field={key} own={own[key]} shared={shared[key]} onChange={(value) => save.change(key === 'tokenBudget' ? { tokenBudget: value } : { scanDepth: value })} />
  );
  return (
    <DetailFold set={Object.values(own).filter((value) => value !== null).length}>
      {amount('tokenBudget')}
      {flag('recursive')}
      {amount('scanDepth')}
      {flag('fullWordMatching')}
    </DetailFold>
  );
}

function OwnScanNumber({ field, own, shared, onChange }: { field: 'tokenBudget' | 'scanDepth'; own: number | null; shared: number; onChange: (value: number | null) => void }) {
  const { label, help, unit, amount } = LORE_SCAN_WORDS[field];
  const typed = useTypedNumber(readOwnCount, own ?? undefined, { onChange: (value) => onChange(value ?? null) });
  return (
    <SettingRow
      label={label}
      help={`${help} 비워 두면 공용 설정(${amount(count(shared))})을 사용해요.`}
      changed={own !== null}
      error={typed.error}
      control={<NumberInput label={label} unit={unit} value={typed.text} invalid={typed.error !== undefined} placeholder={count(shared)} onChange={typed.change} />}
    />
  );
}

function ownerName(store: ObjectStore, { kind, id }: LoreOwner): string {
  switch (kind) {
    case 'character':
      return store.get('character', id)?.value.card.name ?? '';
    case 'module':
      return store.get('module', id)?.value.name ?? '';
    case 'chat':
      return store.get('chat', id)?.value.title ?? '';
  }
}

// An owner's lorebook folders, which hold no folders.
function useLoreFolders(owner: LoreOwner): FolderActions {
  const store = useStore();
  const toast = useToast();
  return {
    deepest: 1,
    create: (name) => toast.settled(addLoreFolder(store, owner, name), SAVE_FAILED),
    rename: (id, name) => toast.settled(renameLoreFolder(store, owner, id, name), SAVE_FAILED),
    remove: (folder) => {
      const removal = loreFolderRemoval(store, owner, folder.id);
      if (!removal) return false;
      toast.settled(removeLoreFolder(store, owner, removal), '폴더를 삭제하지 못했어요.');
      const held = removal.entries.length;
      toast.undoable(`'${folder.name}' 폴더를 삭제했어요.`, () => restoreLoreFolder(store, owner, removal), held > 0 ? `항목 ${held}개는 폴더 밖으로 꺼냈어요.` : undefined);
      return true;
    },
  };
}

const entryKey = (id: string) => `lore:${id}`;

type PageProps = {
  owner: LoreOwner;
  folders: LoreFolder[];
  variables?: Defaults;
  drill: boolean;
  open: string | null;
  onOpen: (id: string | null) => void;
};

function useEntry(stored: Stored<'lore'> | null, rows: RowEdits) {
  const store = useStore();
  const save = useOptionalAutosave<Lore>(stored && entryKey(stored.id), (patch) => editLore(store, stored!.id, patch));
  if (!stored || !save) return null;
  const { id } = stored;
  const shown = { ...stored.value, ...save.unsaved };
  const remove = () => void rows.remove({ id, noun: ENTRY, name: loreName(shown.name), task: () => removeLore(store, id), queue: save.remove, restore: (removed) => restoreLore(store, removed) });
  return { id, shown, save, remove };
}

export function useLorePage({ owner, folders, variables, drill, open, onOpen }: PageProps) {
  const stored = useStored('lore', drill && open ? open : null);
  const inline = useOpenRows();
  const setOpen = (id: string, on: boolean) => {
    if (!drill) inline.setOpen(id, on);
    else if (on) onOpen(id);
  };
  const rows = useRowEdits(setOpen);
  const page = useEntry(stored?.parent === owner.id ? stored : null, rows);
  const head: NavBarProps | undefined = page ? {
    title: page.shown.name,
    rename: {
      label: NAME,
      placeholder: loreName(''),
      blank: `비워 두면 '${loreName('')}'으로 표시돼요.`,
      focus: rows.added === page.id,
      onChange: (name) => page.save.change({ name }),
    },
    description: folders.find(({ id }) => id === page.shown.folder)?.name,
    status: page.save.words,
    backLabel: owner.kind === 'chat' ? CHAT_LORE : LOREBOOK,
    onBack: () => onOpen(null),
    menu: {
      of: ENTRY,
      items: (
        <MenuItem
          icon={ACTS.remove.icon}
          label={ACTS.remove.label}
          tone="warn"
          onClick={() => {
            page.remove();
            onOpen(null);
          }}
        />
      ),
    },
  } : undefined;
  const body = <LoreEditor owner={owner} folders={folders} variables={variables} drill={drill} page={page} rows={{ ...rows, isOpen: inline.isOpen, setOpen }} />;
  return { head, body };
}

type Rows = RowEdits & ReturnType<typeof useOpenRows>;
type EditorProps = Pick<PageProps, 'owner' | 'folders' | 'variables' | 'drill'> & { page: ReturnType<typeof useEntry>; rows: Rows };

function LoreEditor({ owner, folders, variables, drill, page, rows }: EditorProps) {
  const store = useStore();
  const trial = useTrial(owner, variables);
  const language = useMemo(() => cbsLanguage({ variables: trial.variables }), [trial.variables]);
  const fields = { folders, language, trial: trial.cbs };
  const entries = useChildren('lore', owner.id);
  const tree = useMemo(() => loreTree(entries, folders), [entries, folders]);
  const branches = useOpenRows();
  const folderActions = useLoreFolders(owner);
  const naming = useNaming(folderActions);
  const saves = useSaves();
  const toast = useToast();
  const selection = useSelection(entries);
  const { picked } = selection;
  const search = useSearch(entries, searchOf(LOREBOOK), ({ value }) => [loreName(value.name), ...value.keys], { content: ({ value }) => value.content });

  // Refs attach before the panel resets its scroll. A folded or filtered row has no button to return to.
  const last = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    last.current = page?.id;
  }, [page?.id]);

  if (page) return <EntryFields key={page.id} {...fields} page shown={page.shown} change={page.save.change} />;

  function add(folder: string | null) {
    if (folder !== null) branches.setOpen(folder, true);
    if (!drill) {
      search.clear();
      selection.clear();
    }
    void rows.add(ENTRY, (id) => addLore(store, owner.id, folder, id));
  }

  async function flush(ids: readonly string[]) {
    const saved = await Promise.all(ids.map((id) => saves.flush(entryKey(id))));
    if (!saved.includes(false)) return true;
    noteStep('lore-save:failed', ids.length);
    return false;
  }

  function focusMenu() {
    selection.starter.current?.focus({ preventScroll: true });
  }

  async function deleteItems({ entries, folders }: LoreIds, act: 'delete' | 'clear' | 'branch', branch?: LoreBranch) {
    selection.clear();
    if (branch) focusMenu();
    if (!(await flush(entries))) return;
    // An edit that waited until now may have moved an entry out of the folder.
    const inside = branch ? entries.filter((id) => folders.includes(store.get('lore', id)?.value.folder ?? '')) : entries;
    const { removed, failure } = await removeLoreItems(store, owner, { entries: inside, folders }, act);
    const object = deletedObject(removed.entries.length, removed.folders.length, branch);
    reportRemoval(toast, failure, object, () => restoreLoreItems(store, owner, removed));
  }

  async function changePicked(act: 'switch' | 'move', patch: Partial<Lore>, done: (object: string) => string) {
    const ids = [...picked!];
    selection.clear();
    if (!(await flush(ids))) return;
    const { changed, failure } = await patchLore(store, ids, patch, act);
    if (failure) toast.failed(failure, '항목을 바꾸지 못했어요.');
    if (changed.length) toast.undoable(done(withParticle(entryCount(changed.length), '을/를')), () => undoLorePatch(store, changed, patch, act));
  }

  async function undoImport(ids: LoreIds) {
    if (!(await flush(ids.entries))) return;
    const { failure } = await removeLoreItems(store, owner, ids, 'unimport');
    if (failure) toast.failed(failure, UNDO_FAILED);
  }

  async function importFile(file: File) {
    const read = readLorebookText(await file.text());
    if (!read) return toast.error('로어북 파일이 아니에요.', { detail: 'Risu, SillyTavern, NovelAI의 로어북 JSON 파일을 가져올 수 있어요.' });
    if (read.lore.length === 0) return toast.error('가져올 항목이 없는 파일이에요.');
    const imported = await importLore(store, owner, read.lore, read.loreFolders);
    if (!imported.ok) return toast.failed(imported, '가져오지 못했어요.');
    const folderCount = imported.data.folders.length;
    toast.undoable(`${entryCount(read.lore.length)}를 가져왔어요.`, () => void undoImport(imported.data), folderCount > 0 ? `폴더 ${folderCount}개도 함께 만들었어요.` : undefined);
  }

  async function exportFile() {
    if (!(await flush(entries.map(({ id }) => id)))) return;
    const name = ownerName(store, owner);
    const { lore, loreFolders } = lorebookOf(store, owner.id, folders);
    download(fileNamed(`${name} 로어북`, '로어북', 'json'), new Blob([JSON.stringify(lorebookFile(name, lore, loreFolders), null, 2)], { type: 'application/json' }));
  }

  const entryRows = (list: readonly Stored<'lore'>[]) =>
    list.map((entry) => (
      <EntryRow
        key={entry.id}
        {...fields}
        ref={(button) => {
          if (!button || last.current !== entry.id) return;
          requestAnimationFrame(() => {
            if (!button.isConnected) return;
            button.focus({ preventScroll: true });
            button.scrollIntoView({ block: 'nearest' });
          });
        }}
        stored={entry}
        snippet={search.snippets.get(entry)}
        rows={rows}
        open={drill ? undefined : rows.isOpen(entry.id)}
        picked={picked?.has(entry.id)}
        onPick={() => selection.toggle(entry.id)}
      />
    ));

  function groupPick(level: LoreBranch, picked: ReadonlySet<string>) {
    const { entries: ids } = branchIds(level);
    return {
      label: `${level.name} 항목 모두 선택`,
      ticked: ids.filter((id) => picked.has(id)).length,
      rows: ids.length,
      onChange: (on: boolean) => {
        const next = new Set(picked);
        for (const id of ids) {
          if (on) next.add(id);
          else next.delete(id);
        }
        selection.all(next);
      },
    };
  }

  function branch(level: LoreBranch): ReactNode {
    const { key, name, folder, count, inside, entries } = level;
    const expanded = branches.isOpen(key);
    const removeAll = () => void deleteItems(branchIds(level), 'branch', level);
    const menu = folder ? (
      <FolderMenu actions={folderActions} folder={folder} depth={1} onName={naming.name} onRemoved={focusMenu} onRemoveAll={count || inside.length ? removeAll : undefined}>
        <MenuItem icon={ACTS.create.icon} label={addOf(ENTRY)} onClick={() => add(folder.id)} />
      </FolderMenu>
    ) : <FolderMenu level={name} onRemoveAll={removeAll} />;
    return (
      <ListItem
        key={key}
        folder
        title={name}
        note={`${count}개`}
        expanded={expanded}
        onClick={() => branches.setOpen(key, !expanded)}
        {...(picked ? { groupPick: groupPick(level, picked) } : { control: menu })}
      >
        {expanded && (
          <>
            {inside.map(branch)}
            {entryRows(entries)}
            {!inside.length && !entries.length && <ListItem tone="muted" title={NO_ENTRIES} />}
          </>
        )}
      </ListItem>
    );
  }

  const title = owner.kind === 'chat' ? ENTRY : LOREBOOK;
  const empty = entries.length === 0 && folders.length === 0;
  const actions = (
    <>
      <Button variant="secondary" icon={ACTS.create.icon} onClick={() => add(null)}>{addOf(ENTRY)}</Button>
      <MoreMenu ref={selection.starter} of={LOREBOOK}>
        {entries.length > 0 && <MenuItem icon={ACTS.pick.icon} label={picked ? '완료' : ACTS.pick.label} onClick={picked ? selection.clear : selection.start} />}
        <MenuItem icon={FolderPlus} label={newOf('폴더')} onClick={() => naming.name({ id: null, name: '' })} />
        <MenuItem icon={ACTS.import.icon} label={ACTS.import.label} onClick={() => pickFiles('.json,.lorebook,application/json', false, ([file]) => void importFile(file!))} />
        {entries.length > 0 && <MenuItem icon={ACTS.export.icon} label={ACTS.export.label} onClick={() => void exportFile()} />}
        {!empty && (
          <>
            <Divider variant="menu" />
            <MenuItem
              {...ACTS.removeAll}
              tone="warn"
              onClick={() => void deleteItems({ entries: entries.map(({ id }) => id), folders: folders.map(({ id }) => id) }, 'clear')}
            />
          </>
        )}
      </MoreMenu>
    </>
  );
  const listed = empty ? (
    <Empty variant="section">{NO_ENTRIES}</Empty>
  ) : (
    <List tree places={drill} label="로어북 항목">
      {entryRows(tree.loose)}
      {tree.folders.map(branch)}
    </List>
  );
  return (
    <Section title={title} note={`${entries.length}개`} action={actions} help={{ text: `대화에 키워드가 나오면 그 항목의 내용이 프롬프트에 들어가요.${owner.kind === 'chat' ? ' 현재 채팅에서만 사용돼요.' : ''}`, demo: { name: 'lorebook' } }}>
      {search.field}
      {search.shown(listed, (found) => (
        <List tree places={drill} label="찾은 로어북 항목">{entryRows(found)}</List>
      ))}
      {picked && selection.bar(
        { counted: (count) => `${count}개`, every: search.found.map(({ id }) => id) },
        <>
          {folders.length > 0 && (
            <MoveMenu
              label="옮기기"
              disabled={!picked.size}
              folders={folders}
              onPick={(to) => void changePicked('move', { folder: to?.id ?? null }, (object) => movedToFolder(object, to))}
            />
          )}
          <Menu place="above-end" label="선택한 항목 바꾸기" trigger={(opener) => <Button variant="secondary" size="sm" disabled={picked.size === 0} {...opener}>바꾸기</Button>}>
            {LORE_WHEN.map((choice) => (
              <MenuItem key={choice.value} label={choice.label} disabled={!entries.some(({ id, value }) => picked.has(id) && whenOf(value) !== choice.value)} onClick={() => void changePicked('switch', whenPatch(choice.value), (object) => `${object} ${choice.done}.`)} />
            ))}
          </Menu>
          <Button variant="danger" size="sm" disabled={picked.size === 0} onClick={() => void deleteItems({ entries: [...picked], folders: [] }, 'delete')}>{ACTS.remove.label}</Button>
        </>,
      )}
      {owner.kind === 'character' && <LoreScanFold id={owner.id} />}
      {naming.dialog}
    </Section>
  );
}

// The entry's form over one not stored yet (로어북에 추가), with its owner's trial beside its text.
export function LoreDraft({ owner, entry, onChange }: { owner: LoreOwner; entry: Lore; onChange: (patch: Partial<Lore>) => void }) {
  const store = useStore();
  const trial = useTrial(owner);
  const language = useMemo(() => cbsLanguage({ variables: trial.variables }), [trial.variables]);
  return <EntryFields shown={entry} folders={loreFoldersOf(store, owner.id)} language={language} trial={trial.cbs} change={onChange} />;
}

type RowProps = Pick<FieldsProps, 'folders' | 'language' | 'trial'> & {
  ref: Ref<HTMLButtonElement>;
  stored: Stored<'lore'>;
  snippet?: Marked;
  rows: Rows;
  open: boolean | undefined;
  picked: boolean | undefined;
  onPick: () => void;
};

function EntryRow({ ref, stored, snippet, rows, open, picked, onPick, ...fields }: RowProps) {
  const { id, shown, save, remove } = useEntry(stored, rows)!;
  const when = whenOf(shown);
  const keys = shown.keys.filter((key) => key.trim());
  const others = keys.filter((key) => key !== shown.name).join(', ');
  return (
    <OpenRow
      ref={ref}
      title={loreName(shown.name)}
      description={snippet ?? (others || (when === 'keys' && !keys.length ? '키워드 없음' : undefined))}
      tag={when === 'always' ? ALWAYS : when === 'off' ? OFF : null}
      tagTone={when === 'always' ? 'accent' : 'faint'}
      tone={when === 'off' ? 'muted' : undefined}
      open={open}
      onOpen={(on) => rows.setOpen(id, on)}
      opening={rows.opening(id)}
      picked={picked}
      onPick={onPick}
    >
      <EntryFields {...fields} shown={shown} change={save.change} />
      <RowFoot noun={ENTRY} words={save.words} onRemove={remove} />
    </OpenRow>
  );
}

type FieldsProps = {
  page?: boolean;
  shown: Lore;
  folders: LoreFolder[];
  language: CodeLanguage;
  trial: (text: string) => CodeAside;
  change: (patch: Partial<Lore>, valid?: boolean) => void;
};

function EntryFields({ page = false, shown, folders, language, trial, change }: FieldsProps) {
  const [typed, setTyped] = useState<{ order?: string; priority?: string }>({});
  const order = typedText(typed.order, (draft) => readNumber(draft) ?? null, shown.insertionOrder, String);
  const priority = typedText(typed.priority, readNumber, shown.priority ?? undefined, (value) => (value === undefined ? '' : String(value)));
  const orderValid = typeof readNumber(order) === 'number';
  const priorityValid = readNumber(priority) !== null;
  const folder = folders.find(({ id }) => id === shown.folder);

  function changeOrder(draft: string) {
    setTyped((current) => ({ ...current, order: draft }));
    const value = readNumber(draft);
    change({ insertionOrder: value ?? 0 }, typeof value === 'number');
  }

  function changePriority(draft: string) {
    setTyped((current) => ({ ...current, priority: draft }));
    const value = readNumber(draft);
    change({ priority: value ?? null }, value !== null);
  }

  const toggle = (field: 'selective' | 'useRegex' | 'caseSensitive', label: string, help?: string) => (
    <SettingRow label={label} help={help} control={<Switch label={label} checked={shown[field]} onChange={(on) => change({ [field]: on })} />} />
  );

  const when = whenOf(shown);
  const keys = when === 'keys';
  const phrases = { exact: shown.useRegex, placeholder: '키워드 입력 후 Enter' };
  const set = [keys && shown.selective, keys && shown.useRegex, keys && shown.caseSensitive, shown.priority !== null, shown.position !== null].filter(Boolean).length;
  return (
    <>
      {!page && <TextField label={NAME} value={shown.name} onChange={(name) => change({ name })} />}
      <ChoiceGroup label="언제 넣을지" layout="segmented" options={LORE_WHEN} value={when} onChange={(choice) => change(whenPatch(choice))} />
      {keys && <PhraseField label="키워드" {...phrases} phrases={shown.keys} onChange={(keys) => change({ keys })} />}
      <TranslatableField label="내용" lines={page ? 12 : 8} fill={page} expand={SHORTCUTS.bigEdit.keys} language={language} aside={trial} value={shown.content} onChange={(content) => change({ content })} help="@@로 시작하는 줄은 삽입 방식을 정하는 명령이에요. 예: @@depth 0" />
      <DetailFold set={set}>
        {keys && (
          <>
            {toggle('selective', `${SECONDARY_KEYS} 사용`, `키워드 하나와 ${SECONDARY_KEYS} 하나가 함께 나와야 프롬프트에 들어가요.`)}
            {shown.selective && (
              <SettingRow label={SECONDARY_KEYS} wide control={<PhraseField {...phrases} label={SECONDARY_KEYS} phrases={shown.secondaryKeys} onChange={(secondaryKeys) => change({ secondaryKeys })} />} />
            )}
            {toggle('useRegex', '정규식 사용', '키워드를 /패턴/ 또는 /패턴/플래그 형식의 정규식으로 인식해요.')}
            {toggle('caseSensitive', '대소문자 구분')}
          </>
        )}
        <SettingRow
          label="순서"
          help="숫자가 클수록 프롬프트 뒤쪽에 들어가요."
          error={orderValid ? undefined : FIELD_ERRORS.number}
          control={<NumberInput label="순서" value={order} invalid={!orderValid} onChange={changeOrder} />}
        />
        <SettingRow
          label="우선순위"
          help="로어북 최대 분량을 넘으면 숫자가 큰 항목부터 먼저 넣어요."
          changed={shown.priority !== null}
          error={priorityValid ? undefined : FIELD_ERRORS.number}
          control={<NumberInput label="우선순위" value={priority} placeholder="순서와 같음" invalid={!priorityValid} onChange={changePriority} />}
        />
        <SettingRow
          label="위치"
          help={`${SLOT.lorebook.name}을 프롬프트의 ${SLOT.lorebook.name} 블록에 넣을지, 아니면 ${SLOT.description.name} 블록의 맨 앞이나 맨 뒤에 넣을지 정해요.`}
          control={<ChoiceGroup layout="fit" label="위치" options={POSITIONS} value={shown.position ?? 'lorebook'} onChange={(value) => change({ position: value === 'lorebook' ? null : value })} />}
        />
        {folders.length > 0 && (
          <SettingRow
            label="폴더"
            control={
              <Menu place="below-end" label="폴더" trigger={(opener) => <ChipButton variant="field" label={folder?.name ?? NO_FOLDER} title="폴더" {...opener} />}>
                <MenuItem label={NO_FOLDER} checked={!folder} onClick={() => change({ folder: null })} />
                {folders.map((each) => (
                  <MenuItem key={each.id} label={each.name} checked={each.id === folder?.id} onClick={() => change({ folder: each.id })} />
                ))}
              </Menu>
            }
          />
        )}
      </DetailFold>
    </>
  );
}
