import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Post } from '../contracts/board';
import { testApp } from './testing';

let t: Awaited<ReturnType<typeof testApp>>;
let server: Server;
beforeAll(async () => {
  t = await testApp();
  await t.env.db.prepare('UPDATE service SET signup_cap = 10').run();
  // The app on a port over the service file, as scripts/board.mjs finds it inside the container.
  server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const answer = await t.raw(request.url!.slice('/api/'.length), { method: request.method, headers: request.headers as Record<string, string>, body: chunks.length ? Buffer.concat(chunks) : undefined });
    response.writeHead(answer.status).end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});
afterAll(() => {
  server.close();
  t.dispose();
});

// What scripts/board.sh has the container's node run.
const run = (...job: string[]) =>
  new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-'], {
      env: { ...process.env, HAZELLE_DATA: t.dir, PORT: String((server.address() as AddressInfo).port), JOB: Buffer.from(JSON.stringify(job)).toString('base64') },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err += chunk));
    child.on('close', (code) => resolve({ code, out, err }));
    createReadStream('scripts/board.mjs').pipe(child.stdin);
  });

it("reads, comments and sets a status as the operator through the board's own routes, and leaves no session behind", async () => {
  const admin = await t.signUp('operator');
  const author = await t.signUp('writer');
  await t.put('board/name', { name: '글쓴이' }, author.cookie);
  const { id } = (await (await t.post('board/posts', { title: '버튼이 안 보여요', text: '본문', category: 'bug', visibility: 'operator', diagnostics: null }, author.cookie)).json()) as { id: number };

  const shown = await run('show', String(id));
  expect((JSON.parse(shown.out) as { post: Post }).post.account).toEqual({ id: author.id, username: 'writer' });
  expect(JSON.parse((await run('list', 'visibility=operator', 'q=버튼이 안')).out)).toMatchObject({ posts: [{ id }] });
  expect((await run('comment', String(id), '고쳤어요.\n다음 버전에 나가요.')).code).toBe(0);
  expect(await run('status', String(id), 'done', 'v0.8.9')).toEqual({ code: 0, out: '', err: '' });

  const { post } = (await (await t.get(`board/posts/${id}`, author.cookie)).json()) as { post: Post };
  expect(post).toMatchObject({ status: 'done', version: 'v0.8.9', comments: [{ text: '고쳤어요.\n다음 버전에 나가요.', author: { name: '운영자', operator: true } }] });
  const { log } = (await (await t.get('admin/log', admin.cookie)).json()) as { log: { action: string }[] };
  expect(log.map(({ action }) => action)).toContain('post-status');

  expect(await run('status', String(id), 'fixed')).toMatchObject({ code: 1, out: '', err: expect.stringContaining('400 {"error":"bad-input"}') });
  expect(await run('hide', String(id))).toMatchObject({ code: 1, err: 'board: no such act: hide\n' });
  expect(await t.env.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?').bind(admin.id).first('n')).toBe(1);
});
