import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { SpeechSetup } from '../../runtime/library/characters';
import { speechTool } from './ChatSpeech';

const live = vi.hoisted(() => ({ judge: {} as object }));
vi.mock('../session', () => ({ useStore: () => ({}), useSettings: () => ({}), useConnections: () => [] }));
vi.mock('../../runtime/models/assignment', () => ({ decideModel: () => live.judge }));
vi.mock('../common/SpeechRows', () => ({ SpeechRows: ({ children }: { children: ReactNode }) => children }));
vi.mock('../common/TaskPrompt', () => ({ PerCharacter: () => null }));
vi.mock('../ui/overlays/Hint', () => ({ Hint: () => null }));

const voice = { connection: 'eleven', id: 'sarah', name: 'Sarah' };
const form = (roles: SpeechSetup['roles']) =>
  renderToStaticMarkup(speechTool({ speech: { auto: false, own: false, roles, voices: { picked: {}, defaults: null } } as SpeechSetup, card: { name: '카페' }, onChange: () => {}, onOwnChange: () => {}, onVoicesChange: () => {}, onCast: () => {}, player: null }).open as ReactElement);

it("counts a character's 배역 in one row that opens its editor, and draws none for a character without them", () => {
  const cast = form([{ name: '미나', voice }, { name: '준호', voice }]);
  expect(cast).toMatch(/배역.*2명/s);
  expect(cast).not.toContain('미나');
  expect(form(undefined)).not.toContain('배역');
});

it('says under the row that no 판단 모델 reads the 배역', () => {
  live.judge = { kind: 'no-model' };
  expect(form([{ name: '미나', voice }])).toContain('배역을 나눠 읽으려면 판단 모델이 필요해요.');
  live.judge = {};
  expect(form([{ name: '미나', voice }])).not.toContain('판단 모델');
});
