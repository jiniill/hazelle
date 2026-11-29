import { MAX_REPORT_LENGTH } from '../../contracts/admin';
import { reportShare, shareLink } from '../../runtime/export/share-link';
import { ACTS } from './acts';
import { ReportDialog } from './ReportDialog';

export const REPORT_SENT = '신고를 보냈어요. 운영자가 확인할 거예요.';

// 신고 of a share link, from its page or the shelf: the operator gets the link whole, key and all, to open it.
export function ReportShare({ id, shareKey, version, onClose, onDone }: { id: string; shareKey: string; version: number; onClose: () => void; onDone: () => void }) {
  return (
    <ReportDialog
      title={ACTS.report.label}
      lines={4}
      help="운영자가 이 링크를 열어 확인해요. 확인하는 동안 링크가 보류될 수 있어요."
      placeholder="예: 미성년자로 보이는 캐릭터의 성적인 이미지가 있어요."
      max={MAX_REPORT_LENGTH}
      quiet
      cancel
      send={(text) => reportShare(id, text, shareLink(location.origin, id, shareKey), version)}
      onClose={onClose}
      onDone={onDone}
    />
  );
}
