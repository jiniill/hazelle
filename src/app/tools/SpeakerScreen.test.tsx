import { act, type ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import { ACTS } from '../common/acts';
import { READ_TEXT } from '../common/words';
import { probeRoot } from '../ui/probe';
import { SpeakerScreen } from './SpeakerScreen';

type Press = ReactElement<{ onClick: () => void; disabled?: boolean }>;
type Part = ReactElement<{ label?: string; onChange?: (text: string) => void; children?: Press[]; action?: { label: string }; run?: { playing: boolean; failure: unknown }; onListen?: () => void }>;
const live = vi.hoisted(() => ({ parts: [] as (Part | false)[], session: {} as { store: object; speaker: { readLoose: ReturnType<typeof vi.fn>; replay: ReturnType<typeof vi.fn> } } }));
vi.mock('../session', () => ({ useSession: () => live.session, useSettings: () => ({}), useConnections: () => [] }));
vi.mock('../toast', () => ({ useToast: () => ({}) }));
vi.mock('../shell/router', () => ({ backBar: () => ({}) }));
vi.mock('../common/SpeechRows', () => ({ SpeechPickRows: () => null }));
vi.mock('../../runtime/tasks/speech', () => ({ speechWith: () => ({}), toolSpeech: () => ({}) }));
vi.mock('../ui', async (original) => ({
  ...await original<typeof import('../ui')>(),
  Screen: ({ children }: { children: (Part | false)[] }) => {
    live.parts = children;
    return null;
  },
}));

const SPOKEN = { bytes: new Uint8Array([1]), type: 'audio/mpeg' };
const parts = () => live.parts.filter((part): part is Part => Boolean(part));
const made = () => parts().find(({ props }) => props.run)?.props;
const warning = () => parts().find(({ props }) => 'tone' in props)?.props;
const presses = () => parts().find(({ props }) => Array.isArray(props.children))!.props.children!;

function later<T>() {
  let land: (value: T) => void = () => {};
  return { promise: new Promise<T>((resolve) => (land = resolve)), land: (value: T) => act(async () => land(value)) };
}

async function opened() {
  live.session = { store: {}, speaker: { readLoose: vi.fn(), replay: vi.fn() } };
  const root = probeRoot();
  await act(() => root.render(<SpeakerScreen back={null} />));
  await act(() => parts().find(({ props }) => props.label === READ_TEXT)!.props.onChange!('읽을 글'));
  return { root, speaker: live.session.speaker, make: () => act(async () => presses()[1]!.props.onClick()) };
}

it('holds the file once it is made, and says why it did not sound to its end', async () => {
  const { root, speaker, make } = await opened();
  const heard = later<unknown>();
  speaker.readLoose.mockResolvedValue({ ok: true, spoken: SPOKEN, heard: heard.promise });
  await make();
  expect(speaker.readLoose).toHaveBeenCalledWith('읽을 글', expect.any(AbortSignal));
  expect(made()!.run).toMatchObject({ spoken: SPOKEN, name: '읽을 글', playing: true, failure: null });
  await heard.land({ kind: 'unplayable' });
  expect(made()!.run).toMatchObject({ spoken: SPOKEN, playing: false, failure: { kind: 'unplayable' } });
  await act(() => root.unmount());
});

it('shows the newest press alone: what an older one settles after it changes nothing', async () => {
  const { root, speaker, make } = await opened();
  const first = later<unknown>();
  const again = later<unknown>();
  speaker.readLoose.mockResolvedValue({ ok: true, spoken: SPOKEN, heard: first.promise });
  speaker.replay.mockReturnValue(again.promise);
  await make();
  await act(async () => made()!.onListen!());
  expect(speaker.readLoose.mock.calls[0]![1].aborted).toBe(true);
  await first.land({ kind: 'unplayable' });
  expect(made()!.run).toMatchObject({ playing: true, failure: null });
  await again.land({ kind: 'stopped' });
  expect(made()!.run).toMatchObject({ playing: false, failure: null });
  await act(() => root.unmount());
});

it('says a failed making with 다시 시도 where another try may pass, and nothing of one the listener stopped', async () => {
  const { root, speaker, make } = await opened();
  speaker.readLoose.mockResolvedValueOnce({ ok: false, failure: { kind: 'not-audio' } });
  await make();
  expect(warning()!.action).toMatchObject({ label: ACTS.retry.label });
  speaker.readLoose.mockResolvedValueOnce({ ok: false, failure: { kind: 'empty', quotes: false } });
  await make();
  expect(warning()!.action).toBeUndefined();
  speaker.readLoose.mockResolvedValueOnce({ ok: false, failure: { kind: 'stopped' } });
  await make();
  expect([warning(), made()]).toEqual([undefined, undefined]);
  await act(() => root.unmount());
});
