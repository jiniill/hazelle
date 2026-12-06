import { expect, it } from 'vitest';
import { toolId } from '../../model/tool';
import { pluginChat, testServer, TURNING, type PluginRun } from '../testing';
import type { Session } from '../session';
import { applyDraft } from './drafts';
import { startDraft, type Start } from './starts';
import { setToolSettings } from './store';

const server = testServer();
// A start opened as a draft and applied.
const started = (start: Start, test: (run: PluginRun, reply: Hazelle.At, session: Session, module: string) => Promise<void>) => pluginChat(server, async (session) => {
  const draft = await startDraft(session.store, 'jin', start);
  if (!draft.ok) throw new Error(draft.error);
  const applied = await applyDraft(session.store, session.files, draft.data);
  if (!applied.ok) throw new Error(applied.error);
  return applied.data.id;
}, test);

it('opens the badge start as a draft of the account\'s own that counts a reply and a message picked by its action', () => started('badge', async (run, reply, session, module) => {
  expect(session.store.get('tool', toolId(module))!.value.manifest).toMatchObject({ author: 'jin', displayName: '글자 수 배지', actions: [{ id: 'count', label: '글자 수 세기' }] });
  expect(await run({ kind: 'reply', reply: { ...reply, kind: 'new', cut: null } })).toMatchObject({ tool: { badges: [{ index: 1, text: '13자' }] } });
  expect(await run({ kind: 'action', item: 'count', message: { ...reply, index: 0 } })).toMatchObject({ tool: { badges: [{ index: 0, text: '5자' }] } });
}));

it('answers the slot start\'s setting as the turn\'s prompt text', () => started('slot', async (run, _reply, session, module) => {
  expect(await run({ kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } })).toMatchObject({ value: '장면 묘사는 세 문단을 넘기지 않는다.' });
  await setToolSettings(session, module, { note: '' });
  expect(await run({ kind: 'prompt', turn: { memory: false, memoryBlock: true, ...TURNING } })).toMatchObject({ value: null });
}));

it('wraps the typed text by the composer start\'s setting', () => started('composer', async (run, _reply, session, module) => {
  expect(await run({ kind: 'input', item: 'wrap', text: '웃는다' })).toMatchObject({ value: '*웃는다*' });
  await setToolSettings(session, module, { mark: '()' });
  expect(await run({ kind: 'input', item: 'wrap', text: '웃는다' })).toMatchObject({ value: '(웃는다)' });
}));

it('counts replies in the state start\'s chat state and badges the count', () => started('state', async (run, reply) => {
  expect(await run({ kind: 'reply', reply: { ...reply, kind: 'new', cut: null } })).toMatchObject({ tool: { badges: [{ index: 1, text: '1번째' }] }, writes: [[expect.stringContaining(':count'), ' 1']] });
  expect(await run({ kind: 'menu', item: 'reset' })).toMatchObject({ writes: [[expect.stringContaining(':count'), ' 0']] });
}));
