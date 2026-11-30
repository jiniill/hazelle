import { ChevronDown, ChevronUp, type LucideIcon } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState, type FragmentInstance, type ReactNode, type Ref } from 'react';
import type { Pack, RegexScript, Trigger } from '../../engine/import/types';
import { checkScript, type ScriptCheck } from '../../engine/regex/scripts';
import type { ApiResult } from '../../runtime/api';
import { addLua, addRegex, editRegex, editTrigger, moveScript, neighbour, removeScript, restoreScript, sampleScript, setScriptOff, type RemovedScript, type ScriptList } from '../../runtime/library/pack';
import type { PackOwner } from '../../model/library';
import { useSession, useStore } from '../session';
import { SHORTCUTS } from '../shortcuts';
import { useToast } from '../toast';
import { Button, ChoiceGroup, Disclosure, Empty, IconButton, List, Row, Section, SettingGroup, SettingRow, Stack, Switch, Text, TextField, type CodeLanguage } from '../ui';
import { cbsLanguage } from './code/cbs';
import { luaLanguage } from './code/lua';
import { useTrial } from './code/Trial';
import type { Defaults } from './code/variables';
import { ACTS, addOf } from './acts';
import { choices } from './reading';
import { OpenRow, RowFoot, useRowEdits, type RowEdits } from './OpenRows';
import { useAutosave } from './useAutosave';
import { useSearch } from './useSearch';
import { COMMAND, NAME, SAVE_FAILED, scriptName, SCRIPTS, STAGES, TRIAL } from './words';

type Lua = Extract<Trigger, { kind: 'lua' }>;
type Blocks = Extract<Trigger, { kind: 'blocks' }>;

const STAGE_OPTIONS = choices(STAGES);
const CHECKS: Record<ScriptCheck, string> = { empty: '패턴 없음', invalid: '패턴 오류', unsupported: '지원하지 않음' };
const ON: Record<string, string> = { start: '채팅 시작', input: STAGES.input, output: STAGES.output, manual: '버튼' };
const OFF = '꺼짐';
const ADDED: Record<ScriptList, string> = { regex: SCRIPTS.regex, triggers: 'Lua' };

// The list holding the script open; none where the id names none, such as a script deleted, and then the lists show.
const scriptList = (pack: Pick<Pack, 'regex' | 'triggers'>, open: string | null) => (open === null ? undefined : (['regex', 'triggers'] as const).find((list) => pack[list].some((script) => script.id === open)));

type Props = { owner: PackOwner; pack: Pack; open: string | null; onOpen: (id: string | null) => void; status?: readonly string[]; variables?: Defaults };

// open: the one script open, which the caller holds. In a drill it stands alone, and back is then the caller's head's
// back, to the lists; the caller picks only the frame. status uses character card.regex ids; variables feeds editor
// completion.
export function scriptsPage({ drill, ...props }: Props & { drill: boolean }) {
  const alone = drill ? scriptList(props.pack, props.open) : undefined;
  return { back: alone && { onBack: () => props.onOpen(null), backLabel: SCRIPTS.list }, body: <ScriptsEditor {...props} alone={alone} /> };
}

