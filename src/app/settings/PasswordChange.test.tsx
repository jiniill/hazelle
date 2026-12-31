import { act, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { probeRoot } from '../ui/probe';
import { PasswordChange } from './PasswordChange';

const change = vi.fn().mockResolvedValueOnce('현재 비밀번호가 맞지 않아요.').mockResolvedValue(null);
const show = vi.fn();
const type = new Map<string, (text: string) => void>();
let open: () => void;
let submit: () => void;
let warning: string;

vi.mock('../session', () => ({ useSignedIn: () => ({ onChangePassword: change }) }));
vi.mock('../toast', () => ({ useToast: () => ({ show }) }));
vi.mock('../ui', () => ({
  SettingRow: ({ control }: { control: ReactNode }) => control,
  Button: ({ onClick }: { onClick: typeof open }) => { open = onClick; return null; },
  Dialog: ({ onSubmit, children }: { onSubmit: typeof submit; children: ReactNode }) => { submit = onSubmit; return children; },
  Stack: ({ children }: { children: ReactNode }) => children,
  Callout: ({ children }: { children: string }) => { warning = children; return null; },
  TextField: ({ label, onChange }: { label: string; onChange: (value: string) => void }) => { type.set(label, onChange); return null; },
}));

it('checks the new password twice and reports proof failure or the end of other sessions', async () => {
  const root = probeRoot();
  try {
    act(() => root.render(<PasswordChange />));
    act(() => open());
    act(() => {
      type.get('현재 비밀번호')!('wrong');
      type.get('새 비밀번호')!('short');
    });
    await act(async () => submit());
    expect(warning).toContain('8자');
    act(() => type.get('새 비밀번호')!('새로운 비밀번호'));
    await act(async () => submit());
    expect(warning).toContain('일치하지 않아요');
    expect(change).not.toHaveBeenCalled();
    act(() => type.get('새 비밀번호 확인')!('새로운 비밀번호'));
    await act(async () => submit());
    expect(warning).toContain('현재 비밀번호');
    expect(show).not.toHaveBeenCalled();
    act(() => type.get('현재 비밀번호')!('correct'));
    await act(async () => submit());
    expect(change).toHaveBeenLastCalledWith('correct', '새로운 비밀번호');
    expect(show).toHaveBeenCalledWith(expect.stringMatching(/비밀번호를 변경.*다른 기기는 모두 로그아웃/));
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
