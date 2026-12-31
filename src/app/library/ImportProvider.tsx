import { Check } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { IMPORT_ACCEPT } from '../../engine/import/extensions';
import { PRESET_EXTENSIONS } from '../../engine/import/preset';
import { markImportNoticed } from '../../runtime/chat/chat-context';
import { ImportContext } from '../common/importing';
import { overlayChunk } from '../common/ScreenLoad';
import { IMPORTING } from '../common/words';
import { useSettings, useStore } from '../session';
import { useRoute } from '../shell/router';
import type { Route } from '../shell/routes';
import { useToast } from '../toast';
import { ConfirmDialog, Dialog, DropOverlay, pickFiles, Progress, useFileDrop } from '../ui';
import type { Target } from './importers';

export type ImportRequest =
  | { kind: 'files'; files: File[]; target: Target; route: Route; done?: (imported: boolean) => void }
  | { kind: 'link'; text: string }
  | { kind: 'move' };

const ImportFlow = overlayChunk(() => import('./ImportFlow'), (module) => module.ImportFlow, (
  <Dialog title={IMPORTING.busy}><Progress late steps={[]} /></Dialog>
));

// Every way in asks once per account for the RisuAI-only notice first: Risu cards carry no such mark (their
// license field is Creative Commons only), so the notice cannot be shown per card.
export function ImportProvider({ children }: { children: ReactNode }) {
  const store = useStore();
  const toast = useToast();
  const route = useRoute();
  const noticed = useSettings().importNotice === true;
  const [notice, setNotice] = useState<(() => void) | null>(null);
  // Undefined until first use. Once mounted, the flow owns its dialogs and releases each request after taking it.
  const [request, setRequest] = useState<ImportRequest | null>();

  // Keep the picker inside the original press, even when the code for reading its files has not arrived.
  function asked(then: () => void) {
    if (noticed) then();
    else setNotice(() => then);
  }
  function open(target: Target, accept = IMPORT_ACCEPT) {
    asked(() => pickFiles(accept, true, (files) => setRequest({ kind: 'files', files, target, route })));
  }
  const drop = (files: File[]) => asked(() => setRequest({ kind: 'files', files, target: undefined, route }));
  const dragging = useFileDrop(drop);

  return (
    <ImportContext.Provider
      value={{
        pick: () => open(undefined),
        pickChats: open,
        pickPrompts: () => open(undefined, PRESET_EXTENSIONS.join(',')),
        pickPersonas: () => open(undefined, '.png'),
        pickLink: (text) => asked(() => setRequest({ kind: 'link', text })),
        move: () => asked(() => setRequest({ kind: 'move' })),
        bring: (file) => new Promise((done) => asked(() => setRequest({ kind: 'files', files: [file], target: undefined, route, done }))),
        drop,
      }}
    >
      {children}
      {notice && (
        <ConfirmDialog
          title="가져오기 전에 확인해 주세요"
          confirm="확인했어요"
          icon={Check}
          onConfirm={() => {
            setNotice(null);
            toast.settled(markImportNoticed(store));
            notice();
          }}
          onClose={() => setNotice(null)}
        >
          제작자가 RisuAI에서만 쓰도록 배포한 봇은 가져오지 마세요.
        </ConfirmDialog>
      )}
      {dragging && <DropOverlay>여기에 파일을 놓으면 가져와요</DropOverlay>}
      {request !== undefined && <ImportFlow request={request} onTaken={() => setRequest(null)} onClose={() => {
        if (request?.kind === 'files') request.done?.(false);
        setRequest(undefined);
      }} />}
    </ImportContext.Provider>
  );
}
