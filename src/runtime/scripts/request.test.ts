import { expect, it } from 'vitest';
import { sentBack } from './request';

it('leaves out a message a listener emptied, and keeps one that still carries its pictures', () => {
  const sent = [
    { message: { role: 'system' as const, content: '[gate]' } },
    { message: { role: 'user' as const, content: 'look', inlays: ['picture'] }, origin: 'm1' },
  ];
  const answered = [
    { role: 'system', content: '' },
    { role: 'user', content: '', memo: 'm1' },
    { role: 'system', content: 'kept' },
  ];
  expect(sentBack(sent, answered, 'memo')).toEqual([
    { message: { role: 'user', content: '', inlays: ['picture'] }, origin: 'm1' },
    { message: { role: 'system', content: 'kept' } },
  ]);
});
