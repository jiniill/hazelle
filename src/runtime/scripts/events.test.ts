import { describe, expect, it } from 'vitest';
import type { ToolEvent } from '../../engine/script-api';
import { readTool } from '../../engine/import/tool';
import { fold, shown } from '../../model/chat';
import type { ToolUnit } from '../../model/tool';
import { toolVar } from '../../tool-api/manifest';
import { startChat } from '../chat/chat-log';
import { dropPicture, editShown, pickVersion, undropPicture } from '../chat/message-acts';
import { takeTurn } from '../chat/turn';
import { setModuleAlways } from '../library/modules';
import type { Session } from '../session';
import { RELAY_HEADER } from '../../contracts/http';
import { answerable, inTurn, png, saying, stubRelay, testServer } from '../testing';
import { importTool } from '../tools/store';
import { noOutcome, type Binding } from './binding';

const server = testServer();

async function toolChat(session: Session, name = 'notes') {
  await answerable(session);
  const parsed = readTool(new TextEncoder().encode(`//@api 1\n//@name ${name}\n//@author jin\n//@action redo 다시\n//@tool {"name":"roll","description":"Rolls a die."}`));
  if (!parsed.ok) throw new Error('fixture');
  const added = await importTool(session.store, session.files, parsed.tool);
  if (!added.ok) throw new Error(added.error);
  await setModuleAlways(session.store, added.data.id, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  return { chat, module: added.data.id, key: toolVar(parsed.tool.manifest, 'outfit'), messages: () => fold(session.store.children('entry', chat)) };
}

describe('an event about one message', () => {
  it('reads the story as it stood at that version and writes on it, through a swipe back and a late run', async () => {
    let key = '';
    const seen: { stood: string[]; outfit: string[] }[] = [];
    const binding: Binding<ToolUnit, ToolEvent> = { run: async (_chat, _unit, scope, event) => {
      if (event.kind === 'reply') return { ...noOutcome(), writes: [[key, `after ${scope.messages.at(-1)!.text}`]] };
      if (event.kind !== 'action') return noOutcome();
      seen.push({ stood: scope.messages.map(({ text }) => text), outfit: scope.messages.flatMap(({ after = [] }) => after.filter(([name]) => name === key).map(([, value]) => value)) });
      return { ...noOutcome(), writes: [[key, `pressed on ${scope.messages.at(-1)!.text}`]] };
    }, close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      key = f.key;
      const settled = (count: number) => expect.poll(() => f.messages().flatMap((message) => shown(message).after ?? []).length, { timeout: 5000 }).toBe(count);
      stubRelay(() => saying('one'));
      await takeTurn(session, f.chat, { kind: 'send', text: 'hello' });
      await settled(1);
      const reply = () => f.messages()[1]!;
      await session.scriptCommands.action(f.chat, f.module, 'redo', reply().id);
      stubRelay(() => saying('two'));
      await takeTurn(session, f.chat, { kind: 'regenerate', message: reply().id });
      await settled(1);
      // 2/2 starts from the turn before it, not from what 1/2's press wrote.
      await session.scriptCommands.action(f.chat, f.module, 'redo', reply().id);
      expect(seen[1]).toEqual({ stood: ['hello', 'two'], outfit: ['after two'] });
      // Back on 1/2, its own writes stand again.
      expect((await pickVersion(session, f.chat, reply(), 0)).ok).toBe(true);
      stubRelay(() => saying('three'));
      await takeTurn(session, f.chat, { kind: 'send', text: 'later' });
      await session.scriptCommands.action(f.chat, f.module, 'redo', reply().id);
      expect(seen[2]).toEqual({ stood: ['hello', 'one'], outfit: ['after one', 'pressed on one'] });
    }, binding);
  });
});

describe('the events of a turn', () => {
  it('read the chat as the turn holds it: a tool call and the reply being written see what requesting wrote', async () => {
    let key = '';
    const seen: { kind: string; writes: [string, string][]; last?: string; round?: number }[] = [];
    const binding: Binding<ToolUnit, ToolEvent> = { run: async (_chat, _unit, scope, event) => {
      if (event.kind === 'requesting') return { ...noOutcome(), writes: [[key, 'asked']] };
      if (event.kind === 'tool') seen.push({ kind: 'tool', writes: scope.pending ?? [], round: event.turn.round });
      if (event.kind === 'writing') seen.push({ kind: 'writing', writes: scope.messages.at(-1)!.before ?? [], last: scope.messages.at(-1)!.id });
      return { ...noOutcome(), ...(event.kind === 'tool' && { value: 'rolled' }) };
    }, close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      key = f.key;
      const calling = new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Rolling. ', tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'p1_roll', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`, { headers: { [RELAY_HEADER]: 'upstream' } });
      stubRelay(inTurn([calling, saying('Six.')]));
      expect(await takeTurn(session, f.chat, { kind: 'send', text: 'roll' })).toBeNull();
      const reply = shown(f.messages()[1]!).id;
      expect(seen.find(({ kind }) => kind === 'tool')).toEqual({ kind: 'tool', writes: [[key, 'asked']], round: 1 });
      expect(seen.find(({ kind }) => kind === 'writing')).toEqual({ kind: 'writing', writes: [[key, 'asked']], last: reply });
    }, binding);
  });
});

