import { expect, it } from 'vitest';
import { describeImportFailure } from './importFailure';
import { UNREADABLE_FILE } from './words';

it('asks for the original when a picture has no character data, keeping damage distinct', () => {
  const read = (detail: string) => describeImportFailure({ kind: 'unreadable', detail });
  for (const detail of ['the PNG holds no card', 'not a character card']) expect(read(detail)).toMatch(/캐릭터 정보.*원본 파일/);
  expect(read('not a PNG')).toBe(UNREADABLE_FILE);
});
