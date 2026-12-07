import { shown, type Message } from '../../model/chat';
import { noteStep } from '../diagnostics/auto-diagnosis';
import type { Attached } from '../../model/illustration';
import type { Stored } from '../../model/kinds';
import type { ApiResult } from '../api';
import { removeIllustration, restoreIllustration } from '../tasks/illustrate';
import { branchedOf } from '../tools/hands/events';
import { carryChat, copyChat, copyShown, editMessage, removeMessage, removeMessages, restoreMessage, restoreMessages, restoreRaw, selectVersion, type Carrying, type Copy } from './chat-log';
import type { Session } from '../session';

// The user's own acts on a chat's messages, each told to the chat's tools once it is saved (Hazelle change and branch
// events). A script's writes, another device's and 다시 생성 (a reply event) tell nothing here.

type Acting = Pick<Session, 'store' | 'scriptCommands'>;

const told = <T>(saved: ApiResult<T>, tell: () => void): ApiResult<T> => {
  if (saved.ok) tell();
  return saved;
};

export const tellAt = ({ scriptCommands }: Acting, chat: string, message: string, change: Omit<Hazelle.Change, keyof Hazelle.At>) => {
  const at = scriptCommands.at(chat, message);
  if (at) scriptCommands.changed(chat, { ...at, ...change });
};

export async function editShown(session: Acting, chat: string, message: Message, text: string, translation: string | null, id?: string) {
  return told(await editMessage(session.store, chat, message, text, translation, id), () => tellAt(session, chat, message.id, { kind: 'edit', replaced: shown(message).id }));
}

export async function pickVersion(session: Acting, chat: string, message: Message, index: number) {
  return told(await selectVersion(session.store, chat, message.id, message.versions[index]!.id), () => tellAt(session, chat, message.id, { kind: 'select', previous: shown(message).id }));
}

// The version shown changes to the copy, so the tools are told of a switch.
export async function copyVersion(session: Acting, chat: string, message: Message) {
  return told(await copyShown(session.store, chat, message), () => tellAt(session, chat, message.id, { kind: 'select', previous: shown(message).id }));
}

// The message as it was: read before it goes.
export async function deleteMessage(session: Acting, chat: string, message: Message) {
  const at = session.scriptCommands.at(chat, message.id);
  return told(await removeMessage(session.store, chat, message.id), () => at && session.scriptCommands.changed(chat, { ...at, kind: 'delete' }));
}

export async function undeleteMessage(session: Acting, chat: string, message: Message) {
  return told(await restoreMessage(session.store, chat, message.id), () => tellAt(session, chat, message.id, { kind: 'restore' }));
}

// A message and every one after it, as one act. Each is told as its own delete, the last first, so every index told
// still stands when it is read.
export async function deleteMessages(session: Acting, chat: string, messages: Message[]) {
  const at = messages.map((message) => session.scriptCommands.at(chat, message.id)).reverse();
  return told(await removeMessages(session.store, chat, messages.map(({ id }) => id)), () => {
    for (const each of at) if (each) session.scriptCommands.changed(chat, { ...each, kind: 'delete' });
  });
}

export async function undeleteMessages(session: Acting, chat: string, messages: Message[]) {
  return told(await restoreMessages(session.store, chat, messages.map(({ id }) => id)), () => {
    for (const { id } of messages) tellAt(session, chat, id, { kind: 'restore' });
  });
}

// 다듬기 전으로 복원: the reply as its model wrote it, in a version of its own.
export async function unpolish(session: Acting, chat: string, message: Message) {
  return told(await restoreRaw(session.store, chat, message), () => tellAt(session, chat, message.id, { kind: 'unpolish', replaced: shown(message).id }));
}

// A picture of the chat's deleted, or brought back by 되돌리기; a tool's is told to that tool.
export async function dropPicture(session: Acting, picture: Stored<'illustration'>) {
  return told(await removeIllustration(session.store, picture.id), () => pictured(session, picture, true));
}

export async function undropPicture(session: Acting, picture: Stored<'illustration'>) {
  return told(await restoreIllustration(session.store, picture), () => pictured(session, picture, false));
}

const pictured = ({ scriptCommands }: Acting, { parent, value }: Stored<'illustration'>, removed: boolean) => {
  if ('tool' in value) scriptCommands.pictured(parent!, value satisfies Attached, removed);
};

// Every copy is a branch to the chat's tools: their data and badges come along, and the branch event names the copies.
// A chat carried on is a copy to them, of the messages it took.
function copied(session: Acting, made: Awaited<ReturnType<typeof copyChat>>): ApiResult<string> {
  if (!made.ok) return made;
  const { id, origin, messages, versions } = made.data;
  session.scriptCommands.branched(id, branchedOf(origin, messages, versions));
  return { ok: true, data: id };
}

const copies = async (session: Acting, chat: string, copy: Copy) => copied(session, await copyChat(session.store, chat, copy));

export const branchFrom = (session: Acting, chat: string, message: string) => copies(session, chat, { kind: 'branch', at: message });

export const duplicateChat = (session: Acting, chat: string, title: string) => copies(session, chat, { kind: 'duplicate', title });

// n: how many messages went with it.
export async function carryOn(session: Acting, chat: string, carrying: Carrying) {
  const made = await carryChat(session.store, chat, carrying);
  noteStep(`carry:${made.ok ? (carrying.tail ? 'tail' : 'bare') : made.error}`, made.ok ? Object.keys(made.data.messages).length : null);
  return copied(session, made);
}
