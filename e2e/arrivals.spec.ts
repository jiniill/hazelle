import { expect, test } from '@playwright/test';
import { assignFake, CARD, enter, fakeProvider, importFile, pickBot, saving } from './helpers';

function pauseStream() {
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => { finish = resolve; });
  return { waiting, finish };
}

test('a background reply waits in the list across a reload and the optional toast goes to its chat', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dot = page.getByRole('img', { name: '새 응답', exact: true });
  const toast = page.getByRole('status').filter({ hasText: '응답이 도착했어요' });
  const sendAway = async (text = 'hi') => {
    const { waiting, finish } = pauseStream();
    await fakeProvider(undefined, waiting);
    try {
      await page.getByLabel('메시지', { exact: true }).fill(text);
      await button('보내기').click();
      await expect(page.getByRole('article').last()).toContainText('Mira smiles.');
      const url = page.url();
      await button('새 채팅').click();
      await expect(page.getByRole('article')).toHaveCount(1);
      return url;
    } finally {
      finish();
    }
  };

  await fakeProvider();
  await assignFake(page, await enter(page), ['대화 모델']);
  await page.goto('/');
  await (await importFile(page, pickBot, CARD)).getByRole('button', { name: '새 채팅', exact: true }).click();
  const first = await sendAway('first');
  await expect(dot).toBeVisible();
  const second = await sendAway('second');
  await expect(dot).toHaveCount(2);
  const row = page.getByRole('complementary', { name: '캐릭터 목록' }).getByRole('link', { name: /^first/ });
  const title = row.getByText('first', { exact: true });
  const preview = row.getByText(/smiles/);
  const titleWeight = () => title.evaluate((element) => Number(element.ownerDocument.defaultView!.getComputedStyle(element).fontWeight));
  const weight = await titleWeight();
  const color = await preview.evaluate((element) => element.ownerDocument.defaultView!.getComputedStyle(element).color);
  const face = page.getByRole('link', { name: 'Mira, 새 응답', exact: true });
  await expect(face).toHaveAttribute('href', new URL(first).pathname);
  await face.click();
  await expect(page).toHaveURL(first);
  await expect(dot).toHaveCount(1);
  await page.keyboard.press('Alt+n');
  await expect(page).toHaveURL(second);
  await expect(dot).toHaveCount(0);
  expect(await titleWeight()).toBeLessThan(weight);
  await expect(preview).not.toHaveCSS('color', color);
  await page.keyboard.press('Alt+n');
  await expect(page).toHaveURL(second);
  await sendAway();
  await expect(dot).toBeVisible();
  await expect(toast).toHaveCount(0);
  await button('접기').click();
  await expect(button('펼치기, 새 응답')).toBeVisible();
  await page.setViewportSize({ width: 360, height: 740 });
  await page.reload();
  await button('채팅 목록, 새 응답').click();
  await expect(dot).toBeVisible();
  const other = await page.context().newPage();
  await other.setViewportSize({ width: 360, height: 740 });
  await other.goto(page.url());
  const inOther = other.getByRole('img', { name: '새 응답', exact: true });
  await expect(inOther).toBeVisible();
  await page.bringToFront();
  await button('모든 캐릭터').click();
  await page.getByRole('link', { name: /Mira.*새 응답/ }).click();
  await expect(page).toHaveURL(second);
  await expect(page.getByRole('article').last()).toContainText('Mira smiles.');
  await expect(button('채팅 목록')).toBeVisible();
  await expect(inOther).toHaveCount(0);
  await other.close();
  const chat = page.url();

  await page.goto('/settings/sounds');
  const alerts = page.getByRole('switch', { name: '응답 도착 알림' });
  await expect(alerts).not.toBeChecked();
  await alerts.click();
  await expect(page.getByRole('switch', { name: '알림음' })).not.toBeChecked();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(chat);
  await button('펼치기').click();
  await expect(dot).toHaveCount(0);
  await sendAway();
  await expect(dot).toBeVisible();
  await toast.getByRole('button', { name: '보기' }).click();
  await expect(page).toHaveURL(chat);
  await expect(dot).toHaveCount(0);
});

test('the list waits for the automatic translation before offering the reply', async ({ page }) => {
  await fakeProvider();
  await assignFake(page, await enter(page), ['대화 모델', '보조 모델']);
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await (await importFile(page, pickBot, CARD)).getByRole('button', { name: '새 채팅', exact: true }).click();
  await button('채팅 설정').click();
  const panel = page.getByRole('complementary', { name: '채팅 설정', exact: true });
  await panel.getByRole('button', { name: /^번역/ }).click();
  const saved = saving(page);
  await panel.getByRole('switch', { name: '응답 번역' }).click();
  await saved;
  await button('채팅 설정 닫기').click();

  const reply = pauseStream();
  const translation = pauseStream();
  const list = page.getByRole('complementary', { name: '캐릭터 목록' });
  const dot = list.getByRole('img', { name: '새 응답' });
  await fakeProvider(() => ['The lantern is lit.'], reply.waiting);
  try {
    await page.getByLabel('메시지', { exact: true }).fill('lantern');
    await button('보내기').click();
    await expect(page.getByRole('article').last()).toContainText('The lantern is lit.');
    await button('새 채팅').click();
    await expect(list.getByText('생성 중')).toBeVisible();
    await fakeProvider(() => ['등불이 ', '켜졌어요.'], translation.waiting);
    reply.finish();
    await expect(list.getByText('번역 중')).toBeVisible();
    await expect(dot).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Mira, 번역 중' })).toBeVisible();
  } finally {
    reply.finish();
    translation.finish();
  }
  await expect(dot).toBeVisible();
  await expect(list.getByText('번역 중')).toHaveCount(0);
  await page.keyboard.press('Alt+n');
  await expect(page.getByRole('article').last()).toContainText('등불이 켜졌어요.');
  await expect(dot).toHaveCount(0);
});
