import { expectTypeOf, it } from 'vitest';
import type { Ledger } from './ledger';

it('asks for every field of a concept, of each member of a union', () => {
  type Concept = { name: string; stamp?: number } | { name: string; secret: string };
  expectTypeOf<{ name: true; stamp: string; secret: string }>().toExtend<Ledger<Concept>>();
  expectTypeOf<{ name: true; stamp: string }>().not.toExtend<Ledger<Concept>>();
});
