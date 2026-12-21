import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { List } from '../ui';
import { probeRoot } from '../ui/probe';
import { OpenRow, useRowEdits } from './OpenRows';
import { REMOVE_FAILED } from './words';

const toast = { failed: vi.fn(), undoable: vi.fn() };
vi.mock('../toast', () => ({ useToast: () => toast }));

afterEach(() => vi.clearAllMocks());

it('stays shut while its list is picked, pressed and marked after its tag once it is the pick', () => {
  const row = (picked?: boolean) =>
    renderToStaticMarkup(
      <List label="항목">
        <OpenRow title="등대" tag="항상" open onOpen={() => {}} opening={undefined} picked={picked} onPick={() => {}}>
          내용
        </OpenRow>
      </List>,
    );
  expect(row()).toContain('내용');
  expect(row()).toContain('aria-expanded="true"');
  const [out, picked] = [row(false), row(true)];
  expect(out + picked).not.toContain('내용');
  expect(out + picked).not.toContain('aria-expanded');
  expect([out, picked].map((html) => /aria-pressed="(\w+)"/.exec(html)![1])).toEqual(['false', 'true']);
  expect([out, picked].map((html) => html.slice(html.indexOf('항상')).includes('<svg'))).toEqual([false, true]);
});

it('closes a deleted row only once it is gone, after its queue, offering the 되돌리기 with its name', async () => {
  let rows: ReturnType<typeof useRowEdits>;
  const setOpen = vi.fn();
  function Probe() {
    rows = useRowEdits(setOpen);
    return null;
  }
  const root = probeRoot();
  act(() => root.render(<Probe />));
  const restore = vi.fn();
  type Task = () => Promise<{ ok: true; data: string } | { ok: false; error: string }>;
  const remove = (task: Task, queue: (run: Task) => ReturnType<Task> | Promise<null> = (run) => run()) =>
    rows.remove({ id: 'row', noun: '항목', name: '달빛', task, queue, restore });

  await remove(async () => ({ ok: false, error: 'gone' }));
  expect(toast.failed).toHaveBeenCalledWith({ ok: false, error: 'gone' }, REMOVE_FAILED);
  await remove(async () => ({ ok: true, data: '짝' }), async () => null);
  expect([setOpen.mock.calls, toast.undoable.mock.calls]).toEqual([[], []]);

  await remove(async () => ({ ok: true, data: '짝' }));
  expect(setOpen).toHaveBeenCalledExactlyOnceWith('row', false);
  expect(toast.undoable).toHaveBeenCalledWith("'달빛' 항목을 삭제했어요.", expect.any(Function), undefined);
  toast.undoable.mock.calls[0]![1]();
  expect(restore).toHaveBeenCalledWith('짝');
  act(() => root.unmount());
});