describe('what the events tell', () => {
  it('tells a turn its kind, who began it and where its reply and message will stand, and the reply its kind and cut', async () => {
    const heard: ToolEvent[] = [];
    const binding: Binding<ToolUnit, ToolEvent> = { run: async (_chat, _unit, _scope, event) => {
      if (['sending', 'prompt', 'requesting', 'replying', 'reply'].includes(event.kind)) heard.push(event);
      return noOutcome();
    }, close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      stubRelay(() => saying('one'));
      await takeTurn(session, f.chat, { kind: 'send', text: 'hello', by: 'plugin' });
      await expect.poll(() => heard.map(({ kind }) => kind)).toEqual(['sending', 'prompt', 'requesting', 'replying', 'reply']);
      const [said, reply] = f.messages().map(({ id }) => id);
      const turn = { kind: 'new', by: 'plugin', reply: { index: 1, id: reply, version: reply } };
      expect(heard[0]).toMatchObject({ turn: { ...turn, message: { index: 0, id: said, version: said } } });
      for (const each of heard.slice(1, 4)) expect(each).toMatchObject({ turn });
      expect(heard[4]).toEqual({ kind: 'reply', reply: { index: 1, id: reply, version: reply, kind: 'new', cut: null } });
      heard.length = 0;
      stubRelay(() => saying('two'));
      await takeTurn(session, f.chat, { kind: 'regenerate', message: reply! });
      await expect.poll(() => heard.map(({ kind }) => kind)).toEqual(['prompt', 'requesting', 'replying', 'reply']);
      const version = shown(f.messages()[1]!).id;
      expect(heard[0]).toMatchObject({ turn: { kind: 'regenerate', by: 'user', reply: { index: 1, id: reply, version } } });
      expect(heard[3]).toMatchObject({ reply: { kind: 'regenerate', version } });
    }, binding);
  });

  it('tells an edit the version it replaced and a switch the one shown before, and a picture deleted only to its tool', async () => {
    const heard: { module: string; change: Hazelle.Change }[] = [];
    const binding: Binding<ToolUnit, ToolEvent> = { run: async (_chat, unit, _scope, event) => {
      if (event.kind === 'change') heard.push({ module: unit.module, change: event.change });
      return noOutcome();
    }, close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      // Another plugin on the chat hears the user's acts on messages, and nothing of a picture not its own.
      await toolChat(session, 'other');
      stubRelay(() => saying('one'));
      await takeTurn(session, f.chat, { kind: 'send', text: 'hello' });
      const reply = f.messages()[1]!;
      const first = shown(reply).id;
      expect((await editShown(session, f.chat, reply, 'one, edited', null)).ok).toBe(true);
      const edited = shown(f.messages()[1]!).id;
      await expect.poll(() => heard.filter(({ module }) => module === f.module).map(({ change }) => change)).toEqual([{ index: 1, id: reply.id, version: edited, kind: 'edit', replaced: first }]);
      stubRelay(() => saying('two'));
      await takeTurn(session, f.chat, { kind: 'regenerate', message: reply.id });
      const two = shown(f.messages()[1]!).id;
      expect((await pickVersion(session, f.chat, f.messages()[1]!, 0)).ok).toBe(true);
      await expect.poll(() => heard.at(-1)?.change).toEqual({ index: 1, id: reply.id, version: edited, kind: 'select', previous: two });
      heard.length = 0;
      const saved = await session.files.save([png()]);
      if (!saved.ok) throw new Error(saved.error);
      const created = await session.store.create('illustration', { message: reply.id, version: edited, file: saved.data[0]!, type: 'image/png', size: 24, at: 0, paragraph: 0, width: 1, height: 1, tool: { module: f.module, name: 'notes' }, slot: 'face' }, { parent: f.chat });
      if (!created.ok) throw new Error(created.error);
      expect((await dropPicture(session, created.data)).ok).toBe(true);
      expect((await undropPicture(session, created.data)).ok).toBe(true);
      const picture = (removed: boolean) => ({ module: f.module, change: { index: 1, id: reply.id, version: edited, kind: 'picture', picture: { slot: 'face', removed } } });
      await expect.poll(() => heard).toEqual([picture(true), picture(false)]);
    }, binding);
  });
});
