import { expect, test, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { assignFake, CARD, confirmImport, enter, fakeProvider, importFile, pickBot, pickFile, saving, settingsPage } from './helpers';

test('a Risu document can run its own nonce module and read local files, with both network settings', async ({ page }) => {
  const remote = new Set<string>();
  await page.route('https://files.invalid/**', (route) => {
    remote.add(new URL(route.request().url()).pathname);
    if (route.request().resourceType() === 'media') return route.fulfill({ contentType: 'audio/wav', body: Buffer.alloc(16) });
    return route.fulfill({ contentType: 'application/javascript', body: 'window.escaped = true' });
  });
  const nonces = new Set<string>();
  for (const network of [false, true]) {
    await page.goto('/sandbox.html?role=frame' + (network ? '&network=1' : ''));
    const result = await page.evaluate<{ nonce: string }>(`(async () => {
      const nonce = document.querySelector('script[nonce]').nonce;
      const script = (text, key, src) => {
        const element = document.createElement('script');
        element.nonce = key;
        if (src) element.src = src;
        else element.textContent = text;
        document.body.append(element);
      };
      const code = document.createElement('script');
      code.type = 'module';
      code.nonce = nonce;
      code.textContent = 'document.title = "loaded"';
      document.body.append(code);
      script('window.escaped = true', '');
      script('window.escaped = true', 'HAZELLE_NONCE');
      script('', nonce, 'https://files.invalid/remote.js');
      const button = document.createElement('button');
      button.setAttribute('onclick', 'window.escaped = true');
      button.click();
      const blob = URL.createObjectURL(new Blob(['local']));
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = URL.createObjectURL(new Blob(['body { --local: ready; }'], { type: 'text/css' }));
      document.head.append(css);
      const local = await (await fetch(blob)).text();
      const data = await (await fetch('data:text/plain,ok')).text();
      const direct = await fetch('https://files.invalid/raw').then(() => true, () => false);
      // An unsupported sound still makes a request if, and only if, media-src permits the origin.
      await new Promise((resolve) => {
        const audio = new Audio();
        audio.onerror = () => resolve();
        audio.src = 'https://files.invalid/${network ? 'on' : 'off'}.wav';
        audio.load();
      });
      const opaque = window.origin === 'null';
      return { nonce, local, data, direct, opaque };
    })()`);
    expect(result).toMatchObject({ local: 'local', data: 'ok', direct: false, opaque: true });
    expect(result.nonce).toHaveLength(24);
    nonces.add(result.nonce);
    await expect(page).toHaveTitle('loaded');
    await expect.poll(() => page.evaluate("getComputedStyle(document.body).getPropertyValue('--local').trim()")).toBe('ready');
    expect(await page.evaluate("'escaped' in window")).toBe(false);
    // A browser may probe a media file with more than one range request.
    expect([...remote]).toEqual(network ? ['/on.wav'] : []);
  }
  expect(nonces.size).toBe(2);
});

// This runs in the real opaque plugin frame. No external servers, proprietary plugins or model weights are needed.
const plugin = {
  name: 'service-test.js', mimeType: 'application/javascript',
  buffer: Buffer.from([
    '//@api 3.0',
    '//@name hazelle_device_test',
    'window.serviceTest = async (url, init) => (await fetch(url, init)).text();',
    'window.readyTest = async () => (await Risuai.getCurrentCharacterIndex()) >= 0;',
    'window.storeTest = () => Risuai.getLocalPluginStorage();',
  ].join('\n')),
};

async function install(page: Page, file: typeof plugin, grants: string[]) {
  await fakeProvider(() => ['The lighthouse shines.']);
  await assignFake(page, await enter(page), ['대화 모델', '보조 모델']);
  await page.goto('/');
  const report = await importFile(page, pickBot, CARD);
  await report.getByRole('button', { name: '새 채팅', exact: true }).click();
  await page.getByLabel('메시지', { exact: true }).fill('test');
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  await expect(page.getByRole('article').last().getByRole('button', { name: '다시 생성', exact: true })).toBeAttached();
  const chat = page.url();
  await page.goto('/plugins');
  await pickFile(page, '플러그인 가져오기', file);
  const dialog = page.getByRole('dialog', { name: '가져올까요?' });
  for (const name of grants) {
    const grant = dialog.getByRole('switch', { name, exact: true });
    if (!(await grant.isChecked())) await grant.click();
  }
  await (await confirmImport(page)).getByRole('button', { name: '플러그인 열기', exact: true }).click();
  await expect(page.getByRole('switch', { name: '항상 켜기', exact: true })).toBeChecked();
  return { chat, settings: page.url() };
}

async function opened(page: Page, chat: string) {
  await page.goto(chat);
  const probe = async () => {
    for (const frame of page.frames()) {
      if (frame.url().includes('role=frame') && await frame.evaluate('window.readyTest?.()').catch(() => false)) return frame;
    }
  };
  await expect.poll(async () => !!await probe(), { timeout: 15_000 }).toBe(true);
  return (await probe())!;
}

test('Risu fetch uses the relay or an exact device grant, preserves binary storage and reports blocked resources', async ({ page }) => {
  const received: { path: string; method: string; cookie?: string; referer?: string; body: string }[] = [];
  const service = createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part);
    received.push({ path: req.url!, method: req.method!, cookie: req.headers.cookie, referer: req.headers.referer, body: Buffer.concat(parts).toString() });
    if (req.url === '/move') return res.writeHead(302, { location: '/never' }).end();
    res.end('connected');
  });
  service.listen(0, '127.0.0.1');
  await once(service, 'listening');
  const address = service.address();
  if (!address || typeof address === 'string') throw new Error('port');
  const origin = 'http://127.0.0.1:' + address.port;
  try {
    const { settings, chat } = await install(page, plugin, ['외부 연결']);
    const relayed: string[] = [];
    await page.route('**/api/relay', async (route) => {
      const url = new URL(route.request().postDataJSON().url);
      relayed.push(url.hostname);
      return route.fulfill({ headers: { 'x-relay': 'upstream' }, body: 'relayed' });
    });
    const first = await opened(page, chat);
    await expect(first.evaluate((url) => fetch(url), origin)).rejects.toThrow(/local-not-allowed/);
    expect(received).toHaveLength(0);
    expect(relayed).toEqual([]);
    expect(await first.evaluate('serviceTest("https://api.invalid/hello?secret=hidden")')).toBe('relayed');
    expect(relayed).toEqual(['api.invalid']);
    const uploaded = new Set<string>();
    const repeated: string[] = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (!path.startsWith('/api/files/')) return;
      if (request.method() === 'PUT') uploaded.add(path);
      if (request.method() === 'GET' && uploaded.has(path)) repeated.push(path);
    });
    await first.evaluate('storeTest().then(s => Promise.all([s.setItem("bytes",new Uint8Array([42,7])), s.setItem("blob", new Blob(["ok"], {type:"text/plain"})), s.setItem("buffer",new Uint8Array([8,9]).buffer)]))');
    await page.goto(settings);
    const services = page.getByRole('button', { name: '이 기기의 서비스', exact: true });
    await services.click();
    const input = page.getByLabel('서비스 주소', { exact: true });
    await input.fill(origin + '/wrong');
    await page.getByRole('button', { name: '이 주소 허용' }).click();
    await expect(page.getByText(/포트까지 입력/)).toBeVisible();
    await input.fill(origin);
    await page.getByRole('button', { name: '이 주소 허용' }).click();
    expect(received).toHaveLength(0);
    await page.getByRole('button', { name: /^연결 확인 · / }).click();
    await expect(page.getByText(/응답을 받았어요 \(HTTP 200\)/)).toBeVisible();
    expect(received).toHaveLength(1);
    await page.getByRole('button', { name: /플러그인이 저장한 파일/ }).click();
    await expect(page.getByRole('group', { name: '저장된 파일' }).getByRole('button')).toHaveCount(3);
    const second = await opened(page, chat);
    expect(await second.evaluate('storeTest().then(async s => { const b = await s.getItem("blob"); return [b.type, await b.text(), ...await s.getItem("bytes"), ...new Uint8Array(await s.getItem("buffer"))]; })')).toEqual(['text/plain', 'ok', 42, 7, 8, 9]);
    expect(uploaded.size).toBe(3);
    expect(repeated).toEqual([]);
    await page.context().addCookies([{ name: 'probe', value: 'private', url: origin }]);
    expect(await second.evaluate(async (url) => (await fetch(url + '/ok', { method: 'POST', body: 'hello' })).text(), origin)).toBe('connected');
    await expect(second.evaluate((url) => fetch(url + '/move'), origin)).rejects.toThrow(/local-failed/);
    await expect(second.evaluate((url) => fetch(url.replace('127.0.0.1', 'localhost')), origin)).rejects.toThrow(/local-not-allowed/);
    await expect(second.evaluate((url) => fetch(url), 'http://127.0.0.1:' + (address.port - 1))).rejects.toThrow(/local-not-allowed/);
    expect(received.map(({ path }) => path)).toEqual(['/', '/ok', '/move']);
    expect(received[1]).toEqual({ method: 'POST', path: '/ok', body: 'hello', cookie: undefined, referer: undefined });
    expect(relayed).toEqual(['api.invalid']);
    await second.evaluate(`(() => {
      const element = document.createElement('script');
      element.src = 'https://script.invalid/private?key=hidden';
      element.nonce = document.querySelector('script[nonce]').nonce;
      document.body.append(element);
    })()`);
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await settingsPage(page, '플러그인');
    await page.getByRole('button', { name: /hazelle_device_test/ }).click();
    await page.getByRole('button', { name: /호환성 점검/ }).click();
    const issue = page.getByText(/스크립트 · script\.invalid/);
    await expect(issue).toContainText('외부 스크립트');
    await expect(issue).not.toContainText(/private|hidden|외부 연결/);
    await page.getByRole('button', { name: /플러그인이 저장한 파일/ }).click();
    await page.getByRole('button', { name: 'local:bytes 삭제' }).click();
    const remove = page.getByRole('dialog', { name: '저장된 파일을 삭제할까요?' });
    const deleted = saving(page);
    await remove.getByRole('button', { name: '삭제', exact: true }).click();
    await deleted;
    await expect(page.getByRole('group', { name: '저장된 파일' }).getByRole('button')).toHaveCount(2);
    await services.click();
    await page.getByRole('button', { name: /^허용 취소 · / }).click();
    const third = await opened(page, chat);
    await expect(third.evaluate((url) => fetch(url), origin)).rejects.toThrow(/local-not-allowed/);
    expect(received).toHaveLength(3);
    expect(await third.evaluate('storeTest().then(s => s.getItem("bytes"))')).toBeNull();

    await page.goto(settings);
    const denied = saving(page);
    await page.getByRole('switch', { name: '외부 연결', exact: true }).click();
    await denied;
    const offline = await opened(page, chat);
    expect(await offline.evaluate('serviceTest("data:text/plain,hello")')).toBe('hello');
    await expect(offline.evaluate('serviceTest("https://api.invalid/blocked")')).rejects.toThrow(/not-allowed/);
    expect(relayed).toEqual(['api.invalid']);
    await page.goto(settings);
    const saved = saving(page);
    await page.getByRole('switch', { name: '항상 켜기', exact: true }).click();
    await saved;
  } finally { service.closeAllConnections(); service.close(); }
});

