import { useEffect, useState } from 'react';
import type { ToolDraft } from '../../model/tool';
import { applyDraft, applyPreview, installedDiffers } from '../../runtime/tools/drafts';
import { setModuleAt, type ModulePlace } from '../../runtime/library/modules';
import type { Answers } from '../../runtime/library/pack';
import { undoToolImport } from '../../runtime/tools/store';
import { describeImportFailure } from '../common/importFailure';
import { InstallDialog } from '../common/InstallDialog';
import { TOOL, APPLY_FAILED, INSTALL_NEW, namedObject } from '../common/words';
import { useFiles, useStore } from '../session';
import { useToast } from '../toast';
import { Button, Callout, Dialog } from '../ui';

// 적용 is importTool with the draft's bytes: an update when a plugin of the same name and author is installed, else a
// new one.
export function ApplyDialog({ id, draft, onClose }: { id: string; draft: ToolDraft; onClose: () => void }) {
  const store = useStore();
  const files = useFiles();
  const toast = useToast();
  const [replaces, setReplaces] = useState(false);
  const preview = applyPreview(store, draft);
  useEffect(() => { void installedDiffers(store, files, draft).then(setReplaces); }, [store, files, draft]);

  async function apply(place: ModulePlace | null, answers: Answers) {
    const applied = await applyDraft(store, files, id, answers);
    if (!applied.ok) return toast.failed(applied, APPLY_FAILED);
    onClose();
    const { id: module, previous, answered } = applied.data;
    const name = preview.ok ? preview.manifest.displayName : TOOL;
    if (previous) return toast.undoable(`${namedObject(name, TOOL)} 적용했어요.`, () => undoToolImport(store, module, previous, answered));
    const placed = place && (await setModuleAt(store, place, module, true));
    if (placed && !placed.ok) return toast.failed(placed, `'${name}' ${TOOL}을 설치했지만 켜지 못했어요.`);
    toast.show(`'${name}' ${TOOL}을 설치했어요.`);
  }

  const unnamed = !draft.identity.displayName.trim();
  if (!preview.ok || unnamed) {
    return (
      <Dialog title="적용할 수 없어요" onClose={onClose} actions={<Button variant="secondary" onClick={onClose}>닫기</Button>}>
        <Callout tone="warn">{preview.ok ? '정보 탭에서 이름을 적어 주세요.' : describeImportFailure(preview.failure)}</Callout>
      </Dialog>
    );
  }
  const { manifest, previous } = preview;
  return (
    <InstallDialog
      title={previous ? '적용할까요?' : INSTALL_NEW}
      confirm="적용"
      manifest={manifest}
      previous={previous?.manifest ?? null}
      warnings={replaces ? ['마지막으로 적용한 뒤 설치된 코드가 바뀌었어요. 적용하면 바뀐 내용을 덮어써요.'] : []}
      onInstall={apply}
      onClose={onClose}
    />
  );
}