function ScriptsEditor({ owner, pack, alone, open, onOpen, status = [], variables }: Props & { alone: ScriptList | undefined }) {
  const store = useStore();
  const { scriptPreview } = useSession();
  const trial = useTrial(owner, variables);
  const lua = useMemo(() => luaLanguage((code) => scriptPreview.check(code), trial.variables), [scriptPreview, trial.variables]);
  const replacement = useMemo(() => cbsLanguage({ variables: trial.variables, placeholder: 'data' }), [trial.variables]);
  // A deleted script shows closed, since the open id then names none; closing it would land after the delete, when the
  // user may have left the page.
  const rows = useRowEdits((id, on) => on && onOpen(id));
  // Lua code typed and not applied yet, by script; it goes when the editor does.
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(() => new Map());
  const add = (list: ScriptList) => rows.add(ADDED[list], (id) => (list === 'regex' ? addRegex : addLua)(store, owner, id));

  const draft = (id: string, code: string) => setDrafts((current) => new Map(current).set(id, code));
  // Code typed while 적용 was on its way stays a draft.
  const applied = (id: string, code: string) =>
    setDrafts((current) => {
      if (current.get(id) !== code) return current;
      const next = new Map(current);
      next.delete(id);
      return next;
    });

  const item = (list: ScriptList, id: string, page: boolean) => {
    const place = pack[list].findIndex((script) => script.id === id);
    const shared = { owner, pack, place, page, opening: rows.opening(id), open: page || open === id, onOpen: (on: boolean) => onOpen(on ? id : null), drop: rows.remove };
    if (list === 'regex') return <RegexItem key={id} {...shared} script={pack.regex[place]!} status={status.includes(id)} searched={search.words !== ''} language={replacement} />;
    const trigger = pack.triggers[place]!;
    return trigger.kind === 'lua' ? <LuaItem key={id} {...shared} trigger={trigger} language={lua} trial={trial.lua} draft={drafts.get(id) ?? null} onDraft={(code) => draft(id, code)} onApplied={(code) => applied(id, code)} /> : <BlocksItem key={id} {...shared} trigger={trigger} />;
  };

  const search = useSearch(
    [...pack.regex.map((script) => ({ list: 'regex' as const, id: script.id, texts: [script.name, script.find] })), ...pack.triggers.map((trigger) => ({ list: 'triggers' as const, id: trigger.id, texts: [trigger.name, trigger.kind === 'lua' ? trigger.code : ''] }))],
    `${SCRIPTS.part} 검색`,
    ({ texts }) => texts,
  );
  if (alone) return item(alone, open!, true);

  const lists = (
    <>
      <Section title={SCRIPTS.regex} note={`${pack.regex.length}개`}>
        <Stack gap="related">
          {pack.regex.length === 0 && <Empty variant="section">{`${SCRIPTS.regex}이 없어요.`}</Empty>}
          {STAGE_OPTIONS.map(({ value: stage, label }) => {
            const staged = pack.regex.filter((script) => script.stage === stage);
            return (
              staged.length > 0 && (
                <Section key={stage} level={3} title={label} note={staged.length < pack.regex.length ? `${staged.length}개` : undefined}>
                  <List box label={`${label} ${SCRIPTS.regex}`}>{staged.map(({ id }) => item('regex', id, false))}</List>
                </Section>
              )
            );
          })}
        </Stack>
      </Section>
      <Section title={SCRIPTS.triggers} note={`${pack.triggers.length}개`}>
        {pack.triggers.length > 0 ? (
          <List box label={SCRIPTS.triggers}>{pack.triggers.map(({ id }) => item('triggers', id, false))}</List>
        ) : (
          <Empty variant="section">{`${SCRIPTS.triggers}가 없어요.`}</Empty>
        )}
      </Section>
    </>
  );
  // The search box keeps its place whether it shows what it found or the lists, so typing in it never moves it.
  return (
    <>
      <Row kind="toolbar">
        {search.field}
        {(['regex', 'triggers'] as const).map((list) => (
          <Button key={list} variant="secondary" size="sm" icon={ACTS.create.icon} onClick={() => void add(list)}>
            {addOf(ADDED[list])}
          </Button>
        ))}
      </Row>
      {search.shown(lists, (found) => (
        <List box label={`찾은 ${SCRIPTS.part}`}>
          {found.map(({ list, id }) => item(list, id, false))}
        </List>
      ))}
    </>
  );
}

type ItemProps = { owner: PackOwner; pack: Pack; place: number; page: boolean; opening: Ref<FragmentInstance> | undefined; open: boolean; onOpen: (open: boolean) => void; drop: RowEdits['remove'] };

function Item({ page, opening, open, onOpen, title, tag, note, children }: Pick<ItemProps, 'page' | 'opening' | 'open' | 'onOpen'> & { title: string; tag: string | null; note?: string; children: ReactNode }) {
  if (page)
    return (
      <Section title={title} seek>
        <Fragment ref={opening}>{children}</Fragment>
      </Section>
    );
  return (
    <OpenRow title={title} note={note} tag={tag} open={open} onOpen={onOpen} opening={opening}>
      {children}
    </OpenRow>
  );
}

type Removal = Promise<ApiResult<RemovedScript>>;

function useScriptActions({ owner, pack, drop }: ItemProps, list: ScriptList, script: { id: string; off?: true }, name: string, remove: (task: () => Removal) => Promise<Awaited<Removal> | null>) {
  const store = useStore();
  const toast = useToast();
  const move = (by: -1 | 1, icon: LucideIcon, label: string) => {
    const past = neighbour(pack, list, script.id, by);
    return <IconButton icon={icon} size="sm" label={label} disabled={past === null} onClick={() => toast.settled(moveScript(store, owner, list, script.id, by, past!), SAVE_FAILED)} />;
  };
  return (words: string | undefined) => (
    <>
      <SettingGroup label="켬">
        <SettingRow label="켬" control={<Switch label="켬" checked={!script.off} onChange={(on) => toast.settled(setScriptOff(store, owner, list, script.id, !on), SAVE_FAILED)} />} />
      </SettingGroup>
      <RowFoot noun={SCRIPTS[list]} words={words} onRemove={() => void drop({ id: script.id, noun: SCRIPTS[list], name, task: () => removeScript(store, owner, list, script.id), queue: remove, restore: (removed) => restoreScript(store, owner, removed) })}>
        {move(-1, ChevronUp, '위로')}
        {move(1, ChevronDown, '아래로')}
      </RowFoot>
    </>
  );
}

