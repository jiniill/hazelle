import { useState } from 'react';
import type { ModulePlace } from '../../runtime/library/modules';
import type { ToolManifest } from '../../tool-api/manifest';
import { Button, Callout, ChoiceGroup, Dialog, Facts, SettingGroup, SettingRow } from '../ui';
import { UseTags } from './UseTags';
import { ALWAYS, NOT_USED, TOOL, TOOL_FACTS, toolVersion, USED_IN } from './words';

type Where = 'always' | 'none';
const PLACES: Record<Where, ModulePlace | null> = { always: { kind: 'always' }, none: null };

// What installing a plugin does, asked before it is done: the version it moves to, the uses it adds, and on a first
// install where it is on (ruled 2026-10-29: an update keeps where the plugin is on). warnings: what it replaces.
type Props = { title: string; confirm: string; manifest: ToolManifest; previous: ToolManifest | null; warnings: string[]; onInstall: (place: ModulePlace | null) => Promise<unknown>; onClose: () => void };

const NEW_USES = '새 권한';

export function InstallDialog({ title, confirm, manifest, previous, warnings, onInstall, onClose }: Props) {
  const [where, setWhere] = useState<Where>('always');
  const [busy, setBusy] = useState(false);
  const added = manifest.uses.filter((use) => !previous?.uses.includes(use));
  async function install() {
    setBusy(true);
    await onInstall(previous ? null : PLACES[where]);
    setBusy(false);
  }
  return (
    <Dialog
      title={title}
      onClose={onClose}
      onSubmit={() => void install()}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>취소</Button>
          <Button variant="primary" type="submit" busy={busy}>{confirm}</Button>
        </>
      }
    >
      {warnings.map((warning) => <Callout key={warning} tone="warn">{warning}</Callout>)}
      <Facts items={[{ label: TOOL_FACTS.version, value: previous ? `${toolVersion(previous.version)} → ${toolVersion(manifest.version)}` : toolVersion(manifest.version) }]} />
      {added.length > 0 && (
        <SettingGroup label={NEW_USES}>
          <SettingRow label={NEW_USES} help="채팅마다 처음 쓸 때 한 번 물어봐요." control={<UseTags uses={added} />} />
        </SettingGroup>
      )}
      {!previous && (
        <SettingGroup label={USED_IN}>
          <SettingRow
            label={USED_IN}
            help={`항상 켜 두면 모든 채팅에 적용돼요. 나중에 ${TOOL} 화면에서 바꿀 수 있어요.`}
            control={<ChoiceGroup label={USED_IN} layout="segmented" options={[{ value: 'always', label: ALWAYS }, { value: 'none', label: NOT_USED }]} value={where} onChange={setWhere} />}
          />
        </SettingGroup>
      )}
    </Dialog>
  );
}
