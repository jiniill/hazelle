import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { toolId } from '../../model/tool';
import type { ToolEvent } from '../../engine/script-api';
import { appendScripted, appendUserMessage, startChat } from '../chat/chat-log';
import { setModuleAlways } from '../library/modules';
import type { Session } from '../session';
import { testServer } from '../testing';
import { inProcessTools } from '../testing/tool-transport';
import { applyDraft } from './drafts';
import { ToolHost } from './host';
import { startDraft, type Start } from './starts';
import { setToolSettings } from './store';

const server = testServer();
const transport = inProcessTools((api, code) => { runInNewContext(code, { hazelle: api }, { timeout: 1000 }); });

// A start opened as a draft and applied, on a chat of one message and its reply.
function started(start: Start, test: (run: (event: ToolEvent) => ReturnType<ToolHost['run']>, reply: { index: number; id: string; version: string }, session: Session, module: string) => Promise<void>) {
  return server.withSession(async (session) => {
    const draft = await startDraft(session.store, 'jin', start);
    if (!draft.ok) throw new Error(draft.error);
    const applied = await applyDraft(session.store, session.files, draft.data);
    if (!applied.ok) throw new Error(applied.error);
    const module = applied.data.id;
    await setModuleAlways(session.store, module, true);
    const chat = crypto.randomUUID();
    await server.hold(session.store, chat);
    await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
    await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
    await appendScripted(session.store, chat, { edits: [], removed: [], added: [{ follows: null, ahead: null, messages: [{ role: 'assistant', text: 'The tide turns.' }] }], vars: null });
    await session.store.projections.evaluate(chat);
    const id = session.store.foldedChat(chat).messages[1]!.id;
    const host = session.tools as ToolHost;
    try {
      await host.warm(chat);
      await test((event) => {
        const context = session.scriptPages.pageContext(chat, module)!;
        return host.run(chat, { module, tool: session.store.get('tool', toolId(module))!.value }, context.scope, event, context.host);
      }, { index: 1, id, version: id }, session, module);
    } finally { host.close(); }
  }, (session, services) => new ToolHost(session, services, transport.open));
}

it('opens the badge start as a draft of the account\'s own that counts a reply and a message picked by its action', () => started('badge', async (run, reply, session, module) => {
  expect(session.store.get('tool', toolId(module))!.value.manifest).toMatchObject({ author: 'jin', displayName: '글자 수 배지', actions: [{ id: 'count', label: '글자 수 세기' }] });
  expect(await run({ kind: 'reply', reply })).toMatchObject({ tool: { badges: [{ index: 1, text: '13자' }] } });
  expect(await run({ kind: 'action', item: 'count', message: { ...reply, index: 0 } })).toMatchObject({ tool: { badges: [{ index: 0, text: '5자' }] } });
}));

it('answers the slot start\'s setting as the turn\'s prompt text', () => started('slot', async (run, _reply, session, module) => {
  expect(await run({ kind: 'prompt', turn: { memory: false } })).toMatchObject({ value: '장면 묘사는 세 문단을 넘기지 않는다.' });
  await setToolSettings(session, module, { note: '' });
  expect(await run({ kind: 'prompt', turn: { memory: false } })).toMatchObject({ value: null });
}));

it('wraps the typed text by the composer start\'s setting', () => started('composer', async (run, _reply, session, module) => {
  expect(await run({ kind: 'input', item: 'wrap', text: '웃는다' })).toMatchObject({ value: '*웃는다*' });
  await setToolSettings(session, module, { mark: '()' });
  expect(await run({ kind: 'input', item: 'wrap', text: '웃는다' })).toMatchObject({ value: '(웃는다)' });
}));

it('counts replies in the state start\'s chat state and badges the count', () => started('state', async (run, reply) => {
  expect(await run({ kind: 'reply', reply })).toMatchObject({ tool: { badges: [{ index: 1, text: '1번째' }] }, writes: [[expect.stringContaining(':count'), ' 1']] });
  expect(await run({ kind: 'menu', item: 'reset' })).toMatchObject({ writes: [[expect.stringContaining(':count'), ' 0']] });
}));
