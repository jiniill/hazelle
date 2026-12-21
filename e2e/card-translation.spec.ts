import { expect, test } from '@playwright/test';
import { assignFake, CARD, enter, fakeProvider, importFile, pickBot } from './helpers';

test('번역하기 on the character screen translates the part it stands in, for that screen alone: the new chat beside it keeps its greeting as drawn (design F6)', async ({ page }) => {
  // The greeting's CBS goes out as a protect token, which the answer must bring back.
  const asked = await fakeProvider(() => ['번역된 문장이에요. ⟦1⟧']);
  await assignFake(page, await enter(page), ['대화 모델', '보조 모델']);
  await page.goto('/');
  await (await importFile(page, pickBot, CARD)).getByRole('button', { name: '새 채팅', exact: true }).click();
  const greeting = page.getByRole('article').first();
  await expect(greeting).toContainText('Welcome to the inn.');
  await page.getByRole('complementary', { name: '캐릭터 목록' }).getByRole('button', { name: /^Mira/ }).first().click();
  const editor = page.getByRole('complementary', { name: '캐릭터', exact: true });
  await editor.getByRole('button', { name: /^첫인사/ }).click();
  await editor.getByRole('group', { name: '보기', exact: true }).getByRole('button', { name: '번역', exact: true }).click();
  await editor.getByRole('button', { name: '번역하기', exact: true }).click();
  await expect(editor.getByRole('textbox', { name: '첫인사 1', exact: true })).toHaveValue('번역된 문장이에요. {{random::amber::birch}}');
  // The card's 설명 is another part's.
  expect(asked).toHaveLength(1);
  await expect(greeting).toContainText('Welcome to the inn.');
  await expect(greeting).not.toContainText('번역된 문장이에요.');
  await fakeProvider();
});
