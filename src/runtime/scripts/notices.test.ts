import { expect, it } from 'vitest';
import { LIMITS } from '../../tool-api/limits';
import type { ObjectStore } from '../store/store';
import { ScriptInteractions } from './interactions';

const tool = { get: () => ({}) } as unknown as ObjectStore;
const from = { kind: 'module' as const, id: 'm' };

it('drops a plugin’s words past its notices a minute, and files its failures past them with no toast, each told once', () => {
  const interactions = new ScriptInteractions(tool, new AbortController().signal);
  const said = (tone: 'normal' | 'error') => interactions.note('chat', { kind: 'said', tone, text: tone, pressed: false }, from);
  for (let i = 0; i <= LIMITS.noticesAMinute.value; i++) said('normal');
  said('error');
  interactions.report('chat', new Error('boom'), from);
  interactions.report('chat', new Error('boom'), from);
  const { notes } = interactions.snapshot();
  expect(notes.map(({ kind, quiet }) => [kind, quiet ?? false])).toEqual([
    ...Array(LIMITS.noticesAMinute.value).fill(['said', false]),
    ['said', true],
    ['failed', true],
  ]);
});
