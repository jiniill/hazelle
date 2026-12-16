import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { Stored } from '../../model/kinds';
import { LIMITS } from '../../tool-api/limits';
import { fileBytes, removeToolBinary } from '../../runtime/tools/store';
import { GRANTS, grantsOf, setGrant, setModels, setModuleModel } from '../../runtime/library/pack';
import { entryName } from '../../connectors/types';
import { decideModel, sharedModel } from '../../runtime/models/assignment';
import { writerOf } from '../../runtime/models/profiles';
import { scriptsOf } from '../../runtime/scripts/selection';
import { callsModels, type ToolModel } from '../../tool-api/manifest';
import { toolIssue } from '../common/toolIssue';
import { ACTS } from '../common/acts';
import { sizeText } from '../common/size';
import { describeModuleModelFailure } from '../common/failure';
import { RolePicker } from '../common/RolePicker';
import { TaskModelRow } from '../common/TaskPrompt';
import { ToolSetting } from '../common/ToolSetting';
import { opensPage } from '../common/ToolView';
import type { Write } from '../common/saveQueue';
import { useAutosave } from '../common/useAutosave';
import { COMPATIBILITY_CHECK, follows, GRANT_SWITCH_HELP, grantLabel, IMAGE_MODEL, MODEL_ROLES, MODULE_MODEL_HELP, MODULE_MODELS, modelsHelp, NETWORK_CALLED, REMOVE_FAILED, SAVE_FAILED, TOOL, TOOL_FACTS, toolVersion, type Asker } from '../common/words';
import { useChildren, useConnections, useSession, useSettings, useTool, useToolHosts, useToolIssues } from '../session';
import { useToast } from '../toast';
import { DeviceServices } from './DeviceServices';
import { navigate } from '../shell/router';
import { Button, ConfirmDialog, Disclosure, Facts, Gauge, IconButton, Section, SettingGroup, SettingRow, Stack, Switch, Text } from '../ui';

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
  if (of?.kind) return <OwnKindModel module={module} of={{ ...of, kind: of.kind }} />;
  return <OwnTextModel module={module} of={of} />;
}

