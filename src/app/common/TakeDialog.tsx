import type { ImportedTool } from '../../engine/import/tool';
import { live } from '../../model/library';
import { countReceived } from '../../runtime/export/share-link';
import type { ModulePlace } from '../../runtime/library/modules';
import type { Answers } from '../../runtime/library/pack';
import type { ObjectStore } from '../../runtime/store/store';
import { heldElsewhere, takeTool } from '../../runtime/tools/source';
import { sameTool } from '../../runtime/tools/store';
import { useFiles, useStore } from '../session';
import { useToast } from '../toast';
import { InstallDialog } from './InstallDialog';
import { INSTALL_NEW, namedObject, SHARE, TOOL } from './words';

// version: the link's, which the taken plugin remembers for its updates.
export type Taking = { share: string; key: string; tool: ImportedTool; version: number };

// The plugin of the same name and author lies in 휴지통: taking would land on it, so it is restored or emptied first.
export function inBin(store: ObjectStore, { manifest }: ImportedTool): boolean {
  const same = sameTool(store, manifest);
  return same ? !live(store.get('module', same.parent!)) : false;
}

// 받기, asked: taking over a plugin of the same name and author replaces it, and says so when that one did not come
// from this link. onTaken: the module it now is.
export function TakeDialog({ taking: { share, key, tool, version }, onTaken, onClose }: { taking: Taking; onTaken: (module: string) => void; onClose: () => void }) {
  const store = useStore();
  const files = useFiles();
  const toast = useToast();
  const { manifest } = tool;
  const previous = sameTool(store, manifest)?.value.manifest ?? null;
  const elsewhere = heldElsewhere(store, tool, share) !== null;

  async function take(place: ModulePlace | null, answers: Answers) {
    const saved = await takeTool({ store, files }, tool, place, { share, key, version }, answers);
    if (!saved.ok) return toast.failed(saved, `${TOOL}을 받지 못했어요.`);
    void countReceived(share);
    onTaken(saved.data.saved.id);
    const done = `${namedObject(manifest.displayName, TOOL)} 받았어요.`;
    const { placed, undo } = saved.data;
    if (undo) return toast.undoable(done, undo);
    if (placed && !placed.ok) return toast.failed(placed, `${namedObject(manifest.displayName, TOOL)} 받았지만 켜지 못했어요.`);
    toast.show(done);
  }

  return (
    <InstallDialog
      title={previous ? `${namedObject(manifest.displayName, TOOL)} 덮어쓸까요?` : INSTALL_NEW}
      confirm={SHARE.take}
      manifest={manifest}
      previous={previous}
      again
      warnings={elsewhere ? [`이 링크에서 받지 않은 같은 ${TOOL}이 있어요. 받으면 기존 ${TOOL}을 덮어써요.`] : []}
      onInstall={take}
      onClose={onClose}
    />
  );
}
