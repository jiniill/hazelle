import { useState } from 'react';
import type { ModulePlace } from '../../runtime/library/modules';
import type { Answers } from '../../runtime/library/pack';
import { asksOf } from '../../runtime/tools/store';
import type { ToolManifest } from '../../tool-api/manifest';
import { Button, Callout, ChoiceGroup, Dialog, Facts, SettingGroup, SettingRow, Stack } from '../ui';
import { GrantSwitches } from './GrantSwitches';
import { allGranted, usesFact } from './toolFacts';
import { ALWAYS, EVERY_CHAT, GRANTS_ASKED, NOT_USED, SET_LATER, TOOL_FACTS, toolVersion, USED_IN } from './words';

type Where = 'always' | 'none';
const PLACES: Record<Where, ModulePlace | null> = { always: { kind: 'always' }, none: null };

// What installing a plugin does, asked before it is done: the version it moves to, the grants it asks, each answered
// here (ruled 2026-11-29: the press that installs gives them), and on a first install where it is on (ruled 2026-10-29:
// an update keeps where the plugin is on). again: a file landing on the plugin, which asks every grant again where a
// version asks those it adds. warnings: what it replaces.
type Props = { title: string; confirm: string; manifest: ToolManifest; previous: ToolManifest | null; again?: boolean; warnings: string[]; onInstall: (place: ModulePlace | null, answers: Answers) => Promise<unknown>; onClose: () => void };

export function InstallDialog({ title, confirm, manifest, previous, again = false, warnings, onInstall, onClose }: Props) {
  const added = previous !== null && !again;
  const asks = asksOf(added ? previous : null, manifest);
  const [where, setWhere] = useState<Where>('always');
  const [answers, setAnswers] = useState(() => allGranted(asks));
  const [busy, setBusy] = useState(false);
  async function install() {
    setBusy(true);
    await onInstall(previous ? null : PLACES[where], answers);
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
      <Stack>
        {warnings.map((warning) => <Callout key={warning} tone="warn">{warning}</Callout>)}
        <Facts
          items={[
            { label: TOOL_FACTS.version, value: previous ? `${toolVersion(previous.version)} → ${toolVersion(manifest.version)}` : toolVersion(manifest.version) },
            ...(!previous && asks.length === 0 ? [usesFact(manifest.uses)] : []),
          ]}
        />
        {asks.length > 0 && <GrantSwitches label={added ? GRANTS_ASKED.added : GRANTS_ASKED.all} asks={asks} hosts={manifest.risu?.hosts ?? []} answers={answers} onChange={setAnswers} />}
        {!previous && (
          <SettingGroup label={USED_IN}>
            <SettingRow
              label={USED_IN}
              help={`'${ALWAYS}'을 선택하면 ${EVERY_CHAT} ${SET_LATER}`}
              control={<ChoiceGroup label={USED_IN} layout="segmented" options={[{ value: 'always', label: ALWAYS }, { value: 'none', label: NOT_USED }]} value={where} onChange={setWhere} />}
            />
          </SettingGroup>
        )}
      </Stack>
    </Dialog>
  );
}
