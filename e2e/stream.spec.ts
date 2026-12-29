import { expect, test } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { assignFake, CARD, enter, fakeProvider, importFile, pickBot } from './helpers';

let server: ViteDevServer;
let url: string;

test.beforeAll(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, clearScreen: false });
  await server.listen();
  url = server.resolvedUrls!.local[0]!;
});

test.afterAll(async () => { await server?.close(); });

test('the chat shows a partial reply before the provider finishes and the whole reply without a reload when frames stop', async ({ page }) => {
  let finish!: () => void;
  const afterFirst = new Promise<void>((resolve) => { finish = resolve; });
  const sent = await fakeProvider(undefined, afterFirst);
  await assignFake(page, await enter(page), ['대화 모델']);
  await page.goto('/');
  const report = await importFile(page, pickBot, CARD);
  await report.getByRole('button', { name: '새 채팅', exact: true }).click();
  await page.getByLabel('메시지', { exact: true }).fill('hi');
  const reply = page.getByRole('article').last();
  // Keep timers and the real stream running, as when only animation frames have been suspended.
  await page.evaluate(() => { Object.assign(globalThis, { requestAnimationFrame: () => 1 }); });
  try {
    await page.getByRole('button', { name: '보내기', exact: true }).click();
    await expect(reply).toContainText('쓰는 중');
    await expect(reply.getByText('Mira smiles.', { exact: true })).toHaveCSS('opacity', '1');
  } finally {
    finish();
  }
  await expect(reply.getByRole('button', { name: '다시 생성', exact: true })).toBeAttached();
  await expect(reply.getByText('Mira smiles. (bows)', { exact: true })).toHaveCSS('opacity', '1');
  expect(sent).toHaveLength(1);
});

test('page translation can replace the text under a moving ink edge', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.install({ time: new Date(2026, 0, 1) });
  await page.clock.pauseAt(new Date(2026, 0, 1, 0, 1));
  await page.goto(`${url}e2e/fixtures/stream.html?ink`);
  const story = page.locator('div[data-buttons]');
  await expect(story).toHaveAttribute('data-ink-behind', '');
  await page.clock.runFor(80);
  const line = story.locator('p.pulse');
  await expect(line).toHaveAttribute('data-ink-lit', '');
  await line.evaluate((element) => {
    const translated = element.ownerDocument.createElement('font');
    translated.textContent = '물가에서 소리가 난다.';
    element.firstChild!.replaceWith(translated);
  });
  await page.clock.runFor(160);
  await expect(story).not.toHaveAttribute('data-inked', '');
  await expect(story.locator('[data-ink-wait], [data-ink-lit]')).toHaveCount(0);
  await expect(line).toHaveText('물가에서 소리가 난다.');
  await expect(story.locator('p').last()).toHaveText('Mira lights the lantern');
  expect(errors).toEqual([]);
});

test('a growing reply keeps the picture and the animation drawn before each chunk, and moves the cursor to its end', async ({ page }) => {
  await page.goto(`${url}e2e/fixtures/stream.html`);
  const story = page.locator('div[data-buttons]');
  await expect(story.locator('p.pulse')).toBeAttached();
  type Drawn = { picture: unknown; animation: unknown };
  await story.evaluate((host) => {
    const root = host.shadowRoot!;
    (host as unknown as { drawn: Drawn }).drawn = { picture: root.querySelector('img')!, animation: root.querySelector('.pulse')!.getAnimations()[0]! };
  });
  for (const button of ['Word', 'Paragraph', 'Word']) await page.getByRole('button', { name: button, exact: true }).click();
  await expect(story.locator('p').last()).toHaveText('Rain and waits');
  const kept = await story.evaluate((host) => {
    const root = host.shadowRoot!;
    const { picture, animation } = (host as unknown as { drawn: Drawn }).drawn;
    return {
      picture: root.querySelector('img') === picture,
      animation: root.querySelector('.pulse')!.getAnimations()[0] === animation,
      cursor: root.querySelector('slot[name="cursor"]')!.parentElement === root.lastElementChild,
    };
  });
  expect(kept).toEqual({ picture: true, animation: true, cursor: true });
});
