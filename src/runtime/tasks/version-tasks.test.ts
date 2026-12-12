import { expect, it, vi } from 'vitest';
import { shown } from '../../model/chat';
import { startChat } from '../chat/chat-log';
import { projectGreetings } from '../chat/greetings';
import type { ObjectStore } from '../store/store';
import { testServer } from '../testing';
import { VersionTasks, type VersionFailure, type VersionTarget } from './version-tasks';

const server = testServer();

async function opened(store: ObjectStore) {
  const chat = crypto.randomUUID();
  const message = crypto.randomUUID();
  const other = crypto.randomUUID();
  const lease = store.retainChat(chat);
  expect(await lease.ready).toBeNull();
  const greetings = projectGreetings(['First', 'Second'], [message, other], 1);
  expect(await startChat(store, chat, { title: null, character: null, models: {} }, greetings)).toBeNull();
  return { chat, message, other, leave: lease.release };
}

it('keeps the chat open for distinct versions, skips duplicates and leaves the displayed version alone', () =>
  server.withSession(async ({ store }) => {
    const { chat, message, other, leave } = await opened(store);
    const tasks = new VersionTasks<VersionFailure>();
    let finish!: () => void;
    const waiting = new Promise<void>((done) => { finish = done; });
    const write = vi.fn(async ({ reply, version }: VersionTarget) => {
      expect(shown(reply).id).toBe(version);
      await waiting;
      return null;
    });
    const first = tasks.start(store, chat, message, message, write);
    const duplicate = tasks.start(store, chat, message, message, write);
    const second = tasks.start(store, chat, message, other, write);
    leave();
    expect(tasks.snapshot().size).toBe(2);
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(shown(store.foldedChat(chat).messages[0]!).id).toBe(other);
    finish();
    await Promise.all([first, duplicate, second]);
    expect(tasks.snapshot().size).toBe(0);
    await vi.waitFor(() => expect(store.scopeState(chat)).toBe('unloaded'));
  }));

it('keeps failures until a retry and never writes a missing version', () =>
  server.withSession(async ({ store }) => {
    const { chat, message, leave } = await opened(store);
    const tasks = new VersionTasks<VersionFailure>();
    const write = vi.fn(async () => null);
    const missing = crypto.randomUUID();
    await tasks.start(store, chat, message, missing, write);
    expect(tasks.snapshot().get(missing)?.failure).toEqual({ kind: 'gone' });
    expect(write).not.toHaveBeenCalled();
    await tasks.start(store, chat, message, message, async () => ({ kind: 'tokenizer' }));
    expect(tasks.snapshot().get(message)?.failure).toEqual({ kind: 'tokenizer' });
    const retry = tasks.start(store, chat, message, message, write);
    expect(tasks.snapshot().get(message)?.failure).toBeNull();
    await retry;
    expect(tasks.snapshot().has(message)).toBe(false);
    expect(write).toHaveBeenCalledOnce();
    leave();
  }));

it('stops work in progress and skips pending and later versions on close', () =>
  server.withSession(async ({ store }) => {
    const { chat, message, other, leave } = await opened(store);
    const tasks = new VersionTasks<VersionFailure>();
    const write = vi.fn(({ signal }: VersionTarget) => new Promise<null>((done) => {
      signal.addEventListener('abort', () => done(null), { once: true });
    }));
    const running = tasks.start(store, chat, message, message, write);
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    const pending = tasks.start(store, chat, message, other, write);
    tasks.close();
    await Promise.all([running, pending]);
    await tasks.start(store, chat, message, message, write);
    expect(write).toHaveBeenCalledOnce();
    expect(tasks.snapshot().size).toBe(0);
    leave();
    await vi.waitFor(() => expect(store.scopeState(chat)).toBe('unloaded'));
  }));
