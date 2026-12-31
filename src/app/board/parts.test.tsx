import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { readPost } from '../../runtime/service/board';
import { probeRoot } from '../ui/probe';
import { usePost } from './parts';

vi.mock('../../runtime/service/board', () => ({ readPost: vi.fn() }));

it('offers the board for an absent post and retry for a temporary fault', async () => {
  vi.mocked(readPost).mockResolvedValueOnce({ ok: false, error: 'not-found' }).mockResolvedValueOnce({ ok: false, error: 'offline' });
  let post!: ReturnType<typeof usePost>;
  function Probe({ id }: { id: number }) {
    post = usePost(id);
    return null;
  }
  const root = probeRoot();
  try {
    await act(() => root.render(<Probe id={1} />));
    expect(post.missing && post.missing.props).toMatchObject({ what: 'post', back: { to: { kind: 'board' } } });
    expect(post.failure).toBeNull();
    await act(() => root.render(<Probe key="new" id={2} />));
    expect(post.missing).toBeFalsy();
    expect(post.failure?.props.action.label).toBe('다시 시도');
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
