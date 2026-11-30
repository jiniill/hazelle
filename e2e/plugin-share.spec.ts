import { expect, test, type Browser, type Page } from '@playwright/test';
import type { ChildProcess } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importFile, setUp, signUpAsGuest, startServer, stopServer } from './helpers';

// Sharing needs a second account, which the suite's server, capped at one, never admits: a server of its own.
const PORT = 4423;
let server: ChildProcess;

test.use({ baseURL: `http://localhost:${PORT}` });
test.beforeAll(async () => {
  server = await startServer(PORT, join(tmpdir(), 'hazelle-plugin-share-spec'), true);
});
test.afterAll(() => stopServer(server));

// A plugin is published by the account its //@author names (runtime/export/share publishTool).
const lamp = (name: string, version: string, uses = '') => ({
  name: `${name}.js`,
  mimeType: 'text/javascript',
  buffer: Buffer.from(['//@api 1', `//@name ${name}`, '//@author maker', `//@display-name ${name}`, `//@version ${version}`, '//@description 등불을 켜요', uses, '', '/* global hazelle */', ''].join('\n')),
});

async function account(browser: Browser, username: string): Promise<Page> {
  const page = await (await browser.newContext({ baseURL: `http://localhost:${PORT}` })).newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await signUpAsGuest(page, username, `${username}-password`);
  await expect(page.getByRole('heading', { name: '비어 있어요', exact: true })).toBeVisible();
  return page;
}

async function install(page: Page, file: ReturnType<typeof lamp>) {
  await page.goto('/plugins');
  const report = await importFile(page, '플러그인 가져오기', file);
  await report.getByRole('button', { name: '플러그인 열기', exact: true }).click();
}

