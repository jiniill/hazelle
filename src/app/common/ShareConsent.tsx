import { useState } from 'react';
import { agreeToShare } from '../../runtime/export/share-link';
import { Button, Callout, Checkbox, Dialog, Stack, Text } from '../ui';
import { describeFailure } from './failure';
import { useAttempt } from './useAttempt';

// What a sharer agrees to once per account, at SHARE_CONSENT: raise it when this text changes, and every sharer is
// asked again.
const BANNED = [
  '미성년자로 보이는 캐릭터의 성적인 묘사는 공유할 수 없어요. 직접 그린 이미지와 AI 이미지 모두 해당하고, 나이를 성인으로 적어 둬도 마찬가지예요.',
  '실존 인물의 성적인 합성물(딥페이크)',
  '공유할 권리가 없는 자료',
  '법에서 음란물로 보는 내용',
];
const AFTER_REPORT = '신고가 접수되면 링크가 일시 보류돼요. 운영자가 위반을 확인하면 해당 파일을 모든 계정에서 차단하고 계정을 제재해요.';
// A plugin's link shares its code, and one put on 둘러보기 (phase 2) is public without a link.
const PLUGINS = [
  '플러그인을 링크로 공유하면 플러그인 코드도 함께 공유돼요.',
  '둘러보기에 올린 플러그인은 설명, 코드, 이미지를 링크 없이 누구나 볼 수 있어요.',
  '공유한 플러그인은 다른 사람이 복사해서 고쳐 쓸 수 있어요.',
];

export function ShareConsentDialog({ onAgreed, onClose }: { onAgreed: () => void; onClose: () => void }) {
  const [checked, setChecked] = useState(false);
  const { busy, failure, run } = useAttempt();
  const agree = () =>
    run(async () => {
      const done = await agreeToShare();
      if (!done.ok) return describeFailure(done);
      onAgreed();
      return null;
    });
  return (
    <Dialog
      title="링크로 공유하기 전에"
      onClose={onClose}
      onSubmit={() => void agree()}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" busy={busy} disabled={!checked}>
            동의하고 계속
          </Button>
        </>
      }
    >
      <Stack gap="related">
        <Text>링크가 있는 사람은 누구나 열어 보고 파일을 받을 수 있어요. 아래에 해당하는 내용은 공유할 수 없어요.</Text>
        {BANNED.map((line) => (
          <Text key={line}>· {line}</Text>
        ))}
        <Text>{AFTER_REPORT}</Text>
        {PLUGINS.map((line) => (
          <Text key={line}>{line}</Text>
        ))}
      </Stack>
      <Checkbox label="내용을 읽었고 규칙을 지킬게요" checked={checked} onChange={setChecked} />
      {failure && <Callout tone="warn" alert>{failure}</Callout>}
    </Dialog>
  );
}
