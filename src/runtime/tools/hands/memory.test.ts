import { expect, it } from 'vitest';
import type { ChatScope } from '../../../engine/render';
import type { Block } from '../../../model/prompt';
import { turnOf } from './memory';

it("tells a turn whether the chat's prompt has a 장기 기억 block, the utility prompt's standing in for one gone", () => {
  const memory: Block = { id: 'm', name: null, kind: 'slot', slot: 'memory', role: 'system', wrapper: null };
  const chat: Block = { id: 'c', name: null, kind: 'slot', slot: 'chat', range: { from: 0, to: null } };
  const turning: Hazelle.Turning = { kind: 'new', by: 'user', reply: { index: 1, id: 'r', version: 'v' } };
  const scope = (blocks: Block[] | null, promptOut = false) => ({ promptOut, prompt: blocks && { blocks } }) as ChatScope;
  expect(turnOf(scope([chat, memory]), true, turning)).toEqual({ ...turning, memory: true, memoryBlock: true });
  expect(turnOf(scope([chat]), true, turning)).toEqual({ ...turning, memory: true, memoryBlock: false });
  expect(turnOf(scope(null), false, turning)).toEqual({ ...turning, memory: false, memoryBlock: false });
  expect(turnOf(scope([chat], true), false, turning)).toEqual({ ...turning, memory: false, memoryBlock: true });
});
