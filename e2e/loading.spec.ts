import { expect, test } from '@playwright/test';
import { importFile, pickBot } from './helpers';

test('the first session check and the right screen start before the main script arrives', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await page.addInitScript(() => localStorage.setItem('risu-alpha:entry', 'e2e'));
  let finish!: () => void;
  const held = new Promise<void>((resolve) => { finish = resolve; });
  await page.route('**/assets/main-*.js', async (route) => {
    await held;
    await route.continue();
  });
  const session = {
    accountId: crypto.randomUUID(), username: 'e2e', admin: false, suspended: false, state: 'active',
    storage: { bytes: 0, bytesCap: null, fileBytes: 0, fileBytesCap: null }, unreadNotices: 0, unreadBoard: 0,
    localProviders: [], proxy: false,
  };
  await page.route('**/api/session', (route) => route.fulfill({ json: { session, vault: { passwordWrap: '', recoveryWrap: '' } } }));
  await page.goto('/', { waitUntil: 'commit' });
  try {
    await expect.poll(() => requests.some((path) => path.includes('/Workspace-'))).toBe(true);
    expect(requests).toContain('/api/session');
    expect(requests.some((path) => path.includes('/StartPage-'))).toBe(false);
  } finally {
    finish();
  }
  await expect(page.getByText('이 기기에서 e2e 계정이 잠겼어요.')).toBeVisible();
  expect(requests.filter((path) => path === '/api/session')).toHaveLength(1);
  expect(requests.some((path) => path.startsWith('/api/objects'))).toBe(false);
});

test('the first screen waits for its preloaded stylesheet', async ({ page }) => {
  await page.route('**/api/session', (route) => route.fulfill({ json: { session: null, door: { kind: 'open' } } }));
  let finish!: () => void;
  const held = new Promise<void>((resolve) => { finish = resolve; });
  await page.route('**/assets/StartPage-*.css', async (route) => {
    await held;
    await route.continue();
  });
  const enter = page.getByRole('button', { name: '바로 시작하기', exact: true });
  await page.goto('/', { waitUntil: 'commit' });
  try {
    await expect(page.getByRole('progressbar', { name: '화면을 불러오는 중' })).toBeVisible();
    await expect(enter).toHaveCount(0);
  } finally {
    finish();
  }
  await expect(enter).toBeVisible();
});

for (const file of ['StartPage-*.css', 'ChatScreen-*.js']) {
  test(`a missing ${file} stops its screen until a manual reload rechecks just that file`, async ({ page }) => {
    const first = file.startsWith('StartPage');
    const screen = first ? page.getByRole('button', { name: '바로 시작하기', exact: true }) : page.getByPlaceholder('메시지', { exact: true });
    const checked: string[] = [];
    let missing = true;
    let url = '';
    page.on('request', (request) => {
      if (request.method() === 'HEAD') checked.push(request.url());
    });
    await page.route('**/api/session', (route) => route.fulfill({ json: { session: null, door: { kind: 'open' } } }));
    await page.route(`**/assets/${file}`, (route) => {
      if (!missing) return route.continue();
      url = route.request().url();
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto(first ? '/' : '/chats/new');
    const reload = page.getByRole('button', { name: '새로고침', exact: true });
    await expect(reload).toBeVisible();
    await expect(screen).toHaveCount(0);
    expect(checked).toEqual([]);
    missing = false;
    await reload.click();
    await expect(screen).toBeVisible();
    expect(checked).toEqual([url]);
  });
}

test('a phone loads only the matching forest layers and switches sizes on rotation', async ({ page }) => {
  const skies: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/assets/sky-')) skies.push(path);
  });
  await page.route('**/api/session', (route) => route.fulfill({ json: { session: null, door: { kind: 'open' } } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const sky = page.locator('picture:has(source[srcset*="/sky-wide-"]) img');
  await expect(sky).toHaveJSProperty('naturalHeight', 1280);
  expect(skies).toHaveLength(1);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(sky).toHaveJSProperty('naturalHeight', 810);
  expect(skies).toHaveLength(2);
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(sky).toHaveJSProperty('naturalHeight', 1125);
  expect(skies).toHaveLength(3);
});

test('a first visit stays small and loads the workspace, chat and its tools only as needed', async ({ page }) => {
  const assets: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/assets\/.*\.(?:css|js)$/.test(path)) assets.push(path);
  });
  await page.route('**/api/session', (route) => route.fulfill({ json: { session: null, door: { kind: 'open' } } }));
  await page.goto('/');
  await expect(page.getByRole('button', { name: '바로 시작하기', exact: true })).toBeVisible();
  // Count files instead of timing the test machine. Include the delayed full font stylesheet.
  await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  expect(assets.some((path) => /\/StartPage-/.test(path))).toBe(true);
  expect(assets.filter((path) => /\/(?:Workspace|ChatScreen|GuidePage|LegalPage|markdown|session|store|TrialEntry|access)-/.test(path))).toEqual([]);
  expect(assets.length).toBeLessThanOrEqual(12);

  await page.getByRole('button', { name: '바로 시작하기', exact: true }).click();
  const chat = page.getByRole('button', { name: /아린과 대화/ }).first();
  await expect(chat).toBeVisible();
  expect(assets.filter((path) => /\/(?:ChatScreen|markdown|ImportFlow|ShareArrival)-/.test(path))).toEqual([]);
  await chat.click();
  await expect(page.getByPlaceholder('메시지', { exact: true })).toBeVisible();
  expect(assets.filter((path) => /\/Chat(?:Dialogs|Info|Inspect|Lore|Memory|Phone|StateDetail|ToolPanel)-/.test(path))).toEqual([]);
});

