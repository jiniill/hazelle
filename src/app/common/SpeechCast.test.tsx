import { act, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import type { SpeechRole } from '../../model/speech';
import type { SpeechRoute } from '../../runtime/tasks/speech';
import { probeRoot } from '../ui/probe';
import { RoleDialog, SpeechCast } from './SpeechCast';

type Pressed = ReactElement<{ onClick: () => void; disabled?: boolean; children?: ReactNode }>;
type Row = ReactElement<{ title: string; onClick: () => void; control: Pressed }>;
type Edited = ReactElement<{ onSave: (role: SpeechRole) => Promise<boolean> }>;
type Field = ReactElement<{ value: string; error?: string; onChange: (value: string) => void }>;
type Picker = ReactElement<{ control: ReactElement<{ onPick: (voice: SpeechRole['voice']) => void }> }>;

const live = vi.hoisted(() => ({
  judge: {} as object,
  setRoles: vi.fn(async () => ({ ok: true }) as { ok: boolean; error?: string }),
  toast: { error: vi.fn(), failed: vi.fn(), undoable: vi.fn() },
  section: null as { children: unknown[] } | null,
  dialog: null as { children: [Field, Picker]; actions: Pressed } | null,
}));
vi.mock('../session', () => ({ useStore: () => ({ get: () => undefined }), useSettings: () => ({}), useConnections: () => [] }));
vi.mock('../toast', () => ({ useToast: () => live.toast }));
vi.mock('../shell/router', () => ({ navigate: () => {} }));
vi.mock('../ui/overlays/Hint', () => ({ Hint: () => null }));
vi.mock('../../runtime/models/assignment', () => ({ decideModel: () => live.judge }));
vi.mock('../../runtime/library/characters', async (original) => ({ ...(await original<typeof import('../../runtime/library/characters')>()), setRoles: live.setRoles }));
// Under the probe there is no element to draw into, so the section and the dialog hand their parts to the test.
vi.mock('../ui', async (original) => {
  const ui = await original<typeof import('../ui')>();
  return {
    ...ui,
    Section: (props: Parameters<typeof ui.Section>[0]) => (typeof window === 'undefined' ? <ui.Section {...props} /> : ((live.section = props as never), null)),
    Dialog: (props: Parameters<typeof ui.Dialog>[0]) => ((live.dialog = props as never), null),
  };
});

const route = { connection: { id: 'eleven' }, model: { id: 'v3' } } as unknown as SpeechRoute;
const voice = (name: string, connection = 'eleven') => ({ connection, id: name.toLowerCase(), name });
const MINA = { name: '미나', voice: voice('Sarah') };
const JUNHO = { name: '준호', voice: voice('Charlie') };
const shown = (roles: SpeechRole[]) => renderToStaticMarkup(<SpeechCast id="c" route={route} roles={roles} />);
// The section's part whose props hold key.
const part = <T extends ReactElement>(key: string) => (live.section!.children as (ReactElement<object> | false)[]).find((each) => each && key in each.props) as T;
const rows = () => part<ReactElement<{ children: Row[] }>>('box').props.children;
const edited = () => part<Edited>('onSave');

afterEach(() => {
  live.judge = {};
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('says an empty cast is empty with 배역 추가 under the words, and no 판단 모델 warning before there is a member', () => {
  live.judge = { kind: 'no-model' };
  const empty = shown([]);
  expect(empty).toMatch(/배역이 없어요\..*배역 추가/);
  expect(empty).not.toContain('판단 모델이 필요해요');
  expect(empty).not.toContain('0명');
});

it('lists each member with its face, name and voice, counted by the title', () => {
  const html = shown([MINA, JUNHO]);
  expect(html).toContain('2명');
  expect(html).toMatch(/미.*미나.*Sarah.*준.*준호.*Charlie/s);
  expect(html).toContain('aria-label="미나 삭제"');
  expect(html).not.toContain('배역이 없어요.');
});

it("warns on the member whose voice is on another connection than the 음성 모델's, and on no other", () => {
  const html = shown([MINA, { name: '점장', voice: voice('Kore', 'google') }]);
  expect(html.match(/aria-label="음성 모델과 다른 연결의 목소리예요\."/g)).toHaveLength(1);
  expect(html.indexOf('음성 모델과 다른 연결의 목소리예요.')).toBeGreaterThan(html.indexOf('Sarah'));
});

it('says, above the members kept as they are, that no 판단 모델 reads them, with the way to 설정 › 모델 관리', () => {
  live.judge = { kind: 'no-model' };
  const html = shown([MINA]);
  expect(html).toContain('배역을 나눠 읽으려면 판단 모델이 필요해요. 판단 모델이 지정되지 않았어요.');
  expect(html).toContain('설정 › 모델 관리 열기');
  expect(html.indexOf('판단 모델이 필요해요')).toBeLessThan(html.indexOf('미나'));
  live.judge = {};
  expect(shown([MINA])).not.toContain('판단 모델이 필요해요');
});

it('adds a member last, changes one in its place, and removes one with an undo', async () => {
  const root = probeRoot();
  try {
    await act(() => root.render(<SpeechCast id="c" route={route} roles={[MINA, JUNHO]} />));
    await act(() => (live.section as unknown as { action: Pressed }).action.props.onClick());
    await act(async () => void (await edited().props.onSave({ name: '점장', voice: voice('George') })));
    expect(live.setRoles).toHaveBeenLastCalledWith(expect.anything(), 'c', [MINA, JUNHO, { name: '점장', voice: voice('George') }]);
    await act(() => rows()[1]!.props.onClick());
    await act(async () => void (await edited().props.onSave({ name: '준호', voice: voice('Roger') })));
    expect(live.setRoles).toHaveBeenLastCalledWith(expect.anything(), 'c', [MINA, { name: '준호', voice: voice('Roger') }]);
    await act(async () => rows()[0]!.props.control.props.onClick());
    expect(live.setRoles).toHaveBeenLastCalledWith(expect.anything(), 'c', [JUNHO]);
    expect(live.toast.undoable).toHaveBeenCalledWith("'미나' 배역을 삭제했어요.", expect.any(Function));
  } finally {
    await act(() => root.unmount());
  }
});

it("says a refusal in setRoles's words, and leaves the dialog open", async () => {
  live.setRoles.mockResolvedValueOnce({ ok: false, error: 'too-many' });
  const root = probeRoot();
  try {
    await act(() => root.render(<SpeechCast id="c" route={route} roles={[MINA]} />));
    await act(() => (live.section as unknown as { action: Pressed }).action.props.onClick());
    let saved = true;
    await act(async () => void (saved = await edited().props.onSave(JUNHO)));
    expect(saved).toBe(false);
    expect(live.toast.error).toHaveBeenCalledWith('배역은 254명까지 추가할 수 있어요.');
    expect(edited()).toBeTruthy();
  } finally {
    await act(() => root.unmount());
  }
});

it('holds its confirm until a name and a voice are both given, and says a name already in the cast at the field', async () => {
  const onSave = vi.fn(async () => true);
  const root = probeRoot();
  const field = () => live.dialog!.children[0];
  const confirm = () => live.dialog!.actions;
  try {
    await act(() => root.render(<RoleDialog route={route} role={undefined} taken={['미나']} onSave={onSave} onClose={() => {}} />));
    expect(confirm().props.disabled).toBe(true);
    await act(() => field().props.onChange('준호'));
    expect(confirm().props.disabled).toBe(true);
    await act(() => live.dialog!.children[1].props.control.props.onPick(voice('Charlie')));
    expect(confirm().props.disabled).toBe(false);
    await act(() => field().props.onChange(' 미나 '));
    expect(field().props.error).toBe('이미 있는 배역 이름이에요.');
    expect(confirm().props.disabled).toBe(true);
  } finally {
    await act(() => root.unmount());
  }
});
