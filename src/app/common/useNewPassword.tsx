import { useState } from 'react';
import { TextField } from '../ui';

const MIN_LENGTH = 8;

// The server never sees the password, so its rules are checked here and nowhere else.
export function useNewPassword(typed: string, changing: boolean) {
  const [password, setPassword] = useState(typed);
  const [again, setAgain] = useState(typed);
  const label = changing ? '새 비밀번호' : '비밀번호';
  const problem = [...password].length < MIN_LENGTH ? `비밀번호는 ${MIN_LENGTH}자 이상으로 입력해 주세요.`
    : password !== again ? `${label}가 일치하지 않아요.` : null;
  const fields = (
    <>
      <TextField label={label} kind="new-password" value={password} onChange={setPassword} placeholder={`${MIN_LENGTH}자 이상`} />
      <TextField label={`${label} 확인`} kind="new-password" value={again} onChange={setAgain} placeholder="비밀번호 다시 입력" />
    </>
  );
  return { password, problem, fields };
}
