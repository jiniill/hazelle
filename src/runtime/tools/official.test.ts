import { readFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import { readTool } from '../../engine/import/tool';
import type { ToolReach } from '../../engine/script-api';
import { setModels } from '../library/pack';
import type { Session } from '../session';
import { pluginChat, testServer, type PluginRun } from '../testing';
import { importTool } from './store';

const server = testServer();
// An official plugin (plugins/official) as its file is, with its model calls allowed.
const official = (name: string, test: (run: PluginRun, reply: Hazelle.At, session: Session, module: string) => Promise<void>) => pluginChat(server, async (session) => {
  const read = readTool(new Uint8Array(await readFile(`plugins/official/${name}.js`)));
  if (!read.ok) throw new Error(read.failure.kind);
  const saved = await importTool(session.store, session.files, read.tool);
  if (!saved.ok) throw new Error(saved.error);
  await setModels(session.store, { kind: 'module', id: saved.data.id }, true);
  return saved.data.id;
}, test);

it('scores each reply with the decision model, keeps the sum in chat state, badges it and tells the prompt', () => official('affinity', async (run, reply) => {
  const decide = vi.fn<ToolReach['decide']>(async () => ({ ok: true, model: 'd', answers: { change: { type: 'score', score: 3.5, probabilities: [0, 0, 0, 0.5, 0.5] } } }));
  expect(await run({ kind: 'prompt', turn: { memory: false } })).toMatchObject({ value: null });
  expect(await run({ kind: 'reply', reply }, { decide })).toMatchObject({ tool: { badges: [{ index: 1, text: '♥8 ▲8' }] }, writes: [[expect.stringContaining(':affinity'), ' 8']] });
  expect(decide.mock.calls[0]!.slice(0, 2)).toEqual(['User: hello\n\nCharacter: The tide turns.', { change: expect.objectContaining({ type: 'score', criteria: expect.any(Array) }) }]);
  // No decision model: nothing is written, and the chat is told.
  const refused = await run({ kind: 'reply', reply }, { decide: async () => ({ ok: false, reason: 'no-model' }) });
  expect(refused.writes).toEqual([]);
  expect(await run({ kind: 'menu', item: 'reset' })).toMatchObject({ writes: [[expect.stringContaining(':affinity'), ' 0']] });
}));

it('rolls the dice the chat model asks for, within their bounds, and keeps the last roll', () => official('dice', async (run) => {
  const rolled = await run({ kind: 'tool', name: 'roll', args: { count: 3, sides: 6, reason: '문 따기' } });
  expect(rolled.value).toMatch(/^3d6 = \[[1-6], [1-6], [1-6]\], total \d+$/);
  expect(rolled.writes).toEqual([[expect.stringContaining(':last'), expect.stringContaining('문 따기 · 3d6: ')]]);
  expect((await run({ kind: 'tool', name: 'roll', args: { count: 99, sides: 1 } })).value).toMatch(/^20d2 = /);
}));

it('rewrites the typed text with the aux model in the direction its setting says, and leaves it on a refusal', () => official('polish', async (run) => {
  const model = vi.fn<ToolReach['model']>(async () => ({ success: true, result: ' 그녀는 웃었다. ' }));
  expect(await run({ kind: 'input', item: 'polish', text: '그녀는 웃엇다' }, { model })).toMatchObject({ value: '그녀는 웃었다.' });
  expect(model.mock.calls[0]!.slice(0, 2)).toEqual(['aux', [{ role: 'system', content: expect.stringContaining('Fix awkward wording') }, { role: 'user', content: '그녀는 웃엇다' }]]);
  expect((await run({ kind: 'input', item: 'polish', text: '그녀는 웃엇다' }, { model: async () => ({ success: false, result: '', reason: 'no-model' }) })).value).toBeUndefined();
  expect((await run({ kind: 'input', item: 'polish', text: '  ' }, { model })).value).toBeUndefined();
}));
