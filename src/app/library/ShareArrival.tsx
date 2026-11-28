import { useEffect, useRef, useState } from 'react';
import type { ImportedTool } from '../../engine/import/tool';
import { live } from '../../model/library';
import { openVersion, sharedFile } from '../../runtime/export/share';
import { countReceived, readShareState } from '../../runtime/export/share-link';
import { saveTool } from '../../runtime/import/save';
import type { ModulePlace } from '../../runtime/library/modules';
import { heldElsewhere } from '../../runtime/tools/source';
import { sameTool } from '../../runtime/tools/store';
import { describeFailure } from '../common/failure';
import { fileNamed } from '../common/download';
import { InstallDialog } from '../common/InstallDialog';
import { INSTALL_NEW, SHARE, THINGS, TOOL, TOOL_IN_BIN } from '../common/words';
import { useFiles, useStore } from '../session';
import { navigate } from '../shell/router';
import { HOME } from '../shell/routes';
import { useImport } from '../common/importing';
import { useToast } from '../toast';
import { Callout, Progress, Screen } from '../ui';
import { clearPending, pendingFor } from '../common/sharePending';

type Taking = { tool: ImportedTool; key: string; version: number };

// 헤이젤로 가져오기, after the page load and any sign-in. A character's charx, made here as 파일로 받기 makes it, goes in as
// a dropped file would, through the import's own questions and outcome. A plugin is asked about here and keeps the link
// it came from, for its updates.
export function ShareArrival({ id }: { id: string }) {
  const { bring } = useImport();
  const store = useStore();
  const [step, setStep] = useState<{ done: number; total: number } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [taking, setTaking] = useState<Taking | null>(null);
  const started = useRef(false);

  useEffect(() => {
    // StrictMode runs a mount's effect twice; the key is taken once.
    if (started.current) return;
    started.current = true;
    const key = pendingFor(id);
    clearPending();
    void (async () => {
      if (key === null) return navigate(HOME, { replace: true });
      const state = await readShareState(id);
      if (!state.ok) return setFailure(describeFailure(state));
      if (state.data.state === 'held') return setFailure(SHARE.heldNote);
      if (state.data.state === 'gone') return setFailure(SHARE.goneNote);
      const source = { id, operator: false };
      const opened = await openVersion(source, state.data.manifest, key);
      if (!opened.ok) return setFailure(opened.error === 'unreadable' ? '링크를 열 수 없어요.' : describeFailure(opened));
      if (opened.data.kind === 'plugin') {
        const same = sameTool(store, opened.data.tool.manifest);
        if (same && !live(store.get('module', same.parent!))) return setFailure(TOOL_IN_BIN);
        return setTaking({ tool: opened.data.tool, key, version: state.data.version });
      }
      const file = await sharedFile(source, opened.data.content, fileNamed(opened.data.preview.name, THINGS.character.noun, 'charx'), setStep);
      if (!file.ok) return setFailure(describeFailure(file));
      navigate(HOME, { replace: true });
      if (await bring(file.data)) void countReceived(id);
    })();
  }, [id]);

  return (
    <Screen width="narrow" align="center">
      {failure ? (
        <Callout tone="warn" alert action={{ label: '홈으로', onClick: () => navigate(HOME, { replace: true }) }}>
          {failure}
        </Callout>
      ) : (
        <Progress hero title="링크에서 받는 중" steps={[{ label: '이미지', done: step?.done ?? 0, total: step?.total }]} />
      )}
      {taking && <TakeDialog share={id} taking={taking} />}
    </Screen>
  );
}

// Taking over a plugin of the same name and author replaces it, and says so when that one did not come from this link.
function TakeDialog({ share, taking: { tool, key, version } }: { share: string; taking: Taking }) {
  const store = useStore();
  const files = useFiles();
  const toast = useToast();
  const { manifest } = tool;
  const previous = sameTool(store, manifest)?.value.manifest ?? null;
  const elsewhere = heldElsewhere(store, tool, share) !== null;
  const leave = () => navigate(HOME, { replace: true });

  async function take(place: ModulePlace | null) {
    const saved = await saveTool({ store, files }, tool, place, { share, key, version });
    if (!saved.ok) return toast.failed(saved, `${TOOL}을 받지 못했어요.`);
    void countReceived(share);
    navigate({ kind: 'plugin', id: saved.data.saved.id }, { replace: true });
    const done = `'${manifest.displayName}' ${TOOL}을 받았어요.`;
    const { placed, undo } = saved.data;
    if (undo) return toast.undoable(done, undo);
    if (placed && !placed.ok) return toast.failed(placed, `'${manifest.displayName}' ${TOOL}을 받았지만 켜지 못했어요.`);
    toast.show(done);
  }

  return (
    <InstallDialog
      title={previous ? `'${manifest.displayName}' ${TOOL}을 바꿀까요?` : INSTALL_NEW}
      confirm={SHARE.take}
      manifest={manifest}
      previous={previous}
      warnings={elsewhere ? [`이 링크에서 받지 않은 같은 ${TOOL}이 있어요. 받으면 그 ${TOOL}을 바꿔요.`] : []}
      onInstall={take}
      onClose={leave}
    />
  );
}
