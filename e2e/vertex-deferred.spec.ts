import { expect, test } from '@playwright/test';
import type { ChildProcess } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enter, saving, settingsPage, startServer, stopServer } from './helpers';

const PORT = 4425;
let server: ChildProcess;
test.use({ baseURL: `http://localhost:${PORT}` });
test.beforeAll(async () => { server = await startServer(PORT, join(tmpdir(), 'hazelle-deferred-spec'), true); });
test.afterAll(async () => { await stopServer(server); });

test('Vertex Deferred streams after reload and resumes a dropped connection without repeating text', async ({ page }) => {
  const model = 'gemini-4-neon';
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = { type: 'service_account', project_id: 'sample', private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }), client_email: 'bot@example.test', token_uri: 'https://oauth2.googleapis.com/token' };
  const submissions: unknown[] = [];
  let running = false;
  let finish!: () => void;
  const afterFirst = new Promise<void>((resolve) => { finish = resolve; });
  await page.route('**/api/relay', async (route) => {
    const { url, body } = route.request().postDataJSON();
    const respond = (json: unknown) => route.fulfill({ headers: { 'x-relay': 'upstream' }, json });
    if (url === key.token_uri) return respond({ access_token: 'mock', expires_in: 3600 });
    if (url.includes('/publishers/google/models?')) return respond({ publisherModels: [{ name: `publishers/google/models/${model}` }] });
    if (url.endsWith('/interactions')) {
      submissions.push(JSON.parse(body));
      return respond({ id: 'job', status: 'queued' });
    }
    if (url.endsWith('/interactions/job')) return respond({ id: 'job', status: running ? 'in_progress' : 'queued' });
    const stream = (...events: unknown[]) => route.fulfill({ headers: { 'x-relay': 'upstream', 'content-type': 'text/event-stream' }, body: events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join('') });
    const first = { event_type: 'step.delta', event_id: 'e1', delta: { type: 'text', text: 'The lantern' } };
    if (url.endsWith('/interactions/job?stream=true')) return stream(first);
    if (url.endsWith('/interactions/job?stream=true&last_event_id=e1')) {
      await afterFirst;
      return stream(first, { event_type: 'step.delta', event_id: 'e2', delta: { type: 'text', text: ' is lit.' } },
        { event_type: 'interaction.completed', interaction: { id: 'job', status: 'completed', service_tier: 'deferred', usage: { total_input_tokens: 5, total_output_tokens: 6 } } });
    }
    return route.abort();
  });
  await enter(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/connections/new');
  await page.getByRole('searchbox', { name: /이름 검색/ }).fill('Vertex');
  await page.getByRole('button', { name: /^Vertex AI/ }).click();
  await page.getByLabel('서비스 계정 키', { exact: true }).fill(JSON.stringify(key));
  await button('모델 선택').click();
  await button(`${model} 추가`).click();
  await settingsPage(page, '모델');
  const main = page.getByRole('button', { name: /^대화 모델 · / });
  if (!(await main.innerText()).includes(model)) {
    await main.click();
    const saved = saving(page);
    await page.getByRole('menuitemradio', { name: new RegExp(`^${model}`) }).first().click();
    await saved;
  }
  await page.getByRole('button', { name: /^gemini-4-neon/ }).first().click();
  await expect(button('Flex')).toBeVisible();
  const saved = saving(page);
  await button('Deferred').click();
  await saved;
  await page.reload();
  await expect(button('Deferred')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/Google이 요청과 응답을 7일간/)).toBeVisible();
  await page.goto('/chats/new');
  await page.getByLabel('메시지', { exact: true }).fill('Hello');
  await button('보내기').click();
  await expect(page.getByText(/할인 요청 대기 중/)).toBeVisible();
  await expect(page).toHaveURL(/\/chats\/[a-f0-9-]{36}$/);
  await page.reload();
  running = true;
  const last = page.getByRole('article').last();
  try {
    await expect(last).toContainText('The lantern', { timeout: 15_000 });
    await expect(last).not.toContainText('is lit.');
  } finally {
    finish();
  }
  await expect(last.getByText('The lantern is lit.', { exact: true })).toBeVisible();
  expect(submissions).toEqual([expect.objectContaining({ model, background: true, store: true, service_tier: 'deferred' })]);
});
