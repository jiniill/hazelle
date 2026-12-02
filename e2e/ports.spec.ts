import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { assignFake, confirmImport, embedded, enter, FAKE_ADDRESS, FAKE_EMBED, FAKE_MODEL, fakeProvider, importFile, pickBot, pickFile, saving, settingsPage, type FakeChatRequest } from './helpers';

// Ports of public plugins live in the private docs repo (their licenses are unknown), so this file runs only beside it.
const HYPAPLUS = fileURLToPath(new URL('../docs/research/ports/hypaplus/hypaplus.js', import.meta.url));
const REPLY = 'The keeper nods.';
// Chunk n's summary: an event and an older fact, so the newest-node memory and the recall after the history differ.
const EVENT = (n: number) => `HYPA_EVENT_${n} the lamp was lit at the top.`;
const FACT = (n: number) => `HYPA_FACT_${n} the key hides under the lamp.`;
const summary = (n: number) => `<event>\n시간: 2024-05-01 10:00\n장소: 등대\n인물: 미라\n내용: ${EVENT(n)}\n</event>\n<facts>\n인물: 미라\n시간: 2024-05-01 09:00\n내용: ${FACT(n)}\n</facts>`;
// HypaPlus's own summary prompt carries this heading above the log it summarizes.
const summarizing = (request: FakeChatRequest) => request.messages.some(({ content }) => content.includes('# Roleplay Log'));
const CARD = {
  name: 'lighthouse.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({ spec: 'chara_card_v3', spec_version: '3.0', data: { name: 'Lighthouse', description: '', first_mes: 'The lighthouse is dark.' } })),
};

