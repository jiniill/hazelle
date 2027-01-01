import { useMemo, useState, type ReactNode } from 'react';
import { ModelsConsent } from './PluginSection';
import type { Stored } from '../../model/kinds';
import { live } from '../../model/library';
import { likenessId } from '../../model/likeness';
import { isToggle } from '../../model/prompt';
import { copyModule, editModule, moduleUses, setModuleAlways, setModuleDeleted } from '../../runtime/library/modules';
import { ACTS } from '../common/acts';
import { aliased } from '../common/alias';
import { holdsLine, howMany } from '../common/pack';
import { AssetsEditor } from '../common/AssetsEditor';
import { BackgroundField } from '../common/BackgroundField';
import { cbsLanguage } from '../common/code/cbs';
import { useLorePage } from '../common/LoreEditor';
import { useLab } from '../common/labs';
import { PackToggles } from '../common/PackToggles';
import { StatusPane } from '../common/StatusPane';
import { scriptsPage } from '../common/ScriptsEditor';
import { PortraitsEditor } from '../common/PortraitsEditor';
import { useAutosave } from '../common/useAutosave';
import { ALWAYS, BIN_KEEPS, moduleName, PAGES, promptName, SAVE_FAILED, STATUS } from '../common/words';
import { useCaptured, useChildren, useLibrary, useSettings, useStore, useStored } from '../session';
import { backBar, navigate, openPart } from '../shell/router';
import { characterPage, type Back, type ModuleAt } from '../shell/routes';
import { useJustMade, useMaking } from '../common/useMaking';
import { useRemoval } from '../common/useRemoval';
import { useToast } from '../toast';
import { Avatar, Empty, Facts, List, ListItem, MenuItem, NavBar, Screen, Section, SettingGroup, SettingRow, Switch, Text, TextField, useWide } from '../ui';
import { ModuleExport } from './ModuleExport';
import { useModuleParts } from './ModulesScreen';

const ALWAYS_ON = `${ALWAYS} 켜기`;
const USED_BY = '사용 중인 캐릭터';
const PROMPTS_USING = '사용 중인 프롬프트';
const PERSONAS_USING = '사용 중인 페르소나';
const MADE_BY = '만든 플러그인';

// The plugin that made the module and rewrites it (runtime/tools/made), while the user still has it.
function MadeBy({ maker }: { maker: string }) {
  const plugin = useStored('module', maker);
  return plugin && live(plugin) ? <Facts items={[{ label: MADE_BY, value: moduleName(plugin.value.name) }]} /> : null;
}

// What a module's page and a plugin's share; page is the list it belongs to. items: the page's own menu items, before 삭제,
// handed the autosave's flush.
export function useModuleEditor({ id, value }: Stored<'module'>, page: 'modules' | 'plugins', back: Back, items?: (flush: () => Promise<boolean>) => ReactNode) {
  const noun = PAGES[page];
  const store = useStore();
  const removal = useRemoval();
  const autosave = useAutosave<{ name: string; description: string }>(`module:${id}`, (patch) => editModule(store, id, patch));
  const name = autosave.unsaved.name ?? value.name;
  const description = autosave.unsaved.description ?? value.description;

  const remove = () =>
    removal({
      name: ({ value }) => moduleName(value.name),
      noun,
      task: () => setModuleDeleted(store, id, Date.now()),
      queue: autosave.remove,
      restore: () => setModuleDeleted(store, id, null),
      then: () => navigate(page === 'modules' ? { kind: 'modules', place: null } : { kind: 'plugins' }),
      detail: BIN_KEEPS,
    });

  const top = (
    <NavBar
      title={name}
      rename={{ focus: useJustMade(id), label: `${noun} 이름`, placeholder: moduleName(name), onChange: (next) => autosave.change({ name: next }) }}
      status={autosave.words}
      {...backBar(back)}
      menu={{
        of: noun,
        items: (
          <>
            {items?.(autosave.flush)}
            <MenuItem icon={ACTS.remove.icon} label={ACTS.remove.label} tone="warn" onClick={() => void remove()} />
          </>
        ),
      }}
    />
  );
  const describing = <TextField label="설명" lines={3} value={description} onChange={(next) => autosave.change({ description: next })} />;
  return { name, top, describing };
}

export function AlwaysSwitch({ id }: { id: string }) {
  const store = useStore();
  const toast = useToast();
  const always = useSettings().modules?.includes(id) ?? false;
  async function setAlways(on: boolean) {
    const saved = await setModuleAlways(store, id, on);
    if (!saved.ok) toast.failed(saved, SAVE_FAILED);
  }
  return (
    <SettingGroup label={ALWAYS_ON}>
      <SettingRow label={ALWAYS_ON} help="켜면 모든 채팅에 적용돼요." control={<Switch label={ALWAYS_ON} checked={always} onChange={(on) => void setAlways(on)} />} />
    </SettingGroup>
  );
}