test('device editing needs an explicit upgrade and streams reach both fetch APIs before the service finishes', async ({ page }) => {
  const calls: string[] = [];
  let finish = () => {};
  let disconnected = false;
  const service = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    calls.push(req.method + ' ' + req.url);
    if (req.url === '/lines' || req.url === '/events') {
      res.setHeader('Content-Type', req.url === '/events' ? 'text/event-stream' : 'application/x-ndjson');
      res.write(req.url === '/events' ? 'data: first\n\n' : '{"step":1}\n');
      finish = () => { res.end('{"step":2}\n'); };
      if (req.url === '/events') res.on('close', () => { disconnected = true; });
    } else res.end('ok');
  });
  service.listen(0, '127.0.0.1');
  await once(service, 'listening');
  const address = service.address();
  if (!address || typeof address === 'string') throw new Error('port');
  const origin = 'http://127.0.0.1:' + address.port;
  try {
    const file = { ...plugin, name: 'device-stream.js', buffer: Buffer.from(plugin.buffer.toString().replace('hazelle_device_test', 'hazelle_stream_test')) };
    const { chat, settings } = await install(page, file, ['외부 연결']);
    const services = page.getByRole('button', { name: '이 기기의 서비스', exact: true });
    await services.click();
    await page.getByLabel('서비스 주소', { exact: true }).fill(origin);
    await page.getByRole('button', { name: '이 주소 허용' }).click();
    await expect(page.getByRole('button', { name: /^연결 확인 · / })).toBeVisible();
    // A device record from before the editing grant.
    const key = await page.evaluate((origin) => {
      const key = Object.keys(localStorage).find((key) => key.startsWith('hazelle:services:') && localStorage[key].includes(origin))!;
      const { file, origins } = JSON.parse(localStorage[key]);
      localStorage.setItem(key, JSON.stringify({ file, origins }));
      return key;
    }, origin);
    const old = await opened(page, chat);
    expect(await old.evaluate(async (url) => (await fetch(url + '/config')).text(), origin)).toBe('ok');
    await expect(old.evaluate((url) => fetch(url + '/config', { method: 'PUT', body: '{}' }), origin)).rejects.toThrow(/local-upgrade/);
    expect(calls).toEqual(['GET /config']);
    await page.goto(settings);
    await services.click();
    await page.getByRole('button', { name: /^수정·삭제 허용 · / }).click();
    await expect(page.getByRole('button', { name: /^수정·삭제 허용 · / })).toHaveCount(0);
    const frame = await opened(page, chat);
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      expect(await frame.evaluate(async ({ origin, method }) => (await fetch(origin + '/config', { method, body: '{}' })).text(), { origin, method })).toBe('ok');
    }
    await expect(frame.evaluate(() => fetch('https://example.invalid/config', { method: 'PUT' }))).rejects.toThrow(/local-method/);
    expect(calls).toEqual(['GET /config', 'PUT /config', 'PATCH /config', 'DELETE /config']);
    await frame.evaluate((url) => { Object.assign(globalThis, { serviceUrl: url }); }, origin);
    for (const [request, chunk] of [['fetch(serviceUrl + "/lines")', '{"step":1}\n'], ['Risuai.nativeFetch(serviceUrl + "/events")', 'data: first\n\n']] as const) {
      await frame.evaluate('window.firstChunk = ""; window.more = (async () => { const r = (await ' + request + ').body.getReader(); window.firstChunk = new TextDecoder().decode((await r.read()).value); return new TextDecoder().decode((await r.read()).value); })().catch(() => "stopped"); void 0;');
      await expect.poll(() => frame.evaluate('firstChunk')).toBe(chunk);
      if (request.startsWith('fetch')) {
        finish();
        expect(await frame.evaluate('more')).toBe('{"step":2}\n');
      } else {
        // Revoke from a second tab with the same browser storage while the plugin awaits more data.
        const other = await page.context().newPage();
        await other.goto('/api/health');
        await other.evaluate((key) => localStorage.removeItem(key), key);
        await other.close();
        expect(await frame.evaluate('more')).toBe('stopped');
        await expect.poll(() => disconnected).toBe(true);
      }
    }
    await page.goto(settings);
    const saved = saving(page);
    await page.getByRole('switch', { name: '항상 켜기', exact: true }).click();
    await saved;
  } finally { service.closeAllConnections(); service.close(); }
});

