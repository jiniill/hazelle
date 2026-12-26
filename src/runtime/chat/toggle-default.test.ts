import { expect, it } from 'vitest';
import { blankCard } from '../../engine/import/card';
import type { Toggle } from '../../model/prompt';
import { accountSettings } from '../account-settings';
import { setToggleValues } from '../library/characters';
import type { ObjectStore } from '../store/store';
import { testServer } from '../testing';
import { keepAsDefault } from './toggle-default';

const server = testServer();
const SIMS: Toggle = { key: 'sims', label: '시뮬레이터', kind: 'check', default: '0' };
const LENGTH: Toggle = { key: 'length', label: '길이', kind: 'choice', options: ['짧게', '길게'], default: '0' };
const STORM: Toggle = { key: 'storm', label: '폭풍', kind: 'text', default: '' };

async function begun(store: ObjectStore) {
  const prompt = await store.create('prompt', { name: 'P', blocks: [], toggles: [SIMS, LENGTH], authorNote: '', models: {} });
  const character = await store.create('character', { card: { ...blankCard('루나'), toggles: [STORM] }, folder: null, loreFolders: [] });
  if (!prompt.ok || !character.ok) throw new Error('not made');
  const chatOf = async (owner: string | null) => {
    const made = await store.create('chat', { title: null, character: owner, models: {}, prompt: prompt.data.id });
    if (!made.ok) throw new Error(made.error);
    return made.data.value;
  };
  return {
    prompt: { from: 'conversation' as const, id: prompt.data.id },
    card: { from: 'card' as const, id: character.data.id },
    defaults: () => store.get('prompt', prompt.data.id)!.value.toggles.map((line) => ('key' in line ? line.default : null)),
    character: () => store.get('character', character.data.id)!.value,
    own: await chatOf(character.data.id),
    bare: await chatOf(null),
  };
}

it("makes a chat's value the default where the toggle is declared and lets the character's own go, which its undo takes back", async () => {
  const { store } = await server.account();
  const { prompt, card, defaults, character, own, bare } = await begun(store);

  await setToggleValues(store, own.character, { sims: '1', length: '1', storm: '비' });
  const kept = await keepAsDefault(store, own, prompt, SIMS);
  if (!kept.ok) throw new Error(kept.error);
  expect(defaults()).toEqual(['1', '0']);
  expect(character().toggles).toEqual({ length: '1', storm: '비' });

  expect(await kept.data()).toMatchObject({ ok: true });
  expect(defaults()).toEqual(['0', '0']);
  expect(character().toggles).toEqual({ length: '1', storm: '비', sims: '1' });

  expect(await keepAsDefault(store, own, card, STORM)).toMatchObject({ ok: true });
  expect(character().card.toggles).toEqual([{ ...STORM, default: '비' }]);
  expect(character().toggles).toEqual({ length: '1', sims: '1' });

  await setToggleValues(store, null, { length: '1' });
  expect(await keepAsDefault(store, bare, prompt, LENGTH)).toMatchObject({ ok: true });
  expect(defaults()).toEqual(['0', '1']);
  expect(accountSettings(store).toggles).toEqual({});
});

it('refuses a toggle its owner declares no longer, with nothing written', async () => {
  const { store } = await server.account();
  const { prompt, card, defaults, character, own } = await begun(store);

  await setToggleValues(store, own.character, { sims: '1' });
  expect(await keepAsDefault(store, own, card, SIMS)).toEqual({ ok: false, error: 'gone' });
  expect(await keepAsDefault(store, own, prompt, STORM)).toEqual({ ok: false, error: 'gone' });
  expect(defaults()).toEqual(['0', '0']);
  expect(character().toggles).toEqual({ sims: '1' });
});
