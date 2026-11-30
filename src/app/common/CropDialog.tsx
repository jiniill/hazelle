import { useEffect, useState } from 'react';
import { croppedPicture, type Picture } from '../../runtime/files/picture';
import { ACTS } from './acts';
import { useAttempt } from './useAttempt';
import { CROP } from './words';
import { Button, Callout, Cropper, Dialog, Stack, WHOLE, type CropShape } from '../ui';

// A picture cut down to a part of it before it is used, whatever it is for. shapes: Cropper's. Closed without a cut,
// the picture stays whole.
export function CropDialog({ picture, label, shapes, onCut, onClose }: { picture: Blob; label: string; shapes?: readonly CropShape[]; onCut: (cut: Picture) => void; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const made = URL.createObjectURL(picture);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [picture]);
  const [part, setPart] = useState(WHOLE);
  const { busy, failure, run } = useAttempt();
  const cut = () =>
    run(async () => {
      const made = await croppedPicture(picture, part);
      if (!made) return CROP.failed;
      onCut(made);
      return null;
    });
  return (
    <Dialog
      title={ACTS.crop.label}
      size="wide"
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            {CROP.keep}
          </Button>
          <Button variant="primary" icon={ACTS.crop.icon} busy={busy} disabled={part === WHOLE} onClick={() => void cut()}>
            {ACTS.crop.label}
          </Button>
        </>
      }
    >
      <Stack gap="related">
        {url && <Cropper src={url} label={label} value={part} shapes={shapes} onChange={setPart} />}
        {failure && <Callout tone="warn">{failure}</Callout>}
      </Stack>
    </Dialog>
  );
}
