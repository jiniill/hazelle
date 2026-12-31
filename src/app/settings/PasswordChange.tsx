import { useState } from 'react';
import { useAttempt } from '../common/useAttempt';
import { useNewPassword } from '../common/useNewPassword';
import { CHANGE_PASSWORD, SAVE } from '../common/words';
import { useSignedIn } from '../session';
import { useToast } from '../toast';
import { Button, Callout, Dialog, SettingRow, Stack, TextField } from '../ui';

export function PasswordChange() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SettingRow label={CHANGE_PASSWORD} control={<Button variant="secondary" size="sm" popup="dialog" expanded={open} onClick={() => setOpen(true)}>{CHANGE_PASSWORD}</Button>} />
      {open && <PasswordDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const { onChangePassword } = useSignedIn();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const { password, fields, problem } = useNewPassword('', true);
  const { busy, failure, run } = useAttempt();
  function submit() {
    void run(async () => {
      if (problem) return problem;
      const failed = await onChangePassword(current, password);
      if (failed) return failed;
      onClose();
      toast.show('비밀번호를 변경했어요. 지금 로그인한 곳을 제외하고 모두 로그아웃했어요.');
      return null;
    });
  }
  return (
    <Dialog title={CHANGE_PASSWORD} onClose={busy ? undefined : onClose} onSubmit={submit} actions={<Button type="submit" disabled={!current} busy={busy}>{SAVE}</Button>}>
      <Stack>
        <TextField label="현재 비밀번호" kind="current-password" value={current} onChange={setCurrent} />
        {fields}
        {failure && <Callout tone="warn" alert>{failure}</Callout>}
      </Stack>
    </Dialog>
  );
}
