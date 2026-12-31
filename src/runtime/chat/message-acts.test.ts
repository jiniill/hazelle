import { describe, expect, it, vi } from 'vitest';
import { appendUserMessage, copyShown, importChat, startChat } from './chat-log';
import { deleteMessage, deleteMessages, duplicateChat, pickVersion, undeleteMessages } from './message-acts';
import { fold, shown } from '../../model/chat';
import { takeTurn } from './turn';
import { gatherTurn } from './turn-context';
import { chatFile, readChatFile } from '../export/chat-file';
import type { Session } from '../session';
import { answerable, inTurn, saying, speaking, stubRelay, testServer } from '../testing';

const server = testServer();

async function twoLines(session: Session) {
  await answerable(session);
  const { store } = session;
  const chat = crypto.randomUUID();
  await server.hold(store, chat);
  await startChat(store, chat, { title: null, character: null, models: {} }, null);
  stubRelay(inTurn([saying('one'), saying('after one'), saying('two'), saying('after two'), saying('three')]));
  const messages = (id: string = chat) => fold(store.children('entry', id));
  const story = (id: string = chat) => messages(id).map((message) => shown(message).text);
  const reply = () => messages()[1]!;
  await takeTurn(session, chat, { kind: 'send', text: 'hello' });
  await takeTurn(session, chat, { kind: 'send', text: 'a' });
  const regenerate = () => takeTurn(session, chat, { kind: 'regenerate', message: reply().id });
  await regenerate();
  await takeTurn(session, chat, { kind: 'send', text: 'b' });
  return { chat, messages, story, reply, regenerate };
}

it('switches to the previous line, rejects a retry of the removed version and undoes to the original selection', () => server.withSession(async (session) => {
  const { store } = session;
  const { chat, messages, story, reply } = await twoLines(session);
  const before = messages();
  const version = shown(reply()).id;
  const removed = deleteMessage(session, chat, reply());
  expect((await removed.saved).ok).toBe(true);
  expect(story()).toEqual(['hello', 'one', 'a', 'after one']);
  expect(reply().versions).toHaveLength(1);
  await store.projections.evaluate(chat);
  expect(gatherTurn(session, chat, { kind: 'retry', message: reply().id, version })).toBeNull();
  await removed.undo();
  expect(messages()).toEqual(before);
}));

it.each(['version', 'message'])('undoes a %s deletion and tells tools after the chat unloads', (kind) => server.withSession(async (session) => {
  const { store, scriptCommands } = session;
  const chat = crypto.randomUUID();
  const id = crypto.randomUUID();
  const lease = store.retainChat(chat);
  expect(await lease.ready).toBeNull();
  await startChat(store, chat, { title: null, character: null, models: {} }, null);
  await appendUserMessage(store, chat, { id, text: 'hello' });
  const messages = () => store.foldedChat(chat).messages;
  if (kind === 'version') await copyShown(store, chat, messages()[0]!);
  const before = messages();
  const deletion = deleteMessage(session, chat, before[0]!);
  expect((await deletion.saved).ok).toBe(true);
  lease.release();
  await expect.poll(() => store.scopeState(chat)).toBe('unloaded');
  const changed = vi.spyOn(scriptCommands, 'changed');
  expect((await deletion.undo()).ok).toBe(true);
  const event = kind === 'version' ? { kind: 'select', previous: id } : { kind: 'restore' };
  expect(changed).toHaveBeenCalledWith(chat, expect.objectContaining({ ...event, id, version: shown(before[0]!).id }));
  await expect.poll(() => store.scopeState(chat)).toBe('unloaded');
  await server.hold(store, chat);
  expect(messages()).toEqual(before);
}));

it('switches back only once the reply being written on the version shown has landed there', () => server.withSession(async (session) => {
  const { chat, story, reply } = await twoLines(session);
  const removed = deleteMessage(session, chat, reply());
  await removed.saved;
  const answer = speaking();
  stubRelay(inTurn([answer.response]));
  const turn = takeTurn(session, chat, { kind: 'send', text: 'c' });
  answer.say('after c');
  await expect.poll(() => session.talk.snapshot(chat)?.text).toBe('after c');
  const undone = removed.undo();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(story()).toEqual(['hello', 'one', 'a', 'after one', 'c']);
  answer.end();
  expect(await turn).toBeNull();
  expect((await undone).ok).toBe(true);
  expect(story()).toEqual(['hello', 'two', 'b', 'after two']);
  await pickVersion(session, chat, reply(), 0);
  expect(story()).toEqual(['hello', 'one', 'a', 'after one', 'c', 'after c']);
}));

it('copies and imports only the surviving versions and their continuations', () => server.withSession(async (session) => {
  const { store } = session;
  const { chat, messages, story, reply } = await twoLines(session);
  await deleteMessage(session, chat, reply()).saved;
  const written = await chatFile(session, chat);
  if (!written.ok) throw new Error(written.error);
  const read = readChatFile(JSON.parse(written.data));
  if (!read.ok) throw new Error(read.error);
  const imported = await importChat(session, read.file, null);
  if (!imported.ok) throw new Error(imported.error);
  const copy = await duplicateChat(session, chat, 'copy');
  if (!copy.ok) throw new Error(copy.error);
  for (const id of [imported.data.id, copy.data]) {
    await server.hold(store, id);
    expect(story(id)).toEqual(story());
    expect(messages(id)[1]!.versions).toHaveLength(1);
  }
}));

it('switches forward from the first version, deletes the last as a message, and regenerates from what remains', () => server.withSession(async (session) => {
  const { chat, story, reply, regenerate } = await twoLines(session);
  await pickVersion(session, chat, reply(), 0);
  await deleteMessage(session, chat, reply()).saved;
  expect(story()).toEqual(['hello', 'two', 'b', 'after two']);
  const last = deleteMessage(session, chat, reply());
  await last.saved;
  expect(story()).toEqual(['hello', 'b', 'after two']);
  await last.undo();
  await regenerate();
  expect(reply().versions.map(({ text }) => text)).toEqual(['two', 'three']);
  expect(reply().selected).toBe(1);
}));

it('deletes the entire line from a multi-version reply and restores it whole', () => server.withSession(async (session) => {
  const { chat, messages, story, reply } = await twoLines(session);
  const tail = messages().slice(1);
  await deleteMessages(session, chat, tail);
  expect(story()).toEqual(['hello']);
  await undeleteMessages(session, chat, tail);
  expect(story()).toEqual(['hello', 'two', 'b', 'after two']);
  expect(reply().versions).toHaveLength(2);
}));

describe('duplicateChat', () => {
  it("tells the chat's tools of a branch, with the ids the copies took", async () => {
    const { store } = await server.account();
    const source = crypto.randomUUID();
    await server.hold(store, source);
    await startChat(store, source, { title: null, character: null, models: {} }, null);
    const said = crypto.randomUUID();
    await appendUserMessage(store, source, { id: said, text: '안녕' });
    const branched = vi.fn();
    const copied = await duplicateChat({ store, scriptCommands: { branched } } as unknown as Session, source, '사본');
    if (!copied.ok) throw new Error(copied.error);
    expect(branched).toHaveBeenCalledWith(copied.data, { from: source, messages: { [said]: expect.any(String) }, versions: { [said]: expect.any(String) }, kind: 'copy', after: null });
  });
});