test('the HypaPlus port summarizes chunks, holds the memory slot, recalls after the history and keeps its nodes', async ({ page }) => {
  test.skip(!existsSync(HYPAPLUS), 'the HypaPlus port lives in the private docs repo');
  await page.setViewportSize({ width: 1440, height: 900 });
  let chunks = 0;
  const sent = await fakeProvider((request) => summarizing(request) ? [summary(++chunks)] : [REPLY]);
  const summaries = () => (sent as FakeChatRequest[]).filter(summarizing);
  const main = () => (sent as FakeChatRequest[]).filter((request) => !summarizing(request));
  const send = async (text: string) => {
    await page.getByLabel('메시지', { exact: true }).fill(text);
    await page.getByRole('button', { name: '보내기', exact: true }).click();
    await expect(page.getByRole('article').last()).toContainText(REPLY);
    await expect(page.getByRole('article').last().getByRole('button', { name: '다시 생성', exact: true })).toBeAttached();
  };

  await test.step('connect the fake provider and pick its embedding model', async () => {
    await enter(page);
    await page.goto('/connections/new');
    await page.getByRole('button', { name: /^직접 연결/ }).click();
    await page.getByLabel('주소', { exact: true }).fill(FAKE_ADDRESS);
    await page.getByRole('button', { name: 'OpenAI 호환', exact: true }).click();
    await page.getByRole('button', { name: '모델 선택', exact: true }).click();
    await page.getByRole('button', { name: `${FAKE_MODEL} 추가`, exact: true }).click();
    await page.getByRole('button', { name: `${FAKE_EMBED} 추가`, exact: true }).click();
    // Through the app, not page.goto: a reload would drop the models still on their way to the server.
    await settingsPage(page, '모델');
    for (const [role, model] of [['대화 모델', FAKE_MODEL], ['보조 모델', FAKE_MODEL], ['임베딩 모델', FAKE_EMBED]] as const) {
      const picker = page.getByRole('button', { name: new RegExp(`^${role} · `) });
      if ((await picker.innerText()).includes(model)) continue;
      await picker.click();
      const saved = saving(page);
      await page.getByRole('menuitemradio', { name: new RegExp(`^${model}`) }).first().click();
      await saved;
      await expect(picker).toContainText(model);
    }
  });

  await test.step('import the port as a module and make its chunks small', async () => {
    await page.goto('/plugins');
    const report = await importFile(page, '플러그인 가져오기', HYPAPLUS);
    await report.getByRole('button', { name: '플러그인 열기', exact: true }).click();
    await expect(page.getByRole('switch', { name: '항상 켜기', exact: true })).toBeChecked();
    await expect(page.getByRole('switch', { name: '장기 기억 맡기기', exact: true })).toBeChecked();
    const settings = [['청크 크기', '2'], ['자동 요약 기준', '3'], ['최근 노드 수', '1']] as const;
    for (const [label, value] of settings) {
      const saved = saving(page);
      await page.getByRole('textbox', { name: label, exact: true }).fill(value);
      await saved;
    }
    await page.reload();
    for (const [label, value] of settings) await expect(page.getByRole('textbox', { name: label, exact: true })).toHaveValue(value);
  });

  await test.step('allowed as it came in, the plugin holds the memory and a chunk closes', async () => {
    await page.goto('/');
    const report = await importFile(page, pickBot, CARD);
    await report.getByRole('button', { name: '새 채팅', exact: true }).click();
    await send('We climb the stairs.');
    await send('The lamp is cold.');
    await expect.poll(() => embedded.length).toBe(1);
    expect(summaries()).toHaveLength(1);
    const log = summaries()[0]!.messages.map(({ content }) => content).join('\n');
    expect(log).toContain('The lighthouse is dark.');
    expect(log).toContain('We climb the stairs.');
    expect(log).not.toContain('The lamp is cold.');
    expect(embedded[0]!.model).toBe(FAKE_EMBED);
    expect(embedded[0]!.input).toHaveLength(2);
    expect(embedded[0]!.input[0]).toContain(EVENT(1));
    await expect(page.getByRole('article').nth(2)).toContainText('요약 #1');
  });

  await test.step('the next request holds the newest node in the memory slot, drops the covered messages and recalls after the history', async () => {
    await send('Is the lamp lit?');
    expect(embedded.some(({ input }) => input.length === 1 && input[0]!.endsWith('Is the lamp lit?'))).toBe(true);
    const messages = main().at(-1)!.messages;
    const memory = messages.findIndex(({ content }) => content.includes(EVENT(1)));
    const kept = messages.findIndex(({ content }) => content === 'The lamp is cold.');
    const recall = messages.findIndex(({ content }) => content.includes(FACT(1)));
    expect(memory).toBeGreaterThan(-1);
    expect(messages[memory]!.content).not.toContain(FACT(1));
    expect(messages.some(({ content }) => content === 'We climb the stairs.')).toBe(false);
    expect(kept).toBeGreaterThan(memory);
    expect(recall).toBeGreaterThan(kept);
  });

  await test.step('after reload the nodes stand: the badge, the next request and the port page', async () => {
    await page.reload();
    await expect(page.getByRole('article').nth(2)).toContainText('요약 #1');
    await send('Where is the key?');
    const messages = main().at(-1)!.messages;
    expect(messages.some(({ content }) => content.includes('HYPA_EVENT_'))).toBe(true);
    expect(messages.some(({ content }) => content === 'We climb the stairs.')).toBe(false);
    // The chat header slides in only while the pointer is near the top.
    await page.mouse.move(720, 10);
    await page.getByRole('button', { name: '채팅 메뉴', exact: true }).click();
    await page.getByRole('menuitemradio', { name: /^HypaPlus 열기/ }).click();
    const frame = page.frameLocator('iframe[title="HypaPlus"]');
    await expect(frame.getByText(EVENT(1), { exact: true })).toBeVisible();
    await expect(frame.getByText(FACT(1), { exact: true })).toBeVisible();
    await frame.getByRole('button', { name: '청크', exact: true }).click();
    await expect(frame.getByRole('heading', { name: '청크 #1', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'HypaPlus 닫기', exact: true }).click();
  });

  await test.step('turn the port off so later specs in this account keep the built-in memory', async () => {
    await page.goto('/plugins');
    await page.getByRole('button', { name: /HypaPlus/ }).click();
    const saved = saving(page);
    await page.getByRole('switch', { name: '항상 켜기', exact: true }).click();
    await saved;
    await expect(page.getByRole('switch', { name: '항상 켜기', exact: true })).not.toBeChecked();
  });
});

// The corpus's Risu plugins as published, unchanged. A row is the Risu calls that plugin makes which Hazelle does not
// answer, with the network closed to it: a name that leaves a row is a gain to write down here, one that joins it a
// regression. null: an API 2.x plugin, which is not taken in. The Nexus plugins' getRootDocument:listen is the scroll
// of the chat's list, which they find and ask to hear since the screen's copy stands in Risu's tree.
const PORTS = fileURLToPath(new URL('../docs/research/ports/', import.meta.url));
const BOARD: Record<string, string[] | null> = {
  'diarylog/DiaryLog.min.js': [],
  'inlay-nexus/inlaynexus2.5.60.js': ['getRootDocument:listen'],
  'kakao-chat/plugin-kakao-chat2.21.js': null,
  'novelistic/novelistic1_7_1(최신).js': ['getRootDocument:place', 'getRootDocument:write'],
  'omni-nexus/omninexus.js': ['getRootDocument:listen'],
  'risu-fishing/risu_fishing.js': [],
  'risuai-side-phone/Side_Phone.js': [],
  'risupot/risupot_v2_0_2.js': [],
  'twitter-bot/plugin-twitter-bot3.2.js': null,
  'yumi-provider-manager/provider-manager-v1.19.0.js': [],
  'yumi-translator/yumi-translator-v1.5.0.js': ['addRisuReplacer:beforeRequest.attr'],
};

test('each Risu plugin of the corpus is taken in, leaves the chat turning, and misses only the calls its row names', async ({ page }) => {
  test.skip(!existsSync(PORTS), 'the corpus lives in the private docs repo');
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  // What a plugin's frame tells the app it missed, read off its port: 점검 lists only part of it.
  await page.addInitScript(() => {
    const post = MessagePort.prototype.postMessage as (this: unknown, ...args: unknown[]) => void;
    MessagePort.prototype.postMessage = function (this: unknown, ...args: unknown[]) {
      const [message] = args as [{ kind?: string; method?: string; args?: unknown[] } | null];
      if (message?.kind === 'call' && message.method === 'frame.missing') console.log(`BOARD_MISSING ${String(message.args?.[0])}`);
      post.apply(this, args);
    };
  });
  let missing = new Set<string>();
  page.on('console', (message) => { if (message.text().startsWith('BOARD_MISSING ')) missing.add(message.text().slice('BOARD_MISSING '.length)); });
  // The network is closed to the plugins, whose calls leave through the relay or the browser: only this machine answers.
  const local = (url: string) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname);
  await page.route((url) => url.pathname === '/api/relay' || !local(url.href), (route) => {
    const sent = route.request();
    return local(sent.url()) && local((sent.postDataJSON() as { url: string }).url) ? route.continue() : route.abort();
  });
  let turns = 0;
  await fakeProvider((request) => (request.messages.at(-1)?.content.includes('We climb the stairs') ? [`BOARD_TURN_${++turns} ${REPLY}`] : [REPLY]));
  await assignFake(page, await enter(page), ['대화 모델', '보조 모델']);
  await page.goto('/');
  await (await importFile(page, pickBot, CARD)).getByRole('button', { name: '새 채팅', exact: true }).click();
  await page.getByLabel('메시지', { exact: true }).fill('hello');
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  await expect(page.getByRole('article').last()).toContainText(REPLY);
  const chat = page.url();
  const items = async () => {
    await page.mouse.move(720, 10);
    // By keys: a plugin's own box may lie over the header (design §6.10), as Yumi Translator's chip does at this width.
    await page.getByRole('button', { name: '채팅 메뉴', exact: true }).press('Enter');
    return page.getByRole('menu').last().locator('[role^=menuitem]').allInnerTexts();
  };
  const usual = await items();
  await page.keyboard.press('Escape');

  // The modules on for every chat. One a plugin made stays on after the plugin is turned off: its row turns it off too,
  // so the next row and the specs after meet the chat as it was.
  const alwaysOn = async () => {
    await page.goto('/modules');
    await expect(page.getByRole('button', { name: '새 모듈', exact: true }).first()).toBeVisible();
    return page.getByRole('button').filter({ has: page.getByText('항상', { exact: true }) });
  };
  const before = await (await alwaysOn()).allInnerTexts();

  for (const [file, row] of Object.entries(BOARD)) {
    await test.step(file, async () => {
      missing = new Set();
      await page.goto('/plugins');
      await pickFile(page, '플러그인 가져오기', PORTS + file);
      if (row === null) {
        await expect(page.getByRole('dialog').last()).toContainText('API 3.0 플러그인만 쓸 수 있어요');
        return;
      }
      await (await confirmImport(page)).getByRole('button', { name: '플러그인 열기', exact: true }).click();
      const always = page.getByRole('switch', { name: '항상 켜기', exact: true });
      await expect(always).toBeChecked();
      const plugin = page.url();
      await page.goto(chat);
      // What a plugin calls as it starts and after a turn is open-ended: each is given a while.
      await page.waitForTimeout(4000);
      await page.getByLabel('메시지', { exact: true }).fill('We climb the stairs.');
      await page.getByRole('button', { name: '보내기', exact: true }).click();
      await expect(page.getByRole('article').last()).toContainText(`BOARD_TURN_${turns + 1} `, { timeout: 45_000 });
      await expect(page.getByRole('article').last().getByRole('button', { name: '다시 생성', exact: true })).toBeAttached({ timeout: 45_000 });
      await page.waitForTimeout(4000);
      // Its first item in the chat's menu, where a plugin's own screen starts.
      const own = (await items()).findIndex((name) => !usual.includes(name));
      if (own < 0) await page.keyboard.press('Escape');
      else {
        await page.getByRole('menu').last().locator('[role^=menuitem]').nth(own).click();
        await page.waitForTimeout(4000);
      }
      await page.goto(plugin);
      const saved = saving(page);
      await always.click();
      await saved;
      for (let rows = await alwaysOn(), at = 0; at < await rows.count();) {
        if (before.includes(await rows.nth(at).innerText())) {
          at += 1;
          continue;
        }
        await rows.nth(at).click();
        const off = saving(page);
        await page.getByRole('switch', { name: '항상 켜기', exact: true }).click();
        await off;
        rows = await alwaysOn();
      }
      expect.soft([...missing].sort()).toEqual(row);
    });
  }
});