test('Risu can pair chat translations, keep settings and read permitted images after a reload', async ({ page }) => {
  const file = { ...plugin, name: 'pair.js', buffer: Buffer.from([
    '//@api 3.0',
    '//@name hazelle_pair_test',
    '//@arg context_window int Window',
    'window.readyTest = async () => (await Risuai.getCurrentCharacterIndex()) >= 0;',
    'window.pictures = async () => {',
    '  const canvas = document.createElement("canvas");',
    '  canvas.width = canvas.height = 8;',
    '  canvas.getContext("2d").fillRect(1, 1, 6, 6);',
    '  const png = canvas.toDataURL();',
    '  const bytes = Uint8Array.from(atob(png.split(",")[1]), ch => ch.charCodeAt(0));',
    '  return { png, id: await Risuai.createInlay(png, { name: "달.png" }), second: await Risuai.createInlay(bytes) };',
    '};',
    'let lastSource;',
    'Risuai.addRisuReplacer("beforeRequest", (messages, mode) => {',
    '  if (mode === "translate") lastSource = messages.at(-1).content.split("# Source\\n")[1];',
    '  return messages;',
    '});',
    'Risuai.addRisuReplacer("afterRequest", (text, mode) => mode === "translate" ? lastSource + " / " + text : text);',
  ].join('\n')) };
  const { chat, settings } = await install(page, file, ['채팅에 이미지 저장', '번역 요청과 결과 바꾸기']);
  const first = await opened(page, chat);
  await first.evaluate('Risuai.setArgument("context_window", "10")');
  await first.evaluate('Risuai.setArgument("private_name", "달")');
  const { png, id, second } = await first.evaluate<{ png: string; id: string; second: string }>('pictures()');
  expect(id).toBeTruthy();
  expect(second).toBeTruthy();
  expect(id).not.toBe(second);
  const asked = await fakeProvider(() => ['등대가 빛난다.']);
  // The source is the displayed text, which an always-on module of an earlier spec may have drawn on.
  const PAIRED = /The lighthouse shines\..* \/ 등대가 빛난다\./;
  const last = page.getByRole('article').last();
  await last.hover();
  await last.getByRole('button', { name: '번역', exact: true }).click();
  await expect(last).toContainText(PAIRED);
  expect(asked).toHaveLength(1);
  expect(JSON.stringify(asked)).not.toContain('# Source');
  const again = await opened(page, chat);
  await expect(last).toContainText(PAIRED);
  expect(await again.evaluate('Promise.all([Risuai.getArgument("context_window"), Risuai.getArgument("private_name")])')).toEqual([10, '달']);
  expect(await again.evaluate('Risuai.readInlay("' + id + '")')).toEqual({ data: png, type: 'image', ext: 'png', name: '달.png' });
  expect(await again.evaluate('Risuai.readInlay("' + second + '")')).toMatchObject({ data: png, name: second });
  await page.goto(settings);
  const denied = saving(page);
  await page.getByRole('switch', { name: '채팅에 이미지 저장', exact: true }).click();
  await denied;
  const locked = await opened(page, chat);
  expect(await locked.evaluate('pictures()')).toMatchObject({ id: null, second: null });
  await page.goto(settings);
  const saved = saving(page);
  await page.getByRole('switch', { name: '항상 켜기', exact: true }).click();
  await saved;
});
