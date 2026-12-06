import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { confirmImport, embedded, enter, FAKE_ADDRESS, FAKE_EMBED, FAKE_MODEL, fakeProvider, importFile, pickBot, pickFile, saving, settingsPage, type FakeChatRequest } from './helpers';

const NOTE = 'The brass key is under the lantern.';
const summary = (index: number) => `TOOL_SUMMARY_${index}: the gate is open.`;
const auxiliary = (request: FakeChatRequest) => request.messages.some(({ role, content }) => role === 'system' && content.startsWith('Summarize the conversation'));
const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/tools/${name}.js`, import.meta.url));

// The display-only marker observes the saved per-version state, not merely an aux response arriving at the server.
const CARD = {
  name: 'tool-observer.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({
    spec: 'chara_card_v3', spec_version: '3.0',
    data: {
      name: 'Tool observer', description: '', first_mes: 'The gate is closed.',
      extensions: { risuai: { customScripts: [{ comment: 'memory state', in: '$', out: ' [memory={{getvar::tool:hazelle/memory-lite:summary}}]', type: 'editdisplay' }] } },
    },
  })),
};

async function importPlugin(page: Page, name: string) {
  await page.goto('/plugins');
  const report = await importFile(page, '플러그인 가져오기', fixture(name));
  await report.getByRole('button', { name: '플러그인 열기', exact: true }).click();
  // Importing from 설정 › 플러그인 places the new plugin in 항상 without a second activation write.
  await expect(page.getByRole('switch', { name: '항상 켜기', exact: true })).toBeChecked();
}

// The fake model in the roles given, connected first on a server of the spec's own.
async function assign(page: Page, roles: string[]) {
  const fresh = await enter(page);
  if (fresh) {
    await page.goto('/connections/new');
    await page.getByRole('button', { name: /^직접 연결/ }).click();
    await page.getByLabel('주소', { exact: true }).fill(FAKE_ADDRESS);
    await page.getByRole('button', { name: 'OpenAI 호환', exact: true }).click();
    await page.getByRole('button', { name: '모델 선택', exact: true }).click();
    await page.getByRole('button', { name: `${FAKE_MODEL} 추가`, exact: true }).click();
    // Through the app, not page.goto: a reload would drop the model still on its way to the server.
    await settingsPage(page, '모델');
  } else await page.goto('/models');
  for (const role of roles) {
    const picker = page.getByRole('button', { name: new RegExp(`^${role} · `) });
    if ((await picker.innerText()).includes(FAKE_MODEL)) continue;
    await picker.click();
    const saved = saving(page);
    await page.getByRole('menuitemradio', { name: new RegExp(`^${FAKE_MODEL}`) }).first().click();
    await saved;
    await expect(picker).toContainText(FAKE_MODEL);
  }
  await page.reload();
  await expect(page.getByRole('button', { name: new RegExp(`^${roles.at(-1)} · `) })).toContainText(FAKE_MODEL);
}

async function openNotepad(page: Page) {
  await page.getByRole('button', { name: '채팅 메뉴', exact: true }).click();
  await page.getByRole('menuitemradio', { name: /^메모장 열기/ }).click();
  const frame = page.frameLocator('iframe[title="메모장"]');
  await expect(frame.getByRole('heading', { name: '메모장', exact: true })).toBeVisible();
  return frame;
}

test('tools keep a notepad across reload and put versioned aux summaries into the tool slot', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let summaries = 0;
  const sent = await fakeProvider((request) => auxiliary(request) ? [summary(++summaries)] : ['The gate opens.']);
  const requests = () => sent as FakeChatRequest[];
  const main = () => requests().filter((request) => !auxiliary(request));
  const aux = () => requests().filter(auxiliary);

  await test.step('assign both the conversation model and an explicit auxiliary model', () => assign(page, ['대화 모델', '보조 모델']));

  await test.step('import the reference notepad in settings and capture its tool section', async () => {
    await importPlugin(page, 'notepad');
    await expect(page.getByRole('textbox', { name: '메모 제목', exact: true })).toHaveValue('메모장');
    await expect(page.getByRole('heading', { name: '플러그인', exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('module-tool-section.png'), fullPage: true });
  });

  await test.step('write in the chat panel and reopen the persisted note after reload', async () => {
    await page.goto('/');
    const report = await importFile(page, pickBot, CARD);
    await report.getByRole('button', { name: '새 채팅', exact: true }).click();
    // A saved chat owns the page context; the first send happens before memory is imported.
    await page.getByLabel('메시지', { exact: true }).fill('Keep this note for the journey.');
    await page.getByRole('button', { name: '보내기', exact: true }).click();
    await expect(page.getByRole('article').last()).toContainText('The gate opens.');
    await expect(page.getByRole('article').last().getByRole('button', { name: '다시 생성', exact: true })).toBeAttached();
    const frame = await openNotepad(page);
    await frame.getByLabel('메모 내용', { exact: true }).fill(NOTE);
    await expect(frame.getByText('저장했어요', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('chat-tool-panel.png'), fullPage: true });
    await page.getByRole('button', { name: '메모장 닫기', exact: true }).click();
    await page.reload();
    const reopened = await openNotepad(page);
    await expect(reopened.getByLabel('메모 내용', { exact: true })).toHaveValue(NOTE);
    await page.getByRole('button', { name: '메모장 닫기', exact: true }).click();
  });

  const chat = page.url();
  await test.step('import memory with its model calls allowed in the import dialog; undone, the chat asks them once', async () => {
    await page.goto('/plugins');
    await pickFile(page, '플러그인 가져오기', fixture('memory'));
    await expect(page.getByRole('dialog', { name: '가져올까요?', exact: true }).getByRole('switch', { name: '모델 호출', exact: true })).toBeChecked();
    await (await confirmImport(page)).getByRole('button', { name: '플러그인 열기', exact: true }).click();
    await expect(page.getByRole('switch', { name: '모델 호출', exact: true })).toBeChecked();
    // The same file over it asks every grant again, and 되돌리기 takes back what that import answered.
    await page.goto('/plugins');
    const again = await importFile(page, '플러그인 가져오기', fixture('memory'));
    await again.getByRole('button', { name: '플러그인 열기', exact: true }).click();
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.getByRole('switch', { name: '모델 호출', exact: true })).not.toBeChecked();
    await page.goto(chat);
    await page.getByLabel('메시지', { exact: true }).fill('The gate is open now.');
    await page.getByRole('button', { name: '보내기', exact: true }).click();
    await expect(page.getByText('이 플러그인이 모델을 추가로 호출할 수 있어요', { exact: true })).toBeVisible();
    // A panel spread over the page would hide the question by the composer: it shows at the panel's foot instead.
    await openNotepad(page);
    await page.getByRole('button', { name: '넓게 보기', exact: true }).click();
    await page.getByRole('complementary', { name: '메모장', exact: true }).getByRole('button', { name: '허용', exact: true }).click();
    await page.getByRole('button', { name: '메모장 닫기', exact: true }).click();
    await expect(page.getByRole('article').last()).toContainText(summary(1));
    expect(aux()).toHaveLength(1);
    expect(aux()[0]!.model).toBe(FAKE_MODEL);
  });

  await test.step('the next request carries the first summary as a tool part, shown in response info', async () => {
    await page.getByLabel('메시지', { exact: true }).fill('We walk through the gate.');
    await page.getByRole('button', { name: '보내기', exact: true }).click();
    await expect(page.getByRole('article').last()).toContainText(summary(2));
    expect(aux()).toHaveLength(2);
    expect(main().at(-1)!.messages).toContainEqual({ role: 'system', content: summary(1) });
    const last = page.getByRole('article').last();
    await last.hover();
    await last.getByRole('button', { name: '메시지 메뉴', exact: true }).click();
    await page.getByRole('menuitem', { name: '응답 정보', exact: true }).click();
    const panel = page.getByRole('complementary', { name: '응답 정보', exact: true });
    await panel.getByRole('button', { name: '요청 원문', exact: true }).click();
    await panel.getByRole('button', { name: /^플러그인 · 간단 기억 / }).click();
    await expect(panel).toContainText(summary(1));
    await page.getByRole('button', { name: '응답 정보 닫기', exact: true }).click();
  });

  await test.step('regeneration rolls back the outgoing summary before building its request', async () => {
    const count = main().length;
    await page.getByRole('article').last().hover();
    await page.getByRole('article').last().getByRole('button', { name: '다시 생성', exact: true }).click();
    await expect(page.getByRole('article').last()).toContainText(summary(3));
    expect(main()).toHaveLength(count + 1);
    expect(aux()).toHaveLength(3);
    const regenerated = main().at(-1)!.messages;
    expect(regenerated).toContainEqual({ role: 'system', content: summary(1) });
    expect(regenerated.some(({ content }) => content.includes('TOOL_SUMMARY_2'))).toBe(false);
    expect(aux().at(-1)!.messages[0]!.content).toContain(`Previous summary: ${summary(1)}`);
  });
});

const RECALL_CARD = {
  name: 'recall-observer.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({ spec: 'chara_card_v3', spec_version: '3.0', data: { name: 'Recall observer', description: '', first_mes: 'The lighthouse is dark.' } })),
};
const node = (index: number) => `RECALL_NODE_${index}: the lamp was lit.`;
const summarizing = (request: FakeChatRequest) => request.messages[0]?.content === 'RECALL_SUMMARY';

test('a memory tool holds the memory slot, recalls by embedding, badges, follows edits and branches, and never holds a send', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let nodes = 0;
  const sent = await fakeProvider((request) => summarizing(request) ? [node(++nodes)] : ['The keeper nods.']);
  // Test 1's 간단 기억 stays on in this account and summarizes after every reply.
  const main = () => (sent as FakeChatRequest[]).filter((request) => !summarizing(request) && !auxiliary(request));
  const send = async (text: string) => {
    await page.getByLabel('메시지', { exact: true }).fill(text);
    await page.getByRole('button', { name: '보내기', exact: true }).click();
    await expect(page.getByRole('article').last()).toContainText('The keeper nods.');
    await expect(page.getByRole('article').last().getByRole('button', { name: '다시 생성', exact: true })).toBeAttached();
  };

  await test.step('pick the embedding model and import the recall tool', async () => {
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
    for (const role of ['대화 모델', '보조 모델']) {
      const picker = page.getByRole('button', { name: new RegExp(`^${role} · `) });
      if ((await picker.innerText()).includes(FAKE_MODEL)) continue;
      await picker.click();
      const saved = saving(page);
      await page.getByRole('menuitemradio', { name: new RegExp(`^${FAKE_MODEL}`) }).first().click();
      await saved;
      await expect(picker).toContainText(FAKE_MODEL);
    }
    const picker = page.getByRole('button', { name: /^임베딩 모델 · / });
    await picker.click();
    const saved = saving(page);
    await page.getByRole('menuitemradio', { name: new RegExp(`^${FAKE_EMBED}`) }).first().click();
    await saved;
    await expect(picker).toContainText(FAKE_EMBED);
    await importPlugin(page, 'recall');
    await expect(page.getByRole('switch', { name: '장기 기억 맡기기', exact: true })).toBeChecked();
  });

  await test.step('allowed as it came in, the plugin holds the memory and a chunk closes', async () => {
    await page.goto('/');
    const report = await importFile(page, pickBot, RECALL_CARD);
    await report.getByRole('button', { name: '새 채팅', exact: true }).click();
    // Pressed in a chat not saved yet: the press saves it, and the run lives through that first save.
    const input = page.getByLabel('메시지', { exact: true });
    await input.fill('first words');
    await page.getByRole('button', { name: '회상', exact: true }).click();
    await page.getByRole('button', { name: '크게 쓰기', exact: true }).click();
    await expect(input).toHaveValue('FIRST WORDS');
    await send('We climb the stairs.');
    await send('The lamp is cold.');
    await send('We light the lamp.');
    await expect.poll(() => embedded.length).toBe(1);
    expect(embedded[0]).toMatchObject({ model: FAKE_EMBED, input: [node(1)] });
    await expect(page.getByRole('article').nth(4)).toContainText('요약됨');
  });

  await test.step('the next request holds the memory in its slot, drops the covered messages and recalls after the history', async () => {
    await send('Is the lamp lit?');
    const messages = main().at(-1)!.messages;
    const memory = messages.findIndex(({ content }) => content === node(1));
    expect(memory).toBeGreaterThan(-1);
    expect(messages.some(({ content }) => content === 'We climb the stairs.')).toBe(false);
    expect(messages.some(({ content }) => content === 'We light the lamp.')).toBe(true);
    const recall = messages.findIndex(({ content }) => content.includes(`RECALL: ${node(1)}`));
    expect(recall).toBeGreaterThan(messages.findIndex(({ content }) => content === 'We light the lamp.'));
    expect(embedded.at(-1)).toMatchObject({ input: ['Is the lamp lit?'] });
    const last = page.getByRole('article').last();
    await last.hover();
    await last.getByRole('button', { name: '메시지 메뉴', exact: true }).click();
    await page.getByRole('menuitem', { name: '응답 정보', exact: true }).click();
    const panel = page.getByRole('complementary', { name: '응답 정보', exact: true });
    await panel.getByRole('button', { name: '기억', exact: true }).click();
    await expect(panel).toContainText('회상 기억');
    await expect(panel).toContainText(node(1));
    await page.getByRole('button', { name: '응답 정보 닫기', exact: true }).click();
  });

  const chat = page.url();
  await test.step('a branch carries the memory under its own ids', async () => {
    const covered = page.getByRole('article').nth(4);
    await covered.hover();
    await covered.getByRole('button', { name: '메시지 메뉴', exact: true }).click();
    await page.getByRole('menuitem', { name: '여기서 분기', exact: true }).click();
    await page.getByRole('status').getByRole('button', { name: '열기', exact: true }).click();
    await expect(page).not.toHaveURL(chat);
    await send('Back on the stairs.');
    expect(main().at(-1)!.messages.some(({ content }) => content === node(1))).toBe(true);
    await page.goto(chat);
  });

  await test.step('an edit of a covered message marks its node stale, and its badge leaves with the version it replaced', async () => {
    const first = page.getByRole('article').nth(1);
    const badged = page.getByRole('article').nth(4);
    await expect(badged).toContainText('요약됨');
    await badged.hover();
    await badged.getByRole('button', { name: '수정', exact: true }).click();
    await page.getByRole('textbox', { name: '메시지 수정', exact: true }).fill('The keeper bows.');
    await page.getByRole('button', { name: '저장', exact: true }).click();
    await expect(badged).not.toContainText('요약됨');
    await send('And now?');
    const messages = main().at(-1)!.messages;
    expect(messages.some(({ content }) => content === node(1))).toBe(false);
    expect(messages.some(({ content }) => content === 'We climb the stairs.')).toBe(true);
    await expect(first).toContainText('We climb the stairs.');
  });

  await test.step('an action waiting on its question never holds a send, which dismisses the question', async () => {
    const target = page.getByRole('article').nth(2);
    await target.hover();
    await target.getByRole('button', { name: '메시지 메뉴', exact: true }).click();
    await page.getByRole('menuitem', { name: '다시 정리', exact: true }).click();
    await expect(page.getByText('이 부분을 다시 정리할까요?', { exact: true })).toBeVisible();
    await send('Still here.');
    await expect(page.getByText('이 부분을 다시 정리할까요?', { exact: true })).toBeHidden();
  });

  await test.step('an input item replaces the typed text, and 되돌리기 puts it back', async () => {
    const input = page.getByLabel('메시지', { exact: true });
    await input.fill('quiet please');
    await page.getByRole('button', { name: '회상', exact: true }).click();
    await page.getByRole('button', { name: '크게 쓰기', exact: true }).click();
    await expect(input).toHaveValue('QUIET PLEASE');
    await page.getByRole('button', { name: /^되돌리기/ }).click();
    await expect(input).toHaveValue('quiet please');
    await input.fill('');
  });

  await test.step('after reload the data stand and the memory panel names the tool; turned off, built-in memory is back', async () => {
    const badges = page.getByText('요약됨', { exact: true });
    const before = await badges.count();
    expect(before).toBeGreaterThan(0);
    await page.reload();
    await expect(page.getByRole('article').first()).toBeVisible();
    await expect(badges).toHaveCount(before);
    const memoryPanel = async () => {
      // The chat header slides in only while the pointer is near the top.
      await page.mouse.move(720, 10);
      await page.getByRole('button', { name: '채팅 메뉴', exact: true }).click();
      await page.getByRole('menuitem', { name: '장기 기억', exact: true }).click();
      return page.getByRole('complementary', { name: '장기 기억', exact: true });
    };
    const panel = await memoryPanel();
    await expect(panel).toContainText('회상 기억 플러그인이 장기 기억을 관리하고 있어요.');
    await page.goto('/plugins');
    await page.getByRole('button', { name: /회상 기억/ }).click();
    const saved = saving(page);
    await page.getByRole('switch', { name: '항상 켜기', exact: true }).click();
    await saved;
    await expect(page.getByRole('switch', { name: '항상 켜기', exact: true })).not.toBeChecked();
    await page.goto(chat);
    await expect(await memoryPanel()).not.toContainText('플러그인이 장기 기억을 관리하고 있어요');
  });
});

test('a plugin tool the chat model calls runs in the turn, and the reply shows the call', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The other specs' plugins stay on in this account and ask the fake model too, never with tools.
  const sent = await fakeProvider((request) => request.messages.at(-1)?.role === 'tool' ? ['The die shows 17.'] : request.tools?.length ? ['Rolling. ', { call: 'p1_roll', arguments: '{"sides":20}' }] : ['A summary.']);
  await assign(page, ['대화 모델']);
  await importPlugin(page, 'dice');
  await page.goto('/');
  const report = await importFile(page, pickBot, CARD);
  await report.getByRole('button', { name: '새 채팅', exact: true }).click();
  await page.getByLabel('메시지', { exact: true }).fill('Roll a d20 for me.');
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  const reply = page.getByRole('article').last();
  await expect(reply).toContainText('Rolling. The die shows 17.');
  await expect(reply.getByText('roll → 17', { exact: true })).toBeVisible();
  const answered = (sent as FakeChatRequest[]).find((request) => request.messages.at(-1)?.role === 'tool')!;
  expect(answered.messages.at(-1)!.content).toBe('17');
  await page.reload();
  await expect(page.getByRole('article').last().getByText('roll → 17', { exact: true })).toBeVisible();
});

test('words a plugin says of itself with a reply are filed in 알림함 with no toast, and words a press asked for are a toast', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeProvider(() => ['A summary.']);
  await assign(page, ['대화 모델']);
  await importPlugin(page, 'murmur');
  await page.goto('/');
  const report = await importFile(page, pickBot, CARD);
  await report.getByRole('button', { name: '새 채팅', exact: true }).click();
  const send = async (text: string) => {
    await page.getByLabel('메시지', { exact: true }).fill(text);
    await page.getByRole('button', { name: '보내기', exact: true }).click();
    await expect(page.getByRole('article').last().getByRole('button', { name: '다시 생성', exact: true })).toBeAttached();
  };
  await send('One.');
  await send('Two.');
  const bell = page.getByRole('button', { name: /^알림/ });
  await expect(bell).toHaveAccessibleName('알림, 1개');
  await expect(page.getByText('호감도가 조금 올랐어요.', { exact: true })).toHaveCount(0);
  await bell.click();
  const box = page.getByRole('dialog', { name: '알림', exact: true });
  await expect(box.getByRole('list', { name: '지난 알림', exact: true })).toContainText('중얼이 ×2');
  await expect(box).toContainText('호감도가 조금 올랐어요.');
  await box.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(bell).toHaveAccessibleName('알림');
  await page.getByRole('button', { name: '채팅 메뉴', exact: true }).click();
  await page.getByRole('menuitem', { name: /^인사시키기/ }).click();
  await expect(page.getByRole('status').filter({ hasText: '눌러서 나온 말이에요.' })).toBeVisible();
});

// The fixture's box under a message, as tall as its sheet makes it, its button at its start.
const ROOM_HEIGHT = 64;

test('a Risu plugin\'s box written on a message\'s row stands in that message\'s room, under the plugin\'s name, which the user folds and hides', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeProvider(() => ['The gate swings open.']);
  await assign(page, ['대화 모델']);
  await page.goto('/');
  const report = await importFile(page, pickBot, CARD);
  await report.getByRole('button', { name: '새 채팅', exact: true }).click();
  const chat = page.url();
  await importPlugin(page, 'room');
  await page.goto(chat);
  await page.getByLabel('메시지', { exact: true }).fill('Open it.');
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  const last = page.getByRole('article').last();
  await expect(last).toContainText('The gate swings open.');
  await expect(last.getByRole('button', { name: '다시 생성', exact: true })).toBeAttached();
  const named = last.getByRole('region', { name: '상자 시험', exact: true });
  const space = last.locator('[data-message-room]');
  // The box is written anew when its row reads otherwise (a plugin's summary landing after the reply) and laid a frame
  // after its room moved: a press in between finds no button where it was, so it is made again.
  const press = (count: number) => expect(async () => {
    const at = (await space.boundingBox())!;
    await page.mouse.click(at.x + 24, at.y + ROOM_HEIGHT / 2);
    await expect(page.getByText(`room pressed ${count}`, { exact: true })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });

  await test.step('its box asks a room as tall as it lies there, under a line with the plugin\'s name', async () => {
    await expect(named).toBeVisible();
    await expect.poll(async () => (await space.boundingBox())?.height).toBe(ROOM_HEIGHT);
  });

  await test.step('a press on its button reaches the plugin, which finds the button by Risu\'s tree and where it is drawn', async () => {
    await press(1);
  });

  await test.step('folded, the room goes and the line stays; open again, the box is there to press', async () => {
    await named.getByRole('button', { name: '상자 접기', exact: true }).click();
    await expect(space).toHaveCount(0);
    await expect(named).toBeVisible();
    await named.getByRole('button', { name: '상자 펼치기', exact: true }).click();
    await expect.poll(async () => (await space.boundingBox())?.height).toBe(ROOM_HEIGHT);
    await press(2);
  });

  await test.step('hidden in this chat from the message\'s menu, the line and the room go, and the plugin is turned off for the specs after', async () => {
    await last.hover();
    await last.getByRole('button', { name: '메시지 메뉴', exact: true }).click();
    await page.getByRole('menuitem', { name: '이 채팅에서 상자 숨기기', exact: true }).click();
    await expect(named).toHaveCount(0);
    await expect(space).toHaveCount(0);
    await page.goto('/plugins');
    await page.getByRole('button', { name: /상자 시험/ }).click();
    const saved = saving(page);
    await page.getByRole('switch', { name: '항상 켜기', exact: true }).click();
    await saved;
    await expect(page.getByRole('switch', { name: '항상 켜기', exact: true })).not.toBeChecked();
  });
});

// The fixture's boxes, in a 1440 by 900 window: a button at the right, and a band that only shows over the composer.
const LAYER_BUTTON = [1326, 184] as const;
const LAYER_WHERE = [1326, 232] as const;
const LAYER_PANEL = [1326, 268] as const;
const LAYER_BAND = 140;

test('a Risu plugin draws on a layer of its own over the chat: its boxes are its own, the rest of the screen the app\'s', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeProvider(() => [`${Array.from({ length: 60 }, (_, line) => `Line ${line}.`).join('\n\n')}\n\n<span data-probe="spot">one</span> <span data-probe="spot" style="color:teal">two</span>`]);
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });
  await assign(page, ['대화 모델']);
  await page.goto('/');
  const report = await importFile(page, pickBot, CARD);
  await report.getByRole('button', { name: '새 채팅', exact: true }).click();
  await page.getByLabel('메시지', { exact: true }).fill('Tell me all of it.');
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  await expect(page.getByRole('article').last()).toContainText('Line 59.');
  await expect(page.getByRole('article').last().getByRole('button', { name: '다시 생성', exact: true })).toBeAttached();
  const chat = page.url();
  await importPlugin(page, 'layer');
  await page.goto(chat);
  const frame = page.locator('iframe[src*="role=frame"]');
  const clip = () => frame.evaluate((element) => element.style.clipPath);
  const storyTop = () => page.locator('main > div').filter({ has: page.locator('[data-key]') }).evaluate((element) => element.scrollTop);

  await test.step('the frame shows over the chat, on its boxes alone, and a press on its button is its own', async () => {
    await expect(frame).toBeVisible();
    await expect.poll(clip).toContain('path(');
    await page.mouse.click(...LAYER_BUTTON);
    await expect(page.getByText('layer pressed 1', { exact: true })).toBeVisible();
  });

  await test.step('a press on a box that only shows goes through to the app, and the frame has its button back after', async () => {
    const field = page.getByLabel('메시지', { exact: true });
    const at = (await field.boundingBox())!;
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    expect(y).toBeGreaterThan(900 - LAYER_BAND);
    await page.mouse.move(x, y - 4);
    await page.mouse.move(x, y);
    await expect(frame).toHaveClass(/released/);
    await page.mouse.click(x, y);
    await expect(field).toBeFocused();
    await page.keyboard.type('through');
    await expect(field).toHaveValue('through');
    await page.mouse.move(...LAYER_BUTTON);
    await expect(frame).not.toHaveClass(/released/);
    await page.mouse.click(...LAYER_BUTTON);
    await expect(page.getByText('layer pressed 2', { exact: true })).toBeVisible();
  });

  await test.step('it is told where the app draws the chat\'s screen, a row, a node the bot marked and a paragraph with no mark, hears where a press on a message was, keeps a mark of its own on the screen that shows nothing, and styles its own box from a sheet put in what it finds as head; the copy of a styled reply asked the page\'s CSP nothing, a chat panel lies along the foot of that screen, over the composer, and the rows stand in Risu\'s tree, the newest first', async () => {
    await page.getByRole('article').last().locator('span[data-probe="spot"]').nth(1).click();
    await page.mouse.click(...LAYER_WHERE);
    const told = page.getByText(/^layer where /);
    await expect(told).toBeVisible();
    const [screen, row, mark, height, unmarked, kept, shown, tapped, styled, dock, order] = JSON.parse((await told.innerText()).slice('layer where '.length)) as [number[], number[], number[], number, number[], boolean, string, number[], number, number[], string[]];
    const box = async (locator: Locator) => { const { x, y, width, height } = (await locator.boundingBox())!; return [x, y, width, height].map(Math.round); };
    const last = page.getByRole('article').last();
    expect(screen).toEqual(await box(page.locator('main > div').filter({ has: page.locator('[data-key]') })));
    expect(row).toEqual(await box(last));
    expect(order.length).toBeGreaterThan(1);
    expect(order).toEqual(order.map((_, at) => String(order.length - 1 - at)));
    expect(mark).toEqual(await box(last.locator('span[data-probe="spot"]').nth(1)));
    expect(height).toBe(screen[3]);
    const lines = last.locator('p');
    expect(unmarked).toEqual([await lines.count(), ...await box(lines.nth(2))]);
    expect([kept, shown, tapped, styled]).toEqual([true, 'refused', [1], 37]);
    expect(violations).toEqual([]);
    const field = (await page.getByLabel('메시지', { exact: true }).boundingBox())!;
    expect([dock[0], dock[2]]).toEqual([screen[0]! + 16, screen[2]! - 32]);
    // The composer may have folded since the dock was laid, so only that neither covers the other is told here.
    expect(field.y - (dock[1]! + dock[3]!)).toBeGreaterThanOrEqual(8);
    expect(dock[1]! + dock[3]!).toBeGreaterThan(screen[1]! + screen[3]! - 200);
  });

  await test.step('a wheel over its box, which scrolls nothing of its own, moves the chat', async () => {
    const top = await storyTop();
    expect(top).toBeGreaterThan(400);
    await page.mouse.move(...LAYER_PANEL);
    await page.mouse.wheel(0, -300);
    await expect.poll(storyTop).toBeLessThan(top - 100);
  });

  await test.step('its own page opens from the chat menu in place of the layer, which comes back as the page closes', async () => {
    await page.getByRole('button', { name: '채팅 메뉴', exact: true }).click();
    await page.locator('[role^="menuitem"]', { hasText: '레이어 시험 열기' }).click();
    const inner = page.frameLocator('iframe[src*="role=frame"]');
    await expect(inner.getByRole('heading', { name: 'layer probe page', exact: true })).toBeVisible();
    await expect.poll(clip).toBe('');
    await inner.getByRole('button', { name: '닫기', exact: true }).click();
    await expect.poll(clip).toContain('path(');
  });

  await test.step('a window over the chat takes the layer away until it closes, and the plugin is turned off for the specs after', async () => {
    // The band that only shows asks for the whole width; laid no further than the chat's column, it leaves the rail's 설정
    // to the app.
    const settings = page.getByRole('button', { name: '설정', exact: true });
    await settings.click();
    await expect(page.getByRole('navigation', { name: '설정' })).toBeVisible();
    await expect(frame).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('navigation', { name: '설정' })).toHaveCount(0);
    await expect(frame).toBeVisible();
    await expect.poll(clip).toContain('path(');
    await settings.click();
    await settingsPage(page, '플러그인');
    await page.getByRole('button', { name: /레이어 시험/ }).click();
    const saved = saving(page);
    await page.getByRole('switch', { name: '항상 켜기', exact: true }).click();
    await saved;
    await expect(page.getByRole('switch', { name: '항상 켜기', exact: true })).not.toBeChecked();
  });
});
