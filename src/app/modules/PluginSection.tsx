import { ExternalLink } from 'lucide-react';
import type { Stored } from '../../model/kinds';
import { setModels, setModuleModel, setGrant, setNetwork, setTakesIllustrate, setTakesMemory } from '../../runtime/library/pack';
import { sharedModel } from '../../runtime/models/assignment';
import { writerOf } from '../../runtime/models/profiles';
import { scriptsOf } from '../../runtime/scripts/selection';
import { callsModels, type ToolModel } from '../../tool-api/manifest';
import { describeModuleModelFailure } from '../common/failure';
import { TaskModelRow } from '../common/TaskPrompt';
import { ToolSetting } from '../common/ToolSetting';
import { opensPage } from '../common/ToolView';
import type { Write } from '../common/saveQueue';
import { useAutosave } from '../common/useAutosave';
import { CHATS_READ, CHATS_READ_HELP, MODULES_MADE, MODULES_MADE_HELP, ILLUSTRATE_CLAIM_HELP, ILLUSTRATE_CLAIM_LABEL, MEMORY_CLAIM_HELP, MEMORY_CLAIM_LABEL, MODEL_ROLES, MODULE_MODEL_HELP, MODULE_MODELS, modelsHelp, NETWORK, NETWORK_CALLED, NETWORK_HELP, SAVE_FAILED, TOOL, TOOL_FACTS, toolVersion, type Asker } from '../common/words';
import { useSession, useSettings, useTool, useToolHosts } from '../session';
import { useToast } from '../toast';
import { navigate } from '../shell/router';
import { Button, Disclosure, Facts, Section, SettingGroup, SettingRow, Stack, Switch } from '../ui';

const hasLua = ({ id, value }: Stored<'module'>) => scriptsOf([{ id, pack: value, module: { namespace: value.namespace } }]).length > 0;

function ModelsRow({ module, asker }: { module: Stored<'module'>; asker: Asker }) {
  const { store } = useSession();
  return (
    <FlagRow
      saveKey={`module-models:${module.id}`}
      label={MODULE_MODELS}
      help={modelsHelp(asker)}
      stored={module.value.botModels === true}
      write={(on) => setModels(store, { kind: 'module', id: module.id }, on)}
    />
  );
}

// What the module's 보조 calls run on outside a chat's own pick: the row cannot know which chat will call.
// of: one of its plugin's own models (//@model), which runs as a 보조 call while it has no pick.
function OwnModel({ module, of }: { module: Stored<'module'>; of?: ToolModel }) {
  const { store } = useSession();
  const toast = useToast();
  // Subscribed for sharedModel, which reads the settings from the store.
  useSettings();
  const own = of ? module.value.models?.[of.id] : module.value.model;
  const route = sharedModel(store, 'aux', own ?? module.value.model ?? null);
  const writer = 'kind' in route ? route : writerOf(store, route);
  return (
    <TaskModelRow
      label={of ? of.label : MODEL_ROLES.aux}
      help={of ? undefined : MODULE_MODEL_HELP}
      own={own}
      runs={'kind' in writer ? { why: describeModuleModelFailure(writer, (own ?? module.value.model) !== undefined) } : writer}
      onPick={(ref) => toast.settled(setModuleModel(store, module.id, ref, of?.id), SAVE_FAILED)}
    />
  );
}

// A module's Lua may call a model; a plugin's switch sits in its own section.
export function ModelsConsent({ module }: { module: Stored<'module'> }) {
  return hasLua(module) ? <SettingGroup label={MODULE_MODELS}><ModelsRow module={module} asker="module" /><OwnModel module={module} /></SettingGroup> : null;
}

export function PluginSection({ module }: { module: Stored<'module'> }) {
  const { store } = useSession();
  const stored = useTool(module.id);
  if (!stored) return null;
  const { manifest, settings } = stored.value;
  const models = hasLua(module) || callsModels(manifest.uses);
  const memory = manifest.uses.includes('memory');
  const illustrate = manifest.uses.includes('illustrate');
  const network = manifest.uses.includes('network');
  const chats = manifest.uses.includes('chats');
  const makes = manifest.uses.includes('modules');
  return (
    <Section
      title={TOOL}
      action={opensPage(manifest) && <Button variant="secondary" icon={ExternalLink} onClick={() => navigate({ kind: 'plugin-page', id: module.id })}>열기</Button>}
    >
      <Stack gap="group">
        <Facts items={[{ label: TOOL_FACTS.version, value: toolVersion(manifest.version) }, { label: TOOL_FACTS.author, value: manifest.author }]} />
        {(models || memory || illustrate || network || chats || makes || manifest.settings.length > 0) && <SettingGroup label={`${TOOL} 설정`}>
          {models && <ModelsRow module={module} asker="plugin" />}
          {(hasLua(module) || manifest.uses.includes('model')) && <OwnModel module={module} />}
          {manifest.models?.map((each) => <OwnModel key={each.id} module={module} of={each} />)}
          {network && (
            <FlagRow
              saveKey={`module-network:${module.id}`}
              label={NETWORK}
              help={NETWORK_HELP}
              stored={module.value.network === true}
              write={(on) => setNetwork(store, module.id, on)}
            />
          )}
          {memory && (
            <FlagRow
              saveKey={`module-memory:${module.id}`}
              label={MEMORY_CLAIM_LABEL}
              help={MEMORY_CLAIM_HELP}
              stored={module.value.takesMemory === true}
              write={(on) => setTakesMemory(store, module.id, on)}
            />
          )}
          {illustrate && (
            <FlagRow
              saveKey={`module-illustrate:${module.id}`}
              label={ILLUSTRATE_CLAIM_LABEL}
              help={ILLUSTRATE_CLAIM_HELP}
              stored={module.value.takesIllustrate === true}
              write={(on) => setTakesIllustrate(store, module.id, on)}
            />
          )}
          {chats && (
            <FlagRow
              saveKey={`module-chats:${module.id}`}
              label={CHATS_READ}
              help={CHATS_READ_HELP}
              stored={module.value.readsChats === true}
              write={(on) => setGrant(store, module.id, 'chats', on)}
            />
          )}
          {makes && (
            <FlagRow
              saveKey={`module-modules:${module.id}`}
              label={MODULES_MADE}
              help={MODULES_MADE_HELP}
              stored={module.value.makesModules === true}
              write={(on) => setGrant(store, module.id, 'modules', on)}
            />
          )}
          {manifest.settings.map((field) => <ToolSetting key={field.key} module={module.id} field={field} value={settings[field.key]} />)}
        </SettingGroup>}
        {network && <CalledHosts module={module.id} />}
      </Stack>
    </Section>
  );
}

// Only since this page loaded, and only where and how often: what was sent is never kept.
function CalledHosts({ module }: { module: string }) {
  const hosts = useToolHosts(module);
  if (!hosts) return null;
  return (
    <Disclosure label={NETWORK_CALLED}>
      <Facts items={[...hosts].map(([host, count]) => ({ label: host, value: `${count}번` }))} />
    </Disclosure>
  );
}

type FlagProps = { saveKey: string; label: string; help: string; stored: boolean; write: (on: boolean) => ReturnType<Write<{ on: boolean }>> };

function FlagRow({ saveKey, label, help, stored, write }: FlagProps) {
  const save = useAutosave<{ on: boolean }>(saveKey, ({ on }) => write(on!));
  return <SettingRow label={label} help={help} control={<Switch label={label} checked={save.unsaved.on ?? stored} onChange={(on) => void save.save({ on })} />} />;
}
