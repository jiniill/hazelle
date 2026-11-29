import { useState } from 'react';
import type { Stored } from '../../model/kinds';
import { updateTool } from '../../runtime/tools/source';
import type { Answers } from '../../runtime/library/pack';
import { undoToolImport } from '../../runtime/tools/store';
import { ACTS } from '../common/acts';
import { describeFailure } from '../common/failure';
import { InstallDialog } from '../common/InstallDialog';
import { moduleName, SHARE, TOOL, TOOL_FACTS, toolVersion } from '../common/words';
import { useFiles, useStore } from '../session';
import { useToast } from '../toast';
import { Callout } from '../ui';
import { useUpdates } from './useUpdates';

const NO_UPDATES = '더 이상 업데이트를 받을 수 없어요.';

// What a plugin taken from a link hears from it on its page: a newer version to install, or why none will come.
export function PluginUpdate({ tool, name }: { tool: Stored<'tool'>; name: string }) {
  const store = useStore();
  const files = useFiles();
  const toast = useToast();
  const updates = useUpdates(tool.parent!);
  const [asking, setAsking] = useState(false);
  const module = tool.parent!;
  const update = updates.of(module);
  if (!update) return null;
  switch (update.kind) {
    case 'current':
      return null;
    case 'cut':
      return <Callout tone="warn">{`${SHARE.goneNote} ${NO_UPDATES}`}</Callout>;
    case 'held':
      return <Callout tone="warn">{`${SHARE.heldNote} 확인이 끝날 때까지 업데이트를 받을 수 없어요.`}</Callout>;
    case 'removed':
      return <Callout tone="warn">{`${SHARE.removedNote} ${NO_UPDATES}`}</Callout>;
    case 'failed':
      return <Callout tone="warn" action={{ label: ACTS.retry.label, onClick: () => updates.retry(module) }}>{`업데이트를 확인하지 못했어요. ${describeFailure(update.failure)}`}</Callout>;
  }
  const newer = update;
  const { manifest } = newer.tool;

  async function install(answers: Answers) {
    const updated = await updateTool(store, files, module, newer, answers);
    if (!updated.ok) return toast.failed(updated, '업데이트하지 못했어요.');
    setAsking(false);
    const { previous, answered } = updated.data;
    const done = `'${moduleName(name)}' ${TOOL}을 업데이트했어요.`;
    toast.show(done, previous ? { action: { label: SHARE.previous, onClick: () => toast.settled(undoToolImport(store, module, previous, answered), `${SHARE.previous} 되돌리지 못했어요.`) } } : undefined);
  }

  return (
    <>
      <Callout tone="tip" action={{ label: ACTS.update.label, onClick: () => setAsking(true) }}>
        {[`새 버전(${toolVersion(manifest.version)})이 있어요.`, newer.change && `${TOOL_FACTS.change}: ${newer.change}`].filter(Boolean).join(' ')}
      </Callout>
      {asking && (
        <InstallDialog
          title={`'${moduleName(name)}' ${TOOL}을 업데이트할까요?`}
          confirm={ACTS.update.label}
          manifest={manifest}
          previous={tool.value.manifest}
          warnings={newer.changed ? ['받은 뒤 코드를 직접 바꿨어요. 업데이트하면 바뀐 내용을 덮어써요.'] : []}
          onInstall={(_place, answers) => install(answers)}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}
