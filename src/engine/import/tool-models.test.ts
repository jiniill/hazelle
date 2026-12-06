import { expect, it } from 'vitest';
import { readTool } from './tool';

const read = (lines: string) => readTool(new TextEncoder().encode(`//@api 1\n//@name notes\n//@author jin\n${lines}`));

it('reads image and decision models of a plugin\'s own beside its text ones, each declaring its call, under one count and one set of ids', () => {
  expect(read('//@model quick 빠른\n//@image-model fast 빠른 그림\n//@decide-model judge 판정\n')).toMatchObject({
    ok: true,
    tool: { manifest: { uses: ['model', 'draw', 'decide'], models: [{ id: 'quick', label: '빠른' }, { id: 'fast', label: '빠른 그림', kind: 'image' }, { id: 'judge', label: '판정', kind: 'decide' }] } },
  });
  expect(read('//@image-model fast 그림\n')).toMatchObject({ ok: true, tool: { manifest: { uses: ['draw'] } } });
  expect(read('//@model fast 빠른\n//@image-model fast 그림\n')).toMatchObject({ ok: false });
  expect(read(Array.from({ length: 9 }, (_, at) => `//@${at % 2 ? 'image-model' : 'decide-model'} m${at} 모델\n`).join(''))).toMatchObject({ ok: false });
});
