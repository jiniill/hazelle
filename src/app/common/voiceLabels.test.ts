import { expect, it } from 'vitest';
import { voiceTags } from './voiceLabels';

it('words gender, accent and age in that order, each only where given, and shows an unworded value as written', () => {
  expect(voiceTags({ labels: { age: 'middle_aged', accent: 'british', gender: 'male' } })).toEqual(['남성', '영국 억양', '중년']);
  expect(voiceTags({ labels: { accent: 'transatlantic', gender: 'female' } })).toEqual(['여성', 'transatlantic']);
  expect(voiceTags({ labels: {} })).toEqual([]);
});
