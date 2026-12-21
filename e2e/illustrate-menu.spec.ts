import { expect, test } from '@playwright/test';
import { CARD, enter, importFile, pickBot, saving } from './helpers';

const studio = {
  name: 'studio.js',
  mimeType: 'text/javascript',
  buffer: Buffer.from(`//@api 1
//@name illustrator
//@author hazelle
//@display-name 작은 화실
//@uses illustrate
//@illustrate {"hide":["pov","ladder","note"]}
//@page 화실 열기
//@setting {"key":"style","type":"choice","label":"화풍","options":["수채화","유화"],"default":"수채화","illustrate":true}
//@setting {"key":"light","type":"switch","label":"자연광","default":true,"illustrate":true}
//@setting {"key":"private","type":"text","label":"작가 이름"}
if (hazelle.context === 'page') hazelle.settings().then(({ style }) => { document.body.textContent = style; });`),
};

test('only the active illustration plugin changes the chat menu, and it shares its settings with its own page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page);
  await page.goto('/plugins');
  await (await importFile(page, '플러그인 가져오기', studio)).getByRole('button', { name: '플러그인 열기', exact: true }).click();
  const permission = page.getByRole('switch', { name: '삽화 맡기기', exact: true });
  await expect(permission).toBeChecked();
  const settings = page.url();

  await page.goto('/');
  await (await importFile(page, pickBot, CARD)).getByRole('button', { name: '새 채팅', exact: true }).click();
  const open = () => page.getByRole('button', { name: '삽화', exact: true }).click();
  const menu = page.getByRole('dialog', { name: '삽화', exact: true });
  await open();
  await expect(menu.getByRole('switch', { name: '자연광' })).toBeChecked();
  await expect(menu.getByText('작가 이름')).toHaveCount(0);
  await expect(menu.getByText('삽화 노트')).toHaveCount(0);
  await menu.getByRole('button', { name: /^세부 설정/ }).click();
  for (const name of ['페르소나 시점', '삽화 수', '장면 모델']) await expect(menu.getByText(name, { exact: true })).toHaveCount(0);
  for (const name of ['만화 형식', '유료 생성 시 확인 생략', '삽화 프롬프트']) await expect(menu.getByText(name, { exact: true })).toBeVisible();

  const saved = saving(page);
  await menu.getByRole('button', { name: '유화', exact: true }).click();
  await saved;
  await menu.getByRole('button', { name: '플러그인 열기', exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(page.frameLocator('iframe[title="작은 화실"]').getByText('유화', { exact: true })).toBeVisible();
  const chat = page.url();
  await page.goto(settings);
  await expect(page.getByRole('button', { name: '유화', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const revoked = saving(page);
  await permission.click();
  await revoked;
  await page.goto(chat);
  await open();
  await expect(menu.getByText('삽화 노트', { exact: true })).toBeVisible();
  await expect(menu.getByText('장면 모델', { exact: true })).toBeVisible();
  await expect(menu.getByText('화풍')).toHaveCount(0);
  await page.goto(settings);
  const off = saving(page);
  await page.getByRole('switch', { name: '항상 켜기', exact: true }).click();
  await off;
});
