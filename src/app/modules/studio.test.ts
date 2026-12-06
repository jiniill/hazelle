import { expect, it } from 'vitest';
import type { ChatScope } from '../../engine/render';
import type { ToolManifest } from '../../tool-api/manifest';
import { SAMPLE } from '../common/code/sample';
import { fixAsk, lineRange, testEvent, testPicks } from './studio';

const manifest: ToolManifest = { api: 1, name: 'n', author: 'a', displayName: 'N', version: '1', description: '', uses: ['memory'], page: null, menu: [], settings: [], actions: [{ id: 'redo', label: '다시' }], inputs: [{ id: 'tidy', label: '다듬기' }], composer: { label: '글' }, functions: [{ name: 'roll', description: 'Rolls a die.', parameters: { type: 'object' } }] };
const message = (id: string, role: 'user' | 'assistant') => ({ id: `${id}-v`, message: id, seed: '', role, text: id, time: null });

it('offers the turn\'s stages and each declared item and runs one on the chat as it stands, none on a chat without the message it needs, without the request it needs or on arguments that are no object', () => {
  expect(testPicks(manifest).map(({ value }) => value)).toEqual(['reply', 'sending', 'prompt', 'requesting', 'calling', 'replying', 'showing', 'change', 'action:redo', 'input:tidy', 'tool:roll']);
  const scope: ChatScope = { ...SAMPLE, greeting: { index: 0 }, messages: [message('greet', 'assistant'), message('said', 'user'), message('told', 'assistant'), message('again', 'user')] };
  expect(testEvent('reply', scope, '', manifest)).toEqual({ kind: 'reply', reply: { index: 1, id: 'told', version: 'told-v', kind: 'new', cut: null } });
  expect(testEvent('action:redo', scope, '', manifest)).toEqual({ kind: 'action', item: 'redo', message: { index: 2, id: 'again', version: 'again-v' } });
  expect(testEvent('input:tidy', scope, 'hi', manifest)).toEqual({ kind: 'input', item: 'tidy', text: 'hi' });
  expect(testEvent('prompt', scope, '', manifest)).toEqual({ kind: 'prompt', turn: { memory: true, memoryBlock: false, kind: 'new', by: 'user', reply: { index: 3, id: 'test-reply', version: 'test-reply' } } });
  // Offered only to a plugin that declares the chat's 삽화, as a press on the last reply.
  const holds = { ...manifest, uses: ['illustrate' as const] };
  expect(testPicks(holds).map(({ value }) => value)).toContain('illustrate');
  expect(testEvent('illustrate', scope, '', holds)).toEqual({ kind: 'illustrate', ask: { message: { index: 1, id: 'told', version: 'told-v' }, paragraphs: ['told'], count: 1, auto: false, paid: false } });
  expect(testEvent('tool:roll', scope, '{"sides":6}', manifest)).toMatchObject({ kind: 'tool', name: 'roll', args: { sides: 6 }, turn: { round: 1 } });
  expect(testEvent('tool:roll', scope, ' ', manifest)).toMatchObject({ kind: 'tool', name: 'roll', args: {} });
  expect(testEvent('replying', scope, '', manifest)).toEqual({ kind: 'replying', text: 'told', turn: { kind: 'new', by: 'user', reply: { index: 1, id: 'told', version: 'told-v' } } });
  expect(testEvent('showing', scope, '', manifest)).toEqual({ kind: 'showing', shown: [{ at: { index: 2, id: 'again', version: 'again-v' }, text: 'again', translated: false }] });
  expect(testEvent('showing', { ...scope, messages: scope.messages.slice(0, 1) }, '', manifest)).toEqual({ kind: 'showing', shown: [{ at: null, text: 'greet', translated: false }] });
  expect(testEvent('change', scope, '', manifest)).toEqual({ kind: 'change', change: { index: 2, id: 'again', version: 'again-v', kind: 'edit' } });
  const request: Hazelle.RequestMessage[] = [{ role: 'system', content: 'be kind' }, { role: 'user', content: 'again', message: 'again' }];
  expect(testEvent('requesting', scope, '', manifest, request)).toMatchObject({ kind: 'requesting', messages: request });
  expect(testEvent('calling', scope, '', manifest, request)).toEqual({ kind: 'calling', role: 'main', messages: [{ role: 'system', content: 'be kind' }, { role: 'user', content: 'again' }] });
  expect(testEvent('requesting', scope, '', manifest)).toBeNull();
  expect(testEvent('reply', { ...scope, messages: scope.messages.slice(0, 2) }, '', manifest)).toBeNull();
  expect(testEvent('replying', { ...scope, messages: scope.messages.slice(0, 2) }, '', manifest)).toBeNull();
  expect(testEvent('tool:roll', scope, '[6]', manifest)).toBeNull();
});

it('asks to fix the error with its line as the body numbers it, and without one when the error has none', () => {
  expect(fixAsk('boom', '응답을 저장한 뒤', 'a\n  b()\n', 2)).toBe('테스트에서 난 오류를 수정해 주세요.\n실행 시점: 응답을 저장한 뒤\n오류: boom\n2번째 줄: b()');
  expect(fixAsk('boom', '요청을 만들 때', 'a', null)).toBe('테스트에서 난 오류를 수정해 주세요.\n실행 시점: 요청을 만들 때\n오류: boom');
});

it('selects a line counted from 1, and nothing for a line the text does not hold', () => {
  expect(lineRange('a\n  bc\nd', 2)).toEqual([2, 6]);
  expect(lineRange('a\n  bc\nd', 0)).toEqual([0, 0]);
  expect(lineRange('a\n  bc\nd', 4)).toEqual([0, 0]);
});
