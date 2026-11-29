// The operator's 게시판 acts, run inside the app's container on node's stdin (scripts/board.sh). It opens a session of
// the operator account as a login does (server/session.ts), asks the app's own routes with it and takes it away, so
// each write is the board's own: its admin_log row, its unread marks. The token never leaves this process.
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import { URLSearchParams } from 'node:url';

const ACTS = {
  list: (...query) => ['GET', `posts?${new URLSearchParams(query.map((pair) => pair.split('=')))}`],
  show: (post) => ['GET', `posts/${post}`],
  comment: (post, text, parent) => ['POST', `posts/${post}/comments`, { text, parentId: parent === undefined ? null : Number(parent) }],
  status: (post, status, version) => ['PUT', `posts/${post}/status`, { status, version: version ?? null }],
};

const [act, ...args] = JSON.parse(Buffer.from(process.env.JOB, 'base64').toString());
if (!Object.hasOwn(ACTS, act)) {
  console.error(`board: no such act: ${act}`);
  process.exit(1);
}
const [method, path, body] = ACTS[act](...args);

const service = new DatabaseSync(join(process.env.HAZELLE_DATA, 'service.sqlite'));
service.exec('PRAGMA busy_timeout = 5000');
const { operator } = service.prepare('SELECT operator_account AS operator FROM installation').get();
const token = randomBytes(32).toString('hex');
const hash = createHash('sha256').update(token).digest('hex');
// The first request slides this minute to a login's lifetime (readSession): the delete below is what ends the session.
service.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)').run(hash, operator, Date.now() + 60_000);
try {
  const answer = await globalThis.fetch(`http://127.0.0.1:${process.env.PORT}/api/board/${path}`, {
    method,
    headers: { cookie: `__Host-session=${token}`, 'x-account': operator, ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  const text = await answer.text();
  if (!answer.ok) {
    console.error(`board: ${answer.status} ${text}`);
    process.exitCode = 1;
  } else if (text) console.log(JSON.stringify(JSON.parse(text), null, 2));
} finally {
  service.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
}
