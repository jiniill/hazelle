import { expect, it } from 'vitest';
import { prepareChat } from '../../connectors/preparation';
import { connectionRoute } from '../../connectors/registry';
import { ConnectorError } from '../../connectors/types';
import { accountSettings } from '../account-settings';
import { setDefaultModel } from '../models/assignment';
import { setProfileSettings } from '../models/profiles';
import { testConnection, testModel, testServer } from '../testing';
import { SHARED_CHAT } from './features';
import { memoryWriter } from './memory-read';

const server = testServer();

it.each([
  ['chat-completions', null, 2000, undefined],
  ['anthropic-messages', 64000, 2000, 64000],
  ['anthropic-messages', null, 2000, 2000],
  ['anthropic-messages', 200000, 2000, 2000],
  ['anthropic-messages', null, undefined, 'refused'],
] as const)('memory over %s with catalog limit %s and profile limit %s sends %s', (protocol, maxOutput, limit, expected) =>
  server.withSession(async (session) => {
    const { store } = session;
    const model = { ...testModel, contextLength: 200000, maxOutput };
    const connection = await store.create('connection', { ...testConnection, type: 'generic', baseUrl: 'https://example.com/v1', protocol, starred: [model] });
    if (!connection.ok) throw new Error(connection.error);
    await setDefaultModel(store, 'aux', { connection: connection.data.id, model: model.id });
    await setProfileSettings(store, accountSettings(store).profile!, { maxOutput: limit, temperature: 0.5 });
    const writer = memoryWriter(store, SHARED_CHAT);
    if ('kind' in writer) throw new Error(writer.kind);
    const route = connectionRoute(writer.route.connection.value, writer.route.model)!;
    const request = () => prepareChat(route, { model: writer.route.model, messages: [{ role: 'user', content: 'summarize' }], settings: writer.settings }).request;
    if (expected === 'refused') return expect(request).toThrow(new ConnectorError('max-tokens-unknown'));
    const body = JSON.parse(request().body!);
    expect(body.temperature).toBe(0.5);
    expect(body.max_tokens).toBe(expected);
  }));