export function UsedBy({ id }: { id: string }) {
  const wide = useWide();
  const { always, prompts, characters, personas } = useCaptured((store) => moduleUses(store)(id), [id]);
  // The library's order and faces.
  const users = useLibrary().characters.filter((shelf) => characters.some((character) => character.id === shelf.id));
  const usedBy = [
    {
      title: PROMPTS_USING,
      items: prompts.map(({ id: prompt, value: { name } }) => <ListItem key={prompt} title={promptName(name)} onClick={() => navigate({ kind: 'prompt', id: prompt, pane: null })} />),
      none: always ? '직접 켠 프롬프트가 없어요.' : '켜 둔 프롬프트가 없어요.',
    },
    {
      title: USED_BY,
      items: users.map(({ id: character, character: { card, alias }, face }) => <ListItem key={character} leading={<Avatar face={card.name} image={face} />} title={aliased(card.name, alias)} onClick={() => navigate(characterPage(character, wide))} />),
      none: always ? '직접 켠 캐릭터가 없어요.' : '켜 둔 캐릭터가 없어요.',
    },
    {
      title: PERSONAS_USING,
      items: personas.map(({ id: persona, value: { name, alias, picture } }) => <ListItem key={persona} leading={<Avatar face={name} image={picture} tone="you" />} title={aliased(name, alias)} onClick={() => navigate({ kind: 'persona', id: persona })} />),
      none: always ? '직접 켠 페르소나가 없어요.' : '켜 둔 페르소나가 없어요.',
    },
  ];
  return usedBy.map(({ title, items, none }) => (
    <Section key={title} title={title}>
      {items.length > 0 ? <List label={title} places>{items}</List> : <Empty variant="section">{none}</Empty>}
    </Section>
  ));
}

export function ModuleScreen({ stored, at: { pane, script, entry }, back }: { stored: Stored<'module'>; at: ModuleAt; back: Back }) {
  const statusLab = useLab('status');
  const wide = useWide();
  const [exporting, setExporting] = useState(false);
  const { id, value } = stored;
  const holds = holdsLine(useModuleParts([stored])[0]!);
  // A module of scripts alone describes no one, so it offers no 삽화 profiles.
  const likeness = useStored('likeness', likenessId(id));
  const describes = useChildren('lore', id).length + useChildren('asset', id).length > 0 || likeness !== null;
  const store = useStore();
  const making = useMaking();
  const language = useMemo(() => cbsLanguage(), []);

  const copy = (flush: () => Promise<boolean>) =>
    making.copy({ flush, name: () => moduleName(name), make: (copied, made) => copyModule(store, id, copied, made), open: (made) => navigate({ kind: 'module', id: made, pane: null }) });

  const { name, top, describing } = useModuleEditor(stored, 'modules', back, (flush) => (
    <>
      <MenuItem icon={ACTS.duplicate.icon} label={ACTS.duplicate.label} onClick={() => void copy(flush)} />
      <MenuItem icon={ACTS.export.icon} label={ACTS.export.label} onClick={() => setExporting(true)} />
    </>
  ));

  const owner = { kind: 'module', id } as const;
  const openEntry = (next: string | null) => openPart({ kind: 'module', id, pane: null, ...(next && { entry: next }) }, wide);
  const lore = useLorePage({ owner, folders: value.loreFolders, drill: !wide, open: entry ?? null, onOpen: openEntry });

  if (pane === 'toggles')
    return (
      <Screen width="form" top={<NavBar title={moduleName(name)} {...backBar(back)} />}>
        <PackToggles owner={{ kind: 'module', id }} lines={value.toggles} />
      </Screen>
    );

  if (pane === 'status' && statusLab)
    return (
      <Screen width="form" top={<NavBar title={moduleName(name)} {...backBar(back)} />}>
        <StatusPane owner={{ kind: 'module', id }} definition={value.status} folders={value.loreFolders} />
      </Screen>
    );

  const openScript = (next: string | null) => openPart({ kind: 'module', id, pane: null, ...(next && { script: next }) }, wide);
  const scripts = scriptsPage({ owner, pack: value, drill: !wide, open: script ?? null, onOpen: openScript });
  if (scripts.back)
    return (
      <Screen width="form" top={<NavBar title={moduleName(name)} {...scripts.back} />}>
        {scripts.body}
      </Screen>
    );

  return (
    <Screen width="form" fill={!!lore.head} top={lore.head ? <NavBar key={entry} {...lore.head} /> : top}>
      {!lore.head && (
        <>
          {describing}
          <Text variant="note">{holds}</Text>
          {value.madeBy !== undefined && <MadeBy maker={value.madeBy} />}
          <AlwaysSwitch id={id} />
          <ModelsConsent module={stored} />
          <UsedBy id={id} />
          <List box places label="토글">
            <ListItem title="토글" note={howMany(value.toggles.filter(isToggle).length)} onClick={() => navigate({ kind: 'module', id, pane: 'toggles' })} />
            {statusLab && <ListItem title={STATUS} note={value.status?.name} onClick={() => navigate({ kind: 'module', id, pane: 'status' })} />}
          </List>
        </>
      )}
      {lore.body}
      {!lore.head && (
        <>
          {scripts.body}
          <BackgroundField owner={{ kind: 'module', id }} html={value.background} language={language} />
          <AssetsEditor owner={id} />
          {describes && <PortraitsEditor owner={id} />}
          {exporting && <ModuleExport id={id} name={name} onClose={() => setExporting(false)} />}
        </>
      )}
    </Screen>
  );
}