function RegexItem(props: ItemProps & { script: RegexScript; status: boolean; searched: boolean; language: CodeLanguage }) {
  const { owner, place, script, status, searched, language } = props;
  const store = useStore();
  const save = useAutosave<RegexScript>(`script:${owner.id}:${script.id}`, (patch) => editRegex(store, owner, script.id, patch));
  const shown: RegexScript = { ...script, ...save.unsaved };
  const name = scriptName(shown.name, 'regex', place);
  const check = checkScript(shown);
  const actions = useScriptActions(props, 'regex', script, name, save.remove);
  const [sample, setSample] = useState('');
  const tried = useTried(owner, shown, sample);
  const tag = shown.off ? OFF : check ? CHECKS[check] : status ? '상태창' : null;
  return (
    <Item {...props} title={name} tag={tag} note={searched ? STAGES[shown.stage] : undefined}>
      <TextField label={NAME} value={shown.name} onChange={(value) => save.change({ name: value })} />
      <ChoiceGroup label="단계" showLabel layout="segmented" options={STAGE_OPTIONS} value={shown.stage} onChange={(stage) => save.change({ stage })} />
      <TextField label="패턴" kind="key" lines={2} value={shown.find} onChange={(find) => save.change({ find })} error={check === 'invalid' ? '패턴 형식이 맞지 않아요.' : undefined} />
      <TextField
        label="바꿀 텍스트"
        kind="key"
        lines={6}
        expand={SHORTCUTS.bigEdit.keys}
        language={language}
        value={shown.replace}
        onChange={(replace) => save.change({ replace })}
        error={check === 'unsupported' ? '@@emo는 지원하지 않아요.' : undefined}
      />
      <Disclosure label="고급">
        <TextField label="플래그" kind="key" value={shown.flags ?? ''} placeholder="g" onChange={(flags) => save.change({ flags: flags || null })} />
      </Disclosure>
      <Disclosure label={TRIAL.name}>
        <Stack gap="related">
          <TextField label="예시 텍스트" lines={3} value={sample} onChange={setSample} />
          <TextField label="결과" kind="key" lines={3} readOnly help={`${COMMAND}는 채팅에서 실제 값으로 바뀌어요.`} value={sample && (tried ?? '')} onChange={() => {}} error={sample && tried === null ? TRIAL.failed : undefined} />
        </Stack>
      </Disclosure>
      {actions(save.words)}
    </Item>
  );
}

// 시험해 보기's latest answer: undefined before the first, null when the worker could not give one.
function useTried(owner: PackOwner, script: RegexScript, text: string) {
  const store = useStore();
  const [tried, setTried] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!text) return;
    const stop = new AbortController();
    void sampleScript(store, owner, script, text, stop.signal).then((answer) => {
      if (answer.ok) setTried(answer.data);
      else if (answer.error !== 'stopped') setTried(null);
    });
    return () => stop.abort();
  }, [store, owner.id, script.id, script.find, script.replace, script.flags, script.stage, text]);
  return tried;
}

// Its code is stored only on 적용, never as it is typed, since a chat beside it runs what is stored.
function LuaItem(props: ItemProps & { trigger: Lua; language: CodeLanguage; trial: ReturnType<typeof useTrial>['lua']; draft: string | null; onDraft: (code: string) => void; onApplied: (code: string) => void }) {
  const { owner, place, trigger, language, trial, draft, onDraft, onApplied } = props;
  const store = useStore();
  const save = useAutosave<Lua>(`script:${owner.id}:${trigger.id}`, (patch) => editTrigger(store, owner, trigger.id, patch));
  const shown: Lua = { ...trigger, ...save.unsaved };
  const name = scriptName(shown.name, 'triggers', place);
  const actions = useScriptActions(props, 'triggers', trigger, name, save.remove);
  const code = draft ?? shown.code;
  const pending = draft !== null && draft !== shown.code;

  async function apply() {
    if (await save.save({ code })) onApplied(code);
  }

  const tag = shown.off ? OFF : pending ? '적용 전' : !shown.code.trim() ? '코드 없음' : null;
  return (
    <Item {...props} title={name} tag={tag}>
      <TextField label={NAME} value={shown.name} onChange={(value) => save.change({ name: value })} />
      <TextField label="코드" kind="key" lines={20} expand={SHORTCUTS.bigEdit.keys} language={language} aside={trial({ ...trigger, owner })} value={code} onChange={onDraft} />
      {(shown.conditions.length > 0 || shown.effects.length > 0) && <Steps trigger={shown} />}
      <Row kind="actions">
        <Button variant="primary" size="sm" disabled={!pending} onClick={() => void apply()}>
          적용
        </Button>
      </Row>
      {actions(save.words)}
    </Item>
  );
}

// Read only but for its order, its switch and its delete.
function BlocksItem(props: ItemProps & { trigger: Blocks }) {
  const { trigger, place } = props;
  const name = scriptName(trigger.name, 'triggers', place);
  const actions = useScriptActions(props, 'triggers', trigger, name, (task) => task());
  return (
    <Item {...props} title={name} tag={trigger.off ? OFF : null} note={ON[trigger.on] ?? trigger.on}>
      <Steps trigger={trigger} />
      {actions(undefined)}
    </Item>
  );
}

// Kept as imported and written back on export; this screen does not edit them.
function Steps({ trigger }: { trigger: Trigger }) {
  return <Text variant="note">{`조건 ${trigger.conditions.length}개 · 효과 ${trigger.effects.length}개`}</Text>;
}