function OwnTextModel({ module, of }: { module: Stored<'module'>; of?: ToolModel }) {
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

// One of its plugin's own image (//@image-model) or decision (//@decide-model) models, picked among the models of its
// kind; while unpicked, the chat's 이미지 모델 or the account's 판단 모델 runs it.
function OwnKindModel({ module, of }: { module: Stored<'module'>; of: ToolModel & { kind: 'image' | 'decide' } }) {
  const { store } = useSession();
  const connections = useConnections();
  const toast = useToast();
  // Subscribed for decideModel, which reads the settings from the store.
  useSettings();
  const own = module.value.models?.[of.id];
  const runs = of.kind === 'decide' ? decideModel(store, own) : null;
  return (
    <RolePicker
      role={of.kind}
      label={of.label}
      own={own}
      follow={follows(of.kind === 'image' ? `채팅 ${IMAGE_MODEL}` : MODEL_ROLES.decide)}
      description={runs && !own && !('kind' in runs) ? entryName(runs.model) : undefined}
      error={runs && own && 'kind' in runs ? describeModuleModelFailure(runs, true) : undefined}
      connections={connections}
      onPick={(ref) => toast.settled(setModuleModel(store, module.id, ref, of.id), SAVE_FAILED)}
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
  // The model's switch is the row above them, a bot's script having one too.
  const flags = grantsOf(manifest.uses).filter((grant) => grant !== 'model');
  if (manifest.risu?.replacers && !flags.includes('translation')) flags.push('translation');
  return (
    <Section
      title={TOOL}
      action={opensPage(manifest) && <Button variant="secondary" icon={ExternalLink} onClick={() => navigate({ kind: 'plugin-page', id: module.id })}>열기</Button>}
    >
      <Stack gap="group">
        <Facts items={[{ label: TOOL_FACTS.version, value: toolVersion(manifest.version) }, { label: TOOL_FACTS.author, value: manifest.author }]} />
        {(models || flags.length > 0 || manifest.settings.length > 0) && <SettingGroup label={`${TOOL} 설정`}>
          {models && <ModelsRow module={module} asker="plugin" />}
          {(hasLua(module) || manifest.uses.includes('model')) && <OwnModel module={module} />}
          {manifest.models?.map((each) => <OwnModel key={each.id} module={module} of={each} />)}
          {flags.map((grant) => (
            <FlagRow
              key={grant}
              saveKey={`module-${grant}:${module.id}`}
              label={grantLabel(grant)}
              help={GRANT_SWITCH_HELP[grant]}
              stored={module.value[GRANTS[grant]] === true}
              write={(on) => setGrant(store, module.id, grant, on)}
            />
          ))}
          {manifest.settings.map((field) => <ToolSetting key={field.key} module={module.id} field={field} value={settings[field.key]} whole={!!manifest.risu} />)}
        </SettingGroup>}
        {manifest.risu && flags.includes('network') && <DeviceServices key={stored.value.file.id} module={module.id} file={stored.value.file.id} enabled={module.value.network === true} />}
        {flags.includes('network') && <CalledHosts module={module.id} />}
        {manifest.risu && <Compatibility module={module.id} />}
        {manifest.risu && <PluginFiles module={module.id} />}
      </Stack>
    </Section>
  );
}

function Compatibility({ module }: { module: string }) {
  const issues = useToolIssues(module);
  if (!issues?.length) return null;
  return (
    <Disclosure label={`${COMPATIBILITY_CHECK} · ${issues.length}개`}>
      <Stack gap="related">
        <Text variant="note">실행 중 막힌 기능이에요. 다른 방법으로 정상 동작했을 수 있고, 새로고침하면 사라져요.</Text>
        {issues.map((issue) => <Text key={`${issue.resource}:${issue.host}:${issue.method ?? ''}:${issue.reason}`}>{toolIssue(issue)}</Text>)}
      </Stack>
    </Disclosure>
  );
}

function PluginFiles({ module }: { module: string }) {
  const session = useSession();
  const toast = useToast();
  const [removing, setRemoving] = useState<Stored<'toolfile'> | null>(null);
  const binaries = useChildren('toolfile', module).filter(({ value }) => value.format !== 'json');
  if (!binaries.length) return null;
  const used = binaries.reduce((sum, { value }) => sum + fileBytes(value), 0);
  const limit = LIMITS.binaryBytes.value;
  return (
    <Disclosure label={`플러그인이 저장한 파일 · ${sizeText(used)}`}>
      <Stack gap="group">
        <Gauge label="파일 사용량" amount={sizeText(used)} of={`/ ${sizeText(limit)}`} share={used / limit} note="계정의 이미지 저장 공간을 함께 사용해요." />
        <SettingGroup label="저장된 파일">
          {binaries.map((row) => (
            <SettingRow key={row.id} label={row.value.key} description={sizeText(row.value.size)} control={<IconButton icon={ACTS.remove.icon} label={`${row.value.key} ${ACTS.remove.label}`} size="sm" onClick={() => setRemoving(row)} />} />
          ))}
        </SettingGroup>
      </Stack>
      {removing && (
        <ConfirmDialog title="저장된 파일을 삭제할까요?" confirm={ACTS.remove.label} icon={ACTS.remove.icon} onClose={() => setRemoving(null)} onConfirm={() => {
          setRemoving(null);
          toast.settled(removeToolBinary(session, removing), REMOVE_FAILED);
        }}>
          {`'${removing.value.key}' 파일이 모든 기기에서 삭제되고 되돌릴 수 없어요. 필요하면 플러그인이 다시 다운로드할 수 있어요.`}
        </ConfirmDialog>
      )}
    </Disclosure>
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