// 게시 from the plugin's page, agreeing to the share consent the first time. Answers the link.
async function publish(page: Page, change: string, again: boolean): Promise<string> {
  await page.getByRole('button', { name: /메뉴$/ }).click();
  await page.getByRole('menuitem', { name: '게시', exact: true }).click();
  await page.getByLabel('바뀐 점', { exact: true }).fill(change);
  await page.getByRole('button', { name: again ? '새 버전 게시' : '게시', exact: true }).click();
  const consent = page.getByLabel('내용을 읽었고 규칙을 지킬게요', { exact: true });
  const field = page.getByLabel('링크', { exact: true });
  if (!again) {
    await expect(consent.or(field)).toBeVisible();
    if (await consent.isVisible()) {
      await consent.check();
      await page.getByRole('button', { name: '동의하고 계속', exact: true }).click();
    }
  }
  await expect(page.getByText(again ? '새 버전을 게시했어요.' : '게시했어요.', { exact: true })).toBeVisible();
  await expect(field).toHaveValue(/\/s\/[\w-]{16}#[\w-]{43}$/);
  return field.inputValue();
}

async function take(page: Page, link: string) {
  await page.goto(link);
  await page.getByRole('button', { name: '헤이젤로 가져오기', exact: true }).click();
  await page.getByRole('dialog', { name: '플러그인을 설치할까요?', exact: true }).getByRole('button', { name: '받기', exact: true }).click();
  await expect(page.getByRole('switch', { name: '항상 켜기', exact: true })).toBeChecked();
}

const version = (page: Page, text: string) => expect(page.getByText(text, { exact: true }).first()).toBeVisible();

test('a plugin published by one account is taken by another, updated, taken back, held and removed, then listed on the shelf', async ({ page, browser }, info) => {
  const snap = (shown: Page, name: string) => shown.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  await page.goto('/');
  await setUp(page, 'operator-password');
  await expect(page.getByRole('heading', { name: '비어 있어요', exact: true })).toBeVisible();
  const { session } = await (await page.request.get('/api/session')).json();
  const admin = { 'x-account': session.accountId };
  expect((await page.request.put('/api/admin/service', { headers: admin, data: { signupCap: 3, accountBytesCap: null, accountFileBytesCap: null } })).status()).toBe(204);

  const maker = await account(browser, 'maker');
  const taker = await account(browser, 'taker');
  let link = '';
  let plugin = '';

  await test.step('the author publishes, and the link page says what the file says', async () => {
    await install(maker, lamp('lamp', '1.0.0'));
    plugin = maker.url();
    link = await publish(maker, 'first light', false);
    await snap(maker, '1-published');
    const guest = await (await browser.newContext()).newPage();
    await guest.goto(link);
    await expect(guest.getByRole('heading', { name: 'lamp', exact: true })).toBeVisible();
    await expect(guest.getByText('first light', { exact: true })).toBeVisible();
    await snap(guest, '2-link-page');
    await guest.context().close();
  });

  await test.step('another account takes it through the link', async () => {
    await take(taker, link);
    await expect(taker.getByText("'lamp' 플러그인을 받았어요.", { exact: true })).toBeVisible();
    await version(taker, '1.0.0');
    await snap(taker, '3-taken');
  });

  await test.step('the author publishes a second version, which asks for a new use', async () => {
    await install(maker, lamp('lamp', '1.1.0', '//@uses network'));
    await maker.goto(plugin);
    await publish(maker, 'brighter', true);
    await expect(maker.getByText(/버전 2$/)).toBeVisible();
  });

  const taken = taker.url();
  await test.step('the taker hears of it in the list and on the page, and updates with one press', async () => {
    await taker.goto('/plugins');
    await expect(taker.getByRole('button', { name: /^lamp 업데이트 / })).toBeVisible();
    await snap(taker, '4-list-tag');
    await taker.goto(taken);
    await expect(taker.getByText('새 버전(1.1.0)이 있어요. 바뀐 점: brighter', { exact: true })).toBeVisible();
    await snap(taker, '5-update-offered');
    await taker.getByRole('button', { name: '업데이트', exact: true }).click();
    const dialog = taker.getByRole('dialog', { name: "'lamp' 플러그인을 업데이트할까요?", exact: true });
    await expect(dialog.getByText('1.0.0 → 1.1.0', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('group', { name: '새 권한', exact: true }).getByRole('switch', { name: '외부 연결', exact: true })).toBeChecked();
    await snap(taker, '6-update-dialog');
    await dialog.getByRole('button', { name: '업데이트', exact: true }).click();
    await expect(taker.getByText("'lamp' 플러그인을 업데이트했어요.", { exact: true })).toBeVisible();
    await version(taker, '1.1.0');
  });

  await test.step('이전 버전으로 puts the taken version back, and the update is offered again', async () => {
    await taker.getByRole('button', { name: '이전 버전으로', exact: true }).click();
    await version(taker, '1.0.0');
    await expect(taker.getByText('새 버전(1.1.0)이 있어요. 바뀐 점: brighter', { exact: true })).toBeVisible();
  });

  await test.step('a report holds the link: no update for the taker, no new version for the author', async () => {
    const guest = await (await browser.newContext()).newPage();
    await guest.goto(link);
    await guest.getByRole('button', { name: '신고', exact: true }).click();
    await guest.getByLabel('신고 이유', { exact: true }).fill('e2e report');
    await guest.getByRole('dialog', { name: '신고', exact: true }).getByRole('button', { name: '신고', exact: true }).click();
    await expect(guest.getByRole('heading', { name: '보류된 링크', exact: true })).toBeVisible();
    await guest.context().close();
    await taker.reload();
    await expect(taker.getByText(/확인이 끝날 때까지 업데이트를 받을 수 없어요\.$/)).toBeVisible();
    await snap(taker, '7-held-taker');
    await maker.reload();
    await expect(maker.getByRole('button', { name: '새 버전 게시', exact: true })).toBeDisabled();
    await snap(maker, '8-held-maker');
  });

  await test.step('the operator blocks it: the taken plugin goes to 휴지통 and says why', async () => {
    const id = /\/s\/([\w-]{16})#/.exec(link)![1];
    expect((await page.request.post(`/api/admin/shares/${id}/block`, { headers: admin, data: { version: 2, notice: 'e2e block', suspend: false } })).status()).toBe(204);
    await taker.reload();
    await expect(taker.getByText("운영자가 링크를 내려서 'lamp' 플러그인을 휴지통으로 옮겼어요.", { exact: true })).toBeVisible();
    await expect(taker.getByText(/^삭제된 플러그인이에요\./)).toBeVisible();
    await snap(taker, '9-removed-taker');
    await maker.reload();
    await expect(maker.getByText('운영자가 내린 링크예요.', { exact: true })).toBeVisible();
    await expect(maker.getByText(/일시 보류된 링크예요\.$/)).toHaveCount(0);
    await expect(maker.getByRole('button', { name: '새 버전 게시', exact: true })).toBeDisabled();
    await snap(maker, '10-removed-maker');
  });

  await test.step('a link its author cut leaves the taken plugin in place, with no more updates', async () => {
    await install(maker, lamp('candle', '1.0.0'));
    const second = await publish(maker, '', false);
    await take(taker, second);
    await maker.getByRole('button', { name: '링크 끊기', exact: true }).click();
    await expect(maker.getByText('링크를 끊었어요.', { exact: true })).toBeVisible();
    await taker.reload();
    await expect(taker.getByText(/더 이상 업데이트를 받을 수 없어요\.$/)).toBeVisible();
    await expect(taker.getByRole('switch', { name: '항상 켜기', exact: true })).toBeChecked();
    await snap(taker, '11-cut-taker');
  });

  await test.step('the author lists a plugin on the shelf: where it shows, a line, an introduction and a screenshot', async () => {
    await install(maker, lamp('lantern', '1.0.0', '//@uses network'));
    await maker.getByRole('button', { name: /메뉴$/ }).click();
    await maker.getByRole('menuitem', { name: '게시', exact: true }).click();
    await maker.getByLabel('바뀐 점', { exact: true }).fill('first glow');
    await maker.getByRole('switch', { name: '둘러보기에 올리기', exact: true }).check();
    await expect(maker.getByRole('button', { name: '게시', exact: true })).toBeDisabled();
    await maker.getByRole('radio', { name: '입력창', exact: true }).click();
    await maker.getByLabel('한 줄 소개', { exact: true }).fill('입력창에 등불 버튼을 달아요');
    await maker.getByLabel('자세한 소개', { exact: true }).fill('버튼을 누르면 등불이 켜져요.');
    const chooser = maker.waitForEvent('filechooser');
    await maker.getByRole('button', { name: '스크린샷 추가', exact: true }).click();
    await (await chooser).setFiles({ name: 'shot.png', mimeType: 'image/png', buffer: await maker.screenshot() });
    const frame = maker.getByRole('dialog', { name: '자르기', exact: true });
    const shape = (img: unknown) => (img as { naturalWidth: number }).naturalWidth / (img as { naturalHeight: number }).naturalHeight;
    const whole = await maker.getByRole('img', { name: '스크린샷 1', exact: true }).first().evaluate(shape);
    await frame.getByRole('button', { name: '자르기', exact: true }).click();
    await expect(frame).toBeHidden();
    const shot = maker.getByRole('img', { name: '스크린샷 1', exact: true });
    await expect(shot).toBeVisible();
    expect(whole).not.toBeCloseTo(1.5, 1);
    await expect.poll(() => shot.evaluate(shape)).toBeCloseTo(1.5, 1);
    await snap(maker, '12-listing');
    await maker.getByRole('button', { name: '게시', exact: true }).click();
    await expect(maker.getByText('게시했어요.', { exact: true })).toBeVisible();
    await expect(maker.getByRole('button', { name: '둘러보기에서 내리기', exact: true })).toBeVisible();
  });

  const card = taker.getByRole('listitem').filter({ hasText: 'lantern' });
  await test.step('another account finds it on the shelf, by its place and by what it asks for', async () => {
    await taker.goto('/plugins');
    await taker.getByRole('button', { name: '둘러보기', exact: true }).click();
    await expect(card.getByText('입력창에 등불 버튼을 달아요', { exact: true })).toBeVisible();
    await expect(card.getByText('maker', { exact: true })).toBeVisible();
    await snap(taker, '13-shelf');
    await taker.getByRole('switch', { name: '권한 없는 것만', exact: true }).check();
    await expect(taker.getByText('조건에 맞는 플러그인이 없어요.', { exact: true })).toBeVisible();
    await taker.getByRole('switch', { name: '권한 없는 것만', exact: true }).uncheck();
    await taker.getByRole('button', { name: '삽화', exact: true }).click();
    await expect(taker.getByText('조건에 맞는 플러그인이 없어요.', { exact: true })).toBeVisible();
    await taker.getByRole('button', { name: '입력창', exact: true }).click();
    await expect(card).toBeVisible();
  });

  await test.step('받기 on the card installs it without leaving the shelf', async () => {
    await card.getByRole('button', { name: '받기', exact: true }).click();
    await taker.getByRole('dialog', { name: '플러그인을 설치할까요?', exact: true }).getByRole('button', { name: '받기', exact: true }).click();
    await expect(taker.getByText("'lantern' 플러그인을 받았어요.", { exact: true })).toBeVisible();
    await expect(card.getByText('설치됨', { exact: true })).toBeVisible();
  });

  await test.step("the plugin's page shows its screenshot, its introduction and what its file says", async () => {
    await card.getByRole('button', { name: 'lantern', exact: true }).click();
    await expect(taker.getByRole('heading', { name: 'lantern', exact: true })).toBeVisible();
    await expect(taker.getByText('버튼을 누르면 등불이 켜져요.', { exact: true })).toBeVisible();
    await expect(taker.getByRole('img', { name: '스크린샷 1', exact: true })).toBeVisible();
    await expect(taker.getByRole('button', { name: '설치한 플러그인 열기', exact: true })).toBeVisible();
    await snap(taker, '14-shelf-page');
  });

  await test.step('사본 만들기 opens its code as a draft of the reader\'s own', async () => {
    await taker.getByRole('button', { name: '사본 만들기', exact: true }).click();
    await expect(taker).toHaveURL(/\/plugins\/drafts\//);
    await expect(taker.getByRole('heading', { name: 'lantern (사본)', exact: true })).toBeVisible();
    await snap(taker, '14b-copy');
  });

  await test.step('a newer version stays listed, offers 업데이트 on the card and folds the last one into the page', async () => {
    await install(maker, lamp('lantern', '1.1.0', '//@uses network'));
    await publish(maker, 'warmer', true);
    await taker.goto('/plugins/market');
    await expect(card.getByRole('button', { name: '업데이트', exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'lantern', exact: true }).click();
    await expect(taker.getByText('warmer', { exact: true })).toBeVisible();
    await taker.getByRole('button', { name: '이전 버전 1개', exact: true }).click();
    await expect(taker.getByText('first glow', { exact: true })).toBeVisible();
    await snap(taker, '15-shelf-page-newer');
  });

  await test.step('taken off the shelf, the link stays', async () => {
    await maker.getByRole('button', { name: '둘러보기에서 내리기', exact: true }).click();
    await expect(maker.getByText('둘러보기에서 내렸어요. 링크는 계속 쓸 수 있어요.', { exact: true })).toBeVisible();
    await expect(maker.getByLabel('링크', { exact: true })).toHaveValue(/\/s\/[\w-]{16}#/);
    await taker.goto('/plugins/market');
    await expect(taker.getByText('올라온 플러그인이 없어요.', { exact: true })).toBeVisible();
  });

  await maker.context().close();
  await taker.context().close();
});
