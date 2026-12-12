import { expect, it, vi } from 'vitest';
import { testServer } from '../testing';
import { ScriptSchedule } from './schedule';

const server = testServer();

it('drops the last result of each idle chat', () =>
  server.withSession(async ({ store, scriptInteractions }) => {
    const schedule = new ScriptSchedule(store, scriptInteractions, new AbortController().signal);
    const chats = Array.from({ length: 12 }, () => crypto.randomUUID());
    for (const chat of chats) await schedule.queued(chat, async () => ({ body: { chat } }));
    await expect(schedule.queued('failed', async () => { throw new Error('failed'); })).rejects.toThrow('failed');
    expect(chats.some((id) => schedule.busy(id))).toBe(false);
    expect(schedule['queues'].size).toBe(0);
  }));

it('keeps the later run queued when the first fails, without blocking a different chat', () =>
  server.withSession(async ({ store, scriptInteractions }) => {
    const schedule = new ScriptSchedule(store, scriptInteractions, new AbortController().signal);
    let release!: () => void;
    let finish!: () => void;
    const waiting = new Promise<void>((done) => { release = done; });
    const ending = new Promise<void>((done) => { finish = done; });
    const first = schedule.queued('one', async () => { await waiting; throw new Error('failed'); });
    const later = vi.fn(async () => { await ending; return 42; });
    const second = schedule.queued('one', later);
    expect(await schedule.queued('two', async () => 'ready')).toBe('ready');
    expect(later).not.toHaveBeenCalled();
    release();
    await expect(first).rejects.toThrow('failed');
    await vi.waitFor(() => expect(later).toHaveBeenCalledOnce());
    expect(schedule.busy('one')).toBe(true);
    finish();
    expect(await second).toBe(42);
    expect(schedule.busy('one')).toBe(false);
  }));
