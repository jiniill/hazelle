import { expect, it } from 'vitest';
import { accountSettings } from '../account-settings';
import { setDefaultModel } from '../models/assignment';
import { setProfileSettings } from '../models/profiles';
import { answerable, testServer } from '../testing';
import { SHARED_CHAT } from './features';
import { memoryWriter } from './memory-read';

const server = testServer();

it("asks without the 묶음's 응답 최대 길이, a reply's, and keeps its other settings", () =>
  server.withSession(async (session) => {
    const { store } = session;
    await answerable(session);
    const [connection] = store.list('connection');
    await setDefaultModel(store, 'aux', { connection: connection!.id, model: connection!.value.starred[0]!.id });
    await setProfileSettings(store, accountSettings(store).profile!, { maxOutput: 2000, temperature: 0.5 });
    expect(memoryWriter(store, SHARED_CHAT)).toMatchObject({ settings: { temperature: 0.5 } });
    expect(memoryWriter(store, SHARED_CHAT)).not.toHaveProperty('settings.maxOutput');
  }));