test('a long saved chat shows its confirmed lines while its display loads and only then allows writing', async ({ page }) => {
  await page.route('**/api/session', (route) => route.fulfill({ json: { session: null, door: { kind: 'open' } } }));
  await page.goto('/');
  await page.getByRole('button', { name: '바로 시작하기', exact: true }).click();
  const rows = [
    { user_name: '사용자', character_name: '아린', chat_metadata: {} },
    ...Array.from({ length: 110 }, (_, index) => ({
      name: index % 2 ? '아린' : '사용자', is_user: index % 2 === 0, is_system: false,
      mes: `산책로에서 만난 사람 ${index + 1}`, send_date: new Date(Date.UTC(2026, 0, 1) + index * 1000).toISOString(),
    })),
  ];
  const report = await importFile(page, pickBot, { name: '산책.jsonl', mimeType: 'text/plain', buffer: Buffer.from(rows.map((row) => JSON.stringify(row)).join('\n')) });
  await report.getByRole('button', { name: '열기', exact: true }).click();
  const last = page.getByRole('article').last();
  await expect(last).toContainText('산책로에서 만난 사람 110');
  await page.setViewportSize({ width: 390, height: 844 });
  const preview = page.getByRole('heading', { name: '최근 대화', exact: true });
  const composer = page.getByPlaceholder('메시지', { exact: true });
  let requested = false;
  page.on('request', (request) => { if (/\/ChatScreen-[\w-]+\.js$/.test(request.url())) requested = true; });
  for (const via of ['address', 'list']) {
    let finish!: () => void;
    const held = new Promise<void>((resolve) => { finish = resolve; });
    await page.route('**/assets/evaluation-worker-*.js', async (route) => {
      await held;
      await route.continue();
    }, { times: 1 });
    requested = false;
    try {
      if (via === 'address') await page.reload({ waitUntil: 'domcontentloaded' });
      else {
        await page.goto('/');
        await page.locator('a[href="/characters/none"]').first().click();
        await page.locator('a[href^="/chats/"]').first().click();
      }
      await expect(preview).toBeVisible();
      await expect(page.getByText('산책로에서 만난 사람 109', { exact: true })).toBeInViewport();
      await expect(page.getByText('산책로에서 만난 사람 110', { exact: true }).last()).toBeInViewport();
      await expect(composer).toHaveCount(0);
      // Even from the list, the screen download overlaps the held worker.
      await expect.poll(() => requested).toBe(true);
    } finally {
      finish();
    }
    await expect(last).toContainText('산책로에서 만난 사람 110');
    await expect(preview).toHaveCount(0);
    await expect(composer).toBeVisible();
  }
});

test('public documents load independently of the session and each other', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  for (const [path, other] of [['/guide/install', 'LegalPage'], ['/terms', 'GuidePage']] as const) {
    requests.length = 0;
    await page.goto(path);
    await expect(page.getByRole('button', { name: '헤이젤 열기' }).first()).toBeVisible();
    expect(requests).not.toContain('/api/session');
    expect(requests.filter((url) => /\/(?:Workspace|ChatScreen|StartPage)-/.test(url) || url.includes(`/${other}-`))).toEqual([]);
  }
});

test('session loading and retry stay visible without downloading a screen', async ({ page }) => {
  let respond = () => {};
  let attempts = 0;
  const scripts: string[] = [];
  const errors: string[] = [];
  const requests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (request.resourceType() === 'script') scripts.push(path);
    if (path.startsWith('/api/')) requests.push(path);
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.route('**/api/session', async (route) => {
    const attempt = ++attempts;
    await new Promise<void>((resolve) => { respond = resolve; });
    await route.fulfill({ status: attempt === 1 ? 500 : 200, json: attempt === 1 ? { error: 'server-error' } : { session: null, door: { kind: 'full' } } });
  });

  // A browser that opened an account before, whose session lapsed: it asks for that login rather than opening a guest.
  await page.addInitScript(() => localStorage.setItem('risu-alpha:entry', 'e2e'));
  await page.goto('/');
  const progress = page.getByRole('progressbar', { name: '계정 확인', exact: true });
  await expect(progress).toBeVisible();
  await expect.poll(() => attempts).toBe(1);
  respond();
  await page.getByRole('button', { name: '다시 시도', exact: true }).click();
  await expect(progress).toBeVisible();
  await expect.poll(() => attempts).toBe(2);
  respond();
  await expect(page.getByRole('button', { name: '로그인', exact: true })).toBeVisible();
  await expect(page.getByLabel('아이디', { exact: true })).toHaveValue('e2e');
  await expect(progress).toHaveCount(0);
  expect(scripts.filter((url) => /\/(Workspace|store|guest-transfer|AdminScreen|ChatScreen|PromptScreen)-/.test(url))).toEqual([]);
  await page.getByLabel('비밀번호', { exact: true }).fill('test');
  await expect.poll(() => scripts.some((url) => url.includes('/Workspace-'))).toBe(true);
  expect(requests).toEqual(['/api/session', '/api/session']);
  expect(errors).toEqual([]);
});
