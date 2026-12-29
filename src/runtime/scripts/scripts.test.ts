import { importModule, setModuleAlways } from '../library/modules';
import { importTool, toolBadges, toolChatData } from '../tools/store';
import { editShown } from '../chat/message-acts';
import { readTool } from '../../engine/import/tool';
import type { ToolUnit } from '../../model/tool';
import { toolVar } from '../../tool-api/manifest';
import { noOutcome, type Binding } from './binding';
import type { ScriptOutcome } from './lua/event';
import { gatherTurn, wouldSend } from '../chat/turn-context';
import type { LuaRunner } from './binding';
import { describe, expect, it, vi } from 'vitest';
import type { ToggleLine } from '../../model/prompt';
import { fetchApi } from '../api';
import { PLAIN_LUA, type Trigger } from '../../engine/import/types';
import { Lua } from '../../engine/lua/run';
import type { ModelResult, ToolEvent, ToolReach } from '../../engine/script-api';
import { bareModel } from '../../connectors/chat-completions';
import { setChatModel } from '../models/assignment';
import { addModel, removeModel } from '../models/connections';
import { setGrant, setModels, setModuleModel } from '../library/pack';
import { calls, fold, shown } from '../../model/chat';
import { Usage } from '../models/usage';
import { modelUsage } from '../../model/usage';
import { setToggleValues } from '../library/characters';
import { appendScripted, appendTranslation, appendUserMessage, removeChat, selectVersion, startChat, type Written } from '../chat/chat-log';
import { EvaluationFailed, EvaluationStuck } from '../evaluation/evaluation';
import { projectGreetings } from '../chat/greetings';

import { openSession, type Session } from '../session';
import { answerable, inTurn, saying, speaking, stubPage, stubRelay, testServer, upstream } from '../testing';
import { RELAY_HEADER } from '../../contracts/http';
import { blankCard } from '../../engine/import/card';
import { chatNow, evaluateChat } from '../chat/chat-context';
import { NOT_REHEARSED } from './preview';
import { SCRIPT_LOG_LIMITS } from './journal';
import { LIMITS } from '../../tool-api/limits';
import { triggersOf } from './selection';
import type { TurnContext } from '../chat/turn-context';
import { takeTurn } from '../chat/turn';

const server = testServer();

async function chatWith(session: Session, script: string | Trigger[], toggles: ToggleLine[] = []) {
  await answerable(session);
  const triggers: Trigger[] = typeof script === 'string' ? [{ kind: 'lua', ...PLAIN_LUA, id: 'trigger-0', name: 'main', code: script }] : script;
  const card = { ...blankCard('루나'), greetings: ['어서 와.'], description: 'turn {{getvar::turn}}', triggers, toggles };
  const character = await session.store.create('character', { card, folder: null, loreFolders: [] });
  if (!character.ok) throw new Error(character.error);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  const greeting = crypto.randomUUID();
  await startChat(session.store, chat, { title: null, character: character.data.id, models: {} }, projectGreetings(card.greetings, [greeting], 0));
  const messages = () => fold(session.store.children('entry', chat));
  const shownTexts = async () => (await evaluateChat(session, chat, session.store.get('chat', chat)!.value, messages())).texts;
  return { chat, messages, shownTexts };
}

describe('triggersOf', () => {
  it('leaves out a trigger turned off and a Lua one with no code', () => {
    const lua = (id: string, code: string, off?: true): Trigger => ({ kind: 'lua', ...PLAIN_LUA, id, name: id, code, ...(off && { off }) });
    expect(triggersOf([{ id: 'c', module: null, pack: { regex: [], triggers: [lua('a', 'x()'), lua('b', ' \n'), lua('c', 'y()', true)], toggles: [] } }]).map(({ id }) => id)).toEqual(['a']);
  });
});

describe("a turn with the bot's Lua", () => {
  it('runs input, start, the edit hooks and output in order, saving what each wrote where the story replays it', () =>
    server.withSession(async (session) => {
      const { chat, messages, shownTexts } = await chatWith(
        session,
        `function onInput(id) setChatVar(id, 'order', 'input') end
        listenEdit('editInput', function(id, value) return value .. ' [' .. getChatVar(id, 'order') .. ']' end)
        function onStart(id)
          setChatVar(id, 'turn', getChatLength(id) .. ':' .. getChat(id, -1).data)
          addChat(id, 'char', 'narration')
        end
        listenEdit('editOutput', function(id, value) return value .. ' (' .. getChatVar(id, 'turn') .. ')' end)
        listenEdit('edit' .. 'Request', function(id, value) value[#value + 1] = { role = 'system', content = 'from lua' } return value end)
        function onOutput(id)
          setState(id, 'seen', getChat(id, -1).data)
          setChat(id, -1, getChat(id, -1).data .. '!')
        end`,
      );
      const log = stubRelay(() => saying('왔구나 {{getvar::turn}}'));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => messages().length).toBe(4);

      const [, said, narration, reply] = messages();
      expect(shown(said!)).toMatchObject({ text: '안녕 [input]', before: [['order', 'input']] });
      expect(shown(narration!)).toMatchObject({ text: 'narration', staged: true });
      await expect.poll(() => shown(messages()[3]!).edited).toBe(true);
      expect(shown(messages()[3]!)).toMatchObject({ text: '왔구나 1:안녕 [input] (1:안녕 [input])!', staged: true, before: [['turn', '1:안녕 [input]']], after: [['__seen', '"왔구나 1:안녕 [input] (1:안녕 [input])"']] });
      expect(reply!.versions).toHaveLength(1);
      expect((await shownTexts()).at(-1)).toBe('왔구나 1:안녕 [input] (1:안녕 [input])!');
      expect(JSON.stringify(log[0]!.sent.body)).toContain('turn 1:안녕 [input]');
      expect(JSON.stringify(log[0]!.sent.body)).toContain('narration');
      expect((JSON.parse(log[0]!.sent.body!) as { messages: unknown[] }).messages.at(-1)).toEqual({ role: 'system', content: 'from lua' });
      const prompt = session.log.entry(chat, shown(reply!).receipt!.id)!.prompt!;
      expect(prompt.parts).toHaveLength(prompt.messages.length);
      expect(prompt.parts.at(-1)).toMatchObject({ from: { kind: 'script' } });
    }));

  it("hands editOutput the number the reply takes, the greeting's being -1, again when it is made anew", () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `listenEdit('editOutput', function(id, value, meta) return value .. '#' .. meta.index end)`);
      stubRelay(inTurn([saying('a'), saying('b')]));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      expect(shown(messages()[2]!).text).toBe('a#1');
      expect(await takeTurn(session, chat, { kind: 'regenerate', message: messages()[2]!.id })).toBeNull();
      expect(shown(messages()[2]!).text).toBe('b#1');
    }));

  it("hands editRequest each chat message's id as its memo, and sends the model none", () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(
        session,
        `listenEdit('editRequest', function(id, value)
          local seen = {}
          for _, message in ipairs(value) do seen[#seen + 1] = message.role .. '=' .. (message.memo or '-') end
          value[#value + 1] = { role = 'system', content = table.concat(seen, ' '), memo = 'kept?' }
          return value
        end)`,
      );
      const log = stubRelay(() => saying('응'));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => log.length).toBe(1);
      const sent = (JSON.parse(log[0]!.sent.body!) as { messages: Record<string, unknown>[] }).messages;
      expect(sent.at(-1)!.content).toMatch(new RegExp(`^((system|assistant)=- )+assistant=- user=${messages()[1]!.id}$`));
      expect(sent.every((message) => !('memo' in message))).toBe(true);
    }));

  it("sends what onStart wrote to the chat's own lorebook with this turn, and keeps it under the chat", () =>
    server.withSession(async (session) => {
      const { chat } = await chatWith(session, `function onStart(id) upsertLocalLoreBook(id, 'Gate', 'the gate is shut', { alwaysActive = true }) end`);
      const log = stubRelay(() => saying('응'));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => log.length).toBe(1);
      expect(JSON.stringify(log[0]!.sent.body)).toContain('the gate is shut');
      expect(session.store.children('lore', chat).map(({ value }) => [value.name, value.content, value.constant])).toEqual([['Gate', 'the gate is shut', true]]);
    }));

  it('ends the turn before any request on stopChat, keeping the message and what was written', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `function onStart(id) setChatVar(id, 'handled', getChat(id, -1).data) stopChat(id) end`);
      const log = stubRelay(() => saying('never'));
      // The save is told where it is made: this turn ends inside its preparing, and its text must not go back to the composer.
      const said = vi.fn();
      expect(await takeTurn(session, chat, { kind: 'send', text: '/roll' }, null, {}, said)).toBeNull();
      expect(said).toHaveBeenCalledOnce();
      expect(log).toHaveLength(0);
      expect(shown(messages()[1]!)).toMatchObject({ text: '/roll', after: [['handled', '/roll']] });
      expect(session.scriptInteractions.snapshot().notes).toEqual([]);
    }));

  it('ends the turn on a stopChat from onInput, running nothing after it, keeping the message with what was written and saying so', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(
        session,
        `function onInput(id) setChatVar(id, 'seen', '1') stopChat(id) end
        listenEdit('editInput', function(id, value) return value .. ' edited' end)
        function onStart(id) setChatVar(id, 'started', '1') end`,
      );
      const log = stubRelay(() => saying('never'));
      expect(await takeTurn(session, chat, { kind: 'send', text: '/roll' })).toBeNull();
      expect(log).toHaveLength(0);
      expect(messages()).toHaveLength(2);
      expect(shown(messages()[1]!)).toMatchObject({ text: '/roll', before: [['seen', '1']] });
      expect(shown(messages()[1]!).after).toBeUndefined();
      expect(session.scriptInteractions.snapshot().notes).toMatchObject([{ chat, kind: 'input-stop' }]);
    }));

  it.each(['trashed', 'switched to another model'])('checks the chat again if it was %s while the script waited for permission', (change) =>
    server.withSession(async (session) => {
      const { chat } = await chatWith(session, `onOutput = async(function(id) LLM(id, { { role = 'user', content = 'sum' } }) end)`);
      const log = stubRelay(inTurn([saying('reply'), saying('summary')]));
      const ended = vi.spyOn(session.scriptTurns, 'ended');
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      const questions = () => session.scriptInteractions.snapshot().questions;
      await expect.poll(questions).toMatchObject([{ chat, question: { kind: 'model' } }]);
      const question = questions()[0]!;
      expect(log).toHaveLength(1);
      if (change === 'trashed') {
        expect((await removeChat(session.store, chat)).ok).toBe(true);
      } else {
        const connection = session.store.list('connection')[0]!.id;
        const next = await addModel(session.store, connection, { ...bareModel('next'), name: 'Next' });
        if (!next.ok) throw new Error(next.error);
        expect((await setChatModel(session.store, chat, { connection, model: next.data })).ok).toBe(true);
      }
      session.scriptInteractions.answer(question.id, 'yes');
      expect(ended).toHaveBeenCalledOnce();
      await ended.mock.results[0]!.value;
      expect(log.map(({ sent }) => (JSON.parse(sent.body!) as { model: string }).model)).toEqual(change === 'trashed' ? ['m'] : ['m', 'next']);
    }));

  it("asks before the bot's first model call, keeps the answer on the character, counts the call in the chat's usage, and ends it on the server", () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `onOutput = async(function(id) setChatVar(id, 'made', LLM(id, { { role = 'user', content = 'sum' } }).result) end)`);
      const character = session.store.get('chat', chat)!.value.character!;
      const log = stubRelay(inTurn([saying('reply'), saying('summary')]));
      const served = globalThis.fetch;
      const calls: string[] = [];
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
        if (url.startsWith('/api/streams/') && init?.method === 'POST') calls.push(url);
        return served(url, init);
      });
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => session.scriptInteractions.snapshot().questions).toMatchObject([{ chat, question: { kind: 'model' } }]);
      expect(log).toHaveLength(1);
      session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
      await expect.poll(() => shown(messages()[2]!).after).toEqual([['made', 'summary']]);
      expect(session.store.get('character', character)!.value.botModels).toBe(true);
      expect((JSON.parse(log[1]!.sent.body!) as { messages: unknown }).messages).toEqual([{ role: 'user', content: 'sum' }]);
      expect(shown(messages()[2]!).calls).toMatchObject([{ receipt: { state: 'done', model: 'm' } }]);
      const ledger = await session.usage.read(new AbortController().signal);
      expect(ledger.ok && modelUsage(ledger.data, shown(messages()[2]!).receipt!.connection, 'm').calls).toBe(2);
      expect(calls).toHaveLength(2);
      await vi.waitFor(async () => expect((await fetchApi(calls[1]!.slice('/api/'.length))).status).toBe(404));
    }));

  it("asks once per character before a script rewrites the card's background, and keeps the answer on the character", () =>
    server.withSession(async (session) => {
      const { chat } = await chatWith(session, `onButtonClick = async(function(id, data) setBackgroundEmbedding(id, data) end)`);
      const character = session.store.get('chat', chat)!.value.character!;
      const pressing = session.scriptCommands.press(chat, { data: '<style>.a{}</style>' }).answered;
      await expect.poll(() => session.scriptInteractions.snapshot().questions).toMatchObject([{ chat, question: { kind: 'card' } }]);
      session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
      await pressing;
      expect(session.store.get('character', character)!.value).toMatchObject({ cardWrites: true, card: { background: '<style>.a{}</style>' } });
      await session.scriptCommands.press(chat, { data: '<style>.b{}</style>' }).answered;
      expect(session.scriptInteractions.snapshot().questions).toEqual([]);
      expect(session.store.get('character', character)!.value.card.background).toBe('<style>.b{}</style>');
    }));

  it("tells the chat when its bot's model calls come too often, the call past the minute's limit made nowhere", () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `onOutput = async(function(id)
        local made
        for i = 1, ${LIMITS.modelCallsAMinute.value + 1} do made = LLM(id, { { role = 'user', content = 'sum' } }).result end
        setChatVar(id, 'made', made)
      end)`);
      const log = stubRelay(() => saying('reply'));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => session.scriptInteractions.snapshot().questions).toHaveLength(1);
      session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
      await expect.poll(() => shown(messages()[2]!).after).toEqual([['made', 'Error: too many model calls in a minute']]);
      expect(log).toHaveLength(1 + LIMITS.modelCallsAMinute.value);
      expect(session.scriptInteractions.snapshot().notes).toMatchObject([{ chat, kind: 'flood' }]);
    }));

  it("answers a button with the script's function and keeps its writes after the last message", () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `function open(id) setChatVar(id, 'door', 'open') alertNormal(id, 'opened') end`);
      expect(await session.scriptCommands.press(chat, { trigger: 'open', id: '' }).answered).toBe(true);
      expect(await session.scriptCommands.press(chat, { trigger: 'missing', id: '' }).answered).toBe(false);
      expect(messages()[0]!.after).toEqual([['door', 'open']]);
      expect(session.scriptInteractions.snapshot().notes).toMatchObject([{ chat, kind: 'said', tone: 'normal', text: 'opened' }]);
    }));

  it("tells words said in answer to a press from words a reply's script says of itself", () =>
    server.withSession(async (session) => {
      const { chat } = await chatWith(session, `function open(id) alertNormal(id, 'opened') end
onOutput = function(id) alertNormal(id, 'replied') end`);
      stubRelay(inTurn([saying('reply')]));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => session.scriptInteractions.snapshot().notes).toMatchObject([{ kind: 'said', text: 'replied', pressed: false }]);
      await session.scriptCommands.press(chat, { trigger: 'open', id: '' }).answered;
      expect(session.scriptInteractions.snapshot().notes[1]).toMatchObject({ kind: 'said', text: 'opened', pressed: true });
    }));

  it('says a press waits behind a run calling a model, and joins the same button pressed again before it begins', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `slow = async(function(id) LLM(id, { { role = 'user', content = 'sum' } }) end)
        function count(id) setChatVar(id, 'n', tostring((tonumber(getChatVar(id, 'n')) or 0) + 1)) end`);
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const reply = saying('summary');
      stubRelay(() => new Response(new ReadableStream({ async start(body) { await held; body.enqueue(new Uint8Array(await reply.arrayBuffer())); body.close(); } }), { headers: reply.headers }));
      const slow = session.scriptCommands.press(chat, { trigger: 'slow', id: '' });
      expect(slow.waits).toBe(false);
      await expect.poll(() => session.scriptInteractions.snapshot().questions).toHaveLength(1);
      session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
      const first = session.scriptCommands.press(chat, { trigger: 'count', id: '' });
      const again = session.scriptCommands.press(chat, { trigger: 'count', id: '' });
      expect([first.waits, again.waits, again.answered === first.answered]).toEqual([true, true, true]);
      release();
      expect(await first.answered).toBe(true);
      expect(messages()[0]!.after).toEqual([['n', '1']]);
    }));

  it('keeps replayed CBS writes on Lua-edited versions after worker-side snapshot preparation', () =>
    server.withSession(async (session) => {
      const { chat, messages, shownTexts } = await chatWith(session, `function edit(id) setChat(id, 0, getChat(id, 0).data .. '!') end`);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: '{{setvar::hp::7}}health {{getvar::hp}}' });
      expect(await session.scriptCommands.press(chat, { trigger: 'edit', id: '' }).answered).toBe(true);
      expect(shown(messages()[1]!)).toMatchObject({ text: 'health 7!', staged: true, before: [['hp', '7']] });
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'still {{getvar::hp}}' });
      expect((await shownTexts()).slice(-2)).toEqual(['health 7!', 'still 7']);
    }));

  it("tells a script's cbs() that ran away as the runaway note, not as its error", () =>
    server.withSession(async (session) => {
      const doubling = "'{{settempvar::x::abcdefghijklmnop}}' .. string.rep('{{settempvar::x::{{gettempvar::x}}{{gettempvar::x}}}}', 22)";
      const { chat } = await chatWith(session, `function grow(id) cbs(${doubling}) end`);
      expect(await session.scriptCommands.press(chat, { trigger: 'grow', id: '' }).answered).toBe(true);
      expect(session.scriptInteractions.snapshot().notes).toMatchObject([{ chat, kind: 'runaway' }]);
    }));

  it('tells a display that did not end as the stuck note, not as an error', () =>
    server.withSession(async (session) => {
      session.scriptJournal.report('c', new EvaluationStuck('Evaluation worker stuck', true));
      expect(session.scriptInteractions.snapshot().notes).toMatchObject([{ chat: 'c', kind: 'stuck' }]);
    }));

  it('answers a button with the block trigger of its name, whose texts are CBS over what it wrote', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, [
        { kind: 'blocks', id: 'trigger-0', name: 'open', on: 'manual', conditions: [], effects: [
          { kind: 'set', operator: 'set', name: 'door', value: { kind: 'text', text: 'open' } },
          { kind: 'add', role: 'char', value: { kind: 'text', text: 'The door is {{getvar::door}} at {{lastmessageid}}.' } },
        ] },
      ]);
      expect(await session.scriptCommands.press(chat, { trigger: 'open', id: '' }).answered).toBe(true);
      expect(await session.scriptCommands.press(chat, { trigger: 'missing', id: '' }).answered).toBe(false);
      expect(messages()[0]!.after).toEqual([['door', 'open']]);
      expect(messages()[1]).toMatchObject({ role: 'assistant' });
      expect(shown(messages()[1]!)).toMatchObject({ text: 'The door is open at -1.', staged: true });
    }));
});

describe("a request the bot's Lua rewrote", () => {
  it('is reported, not lost, when the worker fails to count it', () =>
    server.withSession(async (session) => {
      const { chat } = await chatWith(session, `listenEdit('editRequest', function(id, value) value[#value + 1] = { role = 'system', content = 'from lua' } return value end)`);
      stubRelay(() => saying('왔구나'));
      vi.spyOn(session.store.evaluation, 'rewrite').mockRejectedValueOnce(new EvaluationFailed('crashed'));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toMatchObject({ kind: 'unsent', failure: { ok: false, error: 'evaluation-unavailable' } });
    }));
});

describe("the bot scripts' machine", () => {
  it('is ended when its session closes, one still being made then too', async () => {
    vi.stubGlobal('window', new EventTarget());
    stubPage('hidden');
    const { accountId, vaultKey } = await server.account();
    let made!: (runner: LuaRunner) => void;
    const lua = vi.fn(() => new Promise<LuaRunner>((resolve) => (made = resolve)));
    const opened = await openSession(accountId, vaultKey, 'jin', new AbortController().signal, undefined, undefined, { lua });
    if (!opened.ok) throw new Error(opened.error);
    const { chat } = await chatWith(opened.data, `function open(id) end`);
    const pressed = opened.data.scriptCommands.press(chat, { trigger: 'open', id: '' }).answered;
    await vi.waitFor(() => expect(lua).toHaveBeenCalledOnce());
    opened.data.close();
    const close = vi.fn();
    made({ run: () => Promise.reject(new Error('closed')), installDisplay: () => Promise.reject(new Error('closed')), forgetDisplay() {}, display: () => Promise.reject(new Error('closed')), check: () => Promise.reject(new Error('closed')), close });
    await pressed;
    expect(close).toHaveBeenCalledOnce();
  });
});

// Lua's editDisplay stretches as the engine runs them, each held at the gate hold() set until that is let go, so the
// display shown before a pass lands can be read.
function luaDisplays() {
  const run = Lua.prototype.display;
  const display = vi.spyOn(Lua.prototype, 'display');
  const hold = () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    display.mockImplementation(async function (this: Lua, ...args) {
      await held;
      return run.apply(this, args);
    });
    return release;
  };
  return { display, hold };
}

describe("the display with the bot's Lua", () => {
  it.each(['before', 'during'])('shows a saved reply when the evaluation worker dies %s the editDisplay patch', (when) =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, "listenEdit('editDisplay', function(id, value) return value .. ' [lua]' end)");
      const sent = stubRelay(() => saying('왔구나'));
      await takeTurn(session, chat, { kind: 'send', text: '안녕' });
      const lua = luaDisplays();
      const release = lua.hold();
      const opening = { chat: session.store.get('chat', chat)!.value, messages: messages() };
      const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
      const leave = screen.subscribe(() => {});
      try {
        await vi.waitFor(() => expect(lua.display).toHaveBeenCalled());
        expect(screen.snapshot().display.texts.at(-1)).toBe('');
        // A restart for another job takes this screen's display and history with it.
        if (when === 'before') session.store.evaluation.forget({ asker: 'screen', chat });
        else vi.spyOn(session.store.evaluation, 'patch').mockRejectedValueOnce(new EvaluationFailed('worker crashed'));
        release();
        await expect.poll(() => screen.snapshot().display).toMatchObject({ texts: ['어서 와. [lua]', '안녕 [lua]', '왔구나 [lua]'], pass: false });
        expect(sent).toHaveLength(1);
      } finally {
        release();
        leave();
        lua.display.mockRestore();
      }
    }));

  it('reports a second failed display patch without continually re-running the script', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, "listenEdit('editDisplay', function(id, value) return value end)");
      const failed = new EvaluationFailed('worker crashed');
      const patch = vi.spyOn(session.store.evaluation, 'patch').mockRejectedValueOnce(failed).mockRejectedValueOnce(failed);
      const leave = shownOn(session, chat, messages());
      try {
        await expect.poll(() => session.scriptInteractions.snapshot().notes).toContainEqual(expect.objectContaining({ kind: 'failed', message: failed.message }));
        expect(patch).toHaveBeenCalledTimes(2);
      } finally { leave(); }
    }));

  it('shows each message after its editDisplay pass, with the state as of it, and again when the state changes', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(
        session,
        `listenEdit('editDisplay', function(id, value, meta) return value .. ' <' .. meta.index .. ':' .. getChatVar(id, 'hp') .. '>' end)
        function hit(id) setChatVar(id, 'hp', '9') end`,
      );
      stubRelay(() => saying('왔구나'));
      await takeTurn(session, chat, { kind: 'send', text: '안녕' });
      const lua = luaDisplays();
      const release = lua.hold();
      const opening = { chat: session.store.get('chat', chat)!.value, messages: messages() };
      const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
      const leave = screen.subscribe(() => {});
      screen.setInputs(opening, { width: 1200, height: 800 });
      expect(screen.snapshot().pending).toBe(true);
      await vi.waitFor(() => expect(screen.snapshot().display.texts).toEqual(['', '', '']));
      release();
      await expect.poll(() => screen.snapshot().display.texts).toEqual(['어서 와. <-1:null>', '안녕 <0:null>', '왔구나 <1:null>']);
      await session.scriptCommands.press(chat, { trigger: 'hit', id: '' }).answered;
      await expect.poll(() => screen.snapshot().display.texts).toEqual(['어서 와. <-1:9>', '안녕 <0:null>', '왔구나 <1:9>']);
      lua.display.mockRestore();
      leave();
    }));

  it('passes a translation of the source through editDisplay as its message is passed, keeping nothing that pass wrote, and leaves one of the displayed text as it is', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(
        session,
        `listenEdit('editDisplay', function(id, value, meta)
          if meta.index == 1 then setChatVar(id, 'seen', value) end
          return value .. ' <' .. meta.index .. '>'
        end)`,
      );
      stubRelay(() => saying('Welcome'));
      await takeTurn(session, chat, { kind: 'send', text: '안녕' });
      const reply = shown(messages()[2]!).id;
      await appendTranslation(session.store, chat, reply, { text: '왔구나', receipt: null, at: 1, of: 'source' }, crypto.randomUUID());
      const opening = { chat: session.store.get('chat', chat)!.value, messages: messages() };
      const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
      const leave = screen.subscribe(() => {});
      screen.setInputs(opening, { width: 1200, height: 800 });
      await expect.poll(() => [screen.snapshot().display.texts, screen.snapshot().display.translated]).toEqual([['어서 와. <-1>', '안녕 <0>', 'Welcome <1>'], [null, null, { text: '왔구나 <1>', boxes: [] }]]);
      // The chat keeps what the last message's own pass wrote, not its translation's.
      await vi.waitFor(() => expect(messages()[2]!.after).toEqual([['seen', 'Welcome']]));
      await appendTranslation(session.store, chat, reply, { text: '왔구나 <b>', receipt: null, at: 2 }, crypto.randomUUID());
      await expect.poll(() => screen.snapshot().display.translated[2]).toEqual({ text: '왔구나 <b>', boxes: [] });
      leave();
    }));

  it('keeps what the present rows\' editDisplay wrote, for the same message\'s CBS and the presses after it', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(
        session,
        `listenEdit('editDisplay', function(id, value)
          if getChatVar(id, 'setup') == 'null' then setChatVar(id, 'setup', '0') end
          return value .. ' <{{getvar::setup}}>'
        end)
        function pick(id) setChatVar(id, 'setup', getChatVar(id, 'setup') .. '1') end`,
      );
      const opening = { chat: session.store.get('chat', chat)!.value, messages: messages() };
      const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
      const leave = screen.subscribe(() => {});
      screen.setInputs(opening, { width: 1200, height: 800 });
      await expect.poll(() => screen.snapshot().display.texts).toEqual(['어서 와. <0>']);
      expect(messages()[0]!.after).toEqual([['setup', '0']]);
      await session.scriptCommands.press(chat, { trigger: 'pick', id: '' }).answered;
      await expect.poll(() => screen.snapshot().display.texts).toEqual(['어서 와. <01>']);
      expect(messages()[0]!.after).toEqual([['setup', '0'], ['setup', '01']]);
      leave();
    }));

  it('reads in a message\'s own CBS what its editDisplay wrote, kept or not', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `listenEdit('editDisplay', function(id, value, meta)
        if meta.index == 0 then setChatVar(id, 'mark', 'x') end
        return value .. ' <{{getvar::mark}}>'
      end)`);
      stubRelay(() => saying('왔구나'));
      await takeTurn(session, chat, { kind: 'send', text: '안녕' });
      const opening = { chat: session.store.get('chat', chat)!.value, messages: messages() };
      const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
      const leave = screen.subscribe(() => {});
      screen.setInputs(opening, { width: 1200, height: 800 });
      await expect.poll(() => screen.snapshot().display.texts).toEqual(['어서 와. <null>', '안녕 <x>', '왔구나 <null>']);
      expect(messages().some((message) => message.after)).toBe(false);
      leave();
    }));

  it('stops keeping the writes of a listener that writes anew on every pass', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `listenEdit('editDisplay', function(id, value)
        setChatVar(id, 'n', tostring((tonumber(getChatVar(id, 'n')) or 0) + 1))
        return value .. ' <{{getvar::n}}>'
      end)`);
      const lua = luaDisplays();
      const opening = { chat: session.store.get('chat', chat)!.value, messages: messages() };
      const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
      const leave = screen.subscribe(() => {});
      screen.setInputs(opening, { width: 1200, height: 800 });
      await expect.poll(() => lua.display.mock.calls.length).toBe(4);
      await expect.poll(() => screen.snapshot().pending).toBeUndefined();
      // The fourth pass's write is read by its own message and kept by no one.
      expect(screen.snapshot().display.texts).toEqual(['어서 와. <4>']);
      expect(messages()[0]!.after).toEqual([['n', '1'], ['n', '2'], ['n', '3']]);
      lua.display.mockRestore();
      leave();
    }));

  it('shows a screen that takes a chat over from another in one commit', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, '');
      const opening = { chat: session.store.get('chat', chat)!.value, messages: messages() };
      const screenOf = () => session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
      const old = screenOf();
      const leaveOld = old.subscribe(() => {});
      old.setInputs(opening, { width: 1200, height: 800 });
      await vi.waitFor(() => expect(old.snapshot().pending).toBeUndefined());
      // React's order when a chat's page is mounted again: the new one's layout effect, the old one's cleanup, then
      // the new one's subscription.
      const next = screenOf();
      next.setInputs(opening, { width: 390, height: 780 });
      leaveOld();
      const leave = next.subscribe(() => {});
      await vi.waitFor(() => expect(next.snapshot().pending).toBeUndefined());
      expect(next.snapshot().display.texts).toEqual(old.snapshot().display.texts);
      leave();
    }));

  it('passes a message again when a toggle its listener reads changes', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `listenEdit('editDisplay', function(id, value) return value .. ' <' .. getGlobalVar(id, 'toggle_hard') .. '>' end)`, [{ key: 'hard', label: '어렵게', kind: 'check', default: '0' }]);
      const opening = { chat: session.store.get('chat', chat)!.value, messages: messages() };
      const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
      const leave = screen.subscribe(() => {});
      screen.setInputs(opening, { width: 1200, height: 800 });
      await expect.poll(() => screen.snapshot().display.texts).toEqual(['어서 와. <0>']);
      await setToggleValues(session.store, opening.chat.character, { hard: '1' });
      await expect.poll(() => screen.snapshot().display.texts).toEqual(['어서 와. <1>']);
      leave();
    }));

  it('passes again, after reloadDisplay, the messages of a stretch that was running when it was asked', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `listenEdit('editDisplay', function(id, value) return value end)\nfunction again(id) reloadDisplay(id) end`);
      for (let said = 0; said < 9; said++) await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: '안녕' });
      const run = Lua.prototype.display;
      const passed: number[][] = [];
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      // The second stretch, of the two oldest messages, is held until reloadDisplay has been asked, and long enough
      // that the stretch after it is a short one of the newest.
      const display = vi.spyOn(Lua.prototype, 'display').mockImplementation(async function (this: Lua, owner, generation, size) {
        const shown = await run.call(this, owner, generation, size);
        if (passed.push(Array.from({ length: shown.texts.length }, (_, at) => shown.from + at - 1)) === 2) await held;
        return shown;
      });
      const opening = { chat: session.store.get('chat', chat)!.value, messages: messages() };
      const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
      // As a chat screen does (useChatDisplay): a refresh while the first pass runs would make a second.
      screen.setInputs(opening, { width: 1200, height: 800 });
      const leave = screen.subscribe(() => {});
      await vi.waitFor(() => expect(passed).toEqual([[1, 2, 3, 4, 5, 6, 7, 8], [-1, 0]]));
      await session.scriptCommands.press(chat, { trigger: 'again', id: '' }).answered;
      await new Promise((resolve) => setTimeout(resolve, 200));
      release();
      await vi.waitFor(() => expect(passed.slice(2).flat()).toContain(-1));
      display.mockRestore();
      leave();
    }));

  it('passes a chat again for a window that changed only when its display read the window\'s size', () =>
    server.withSession(async (session) => {
      await answerable(session);
      const open = async (greeting: string) => {
        const card = { ...blankCard('루나'), greetings: [greeting] };
        const character = await session.store.create('character', { card, folder: null, loreFolders: [] });
        if (!character.ok) throw new Error(character.error);
        const chat = crypto.randomUUID();
        await server.hold(session.store, chat);
        await startChat(session.store, chat, { title: null, character: character.data.id, models: {} }, projectGreetings(card.greetings, [crypto.randomUUID()], 0));
        const opening = { chat: session.store.get('chat', chat)!.value, messages: fold(session.store.children('entry', chat)) };
        const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
        const leave = screen.subscribe(() => {});
        // The size comes after the first pass has begun without one, as a page's does.
        screen.setInputs(opening, { width: 1200, height: 800 });
        return { texts: () => screen.snapshot().display.texts, resize: () => screen.setInputs(opening, { width: 1200, height: 744 }), leave };
      };
      const plain = await open('어서 와.');
      await expect.poll(plain.texts).toEqual(['어서 와.']);
      const sized = await open('{{screenwidth}}x{{screenheight}}');
      await expect.poll(sized.texts).toEqual(['1200x800']);
      const passes = vi.spyOn(session.store.evaluation, 'display');
      plain.resize();
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(passes).not.toHaveBeenCalled();
      sized.resize();
      await expect.poll(sized.texts).toEqual(['1200x744']);
      plain.leave();
      sized.leave();
    }));

  it('leaves it to the engine whether a script listens: one that only names the hook is passed once, one registered under a computed name is passed', () =>
    server.withSession(async (session) => {
      const open = async (script: string | Trigger[]) => {
        const { chat, messages } = await chatWith(session, script);
        const opening = { chat: session.store.get('chat', chat)!.value, messages: messages() };
        const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
        screen.setInputs(opening, { width: 1200, height: 800 });
        const leave = screen.subscribe(() => {});
        return { texts: () => screen.snapshot().display.texts, again: () => screen.refresh(), leave };
      };
      const { display, hold } = luaDisplays();
      let release = hold();
      const named = await open(`-- editDisplay\nfunction onStart(id) end`);
      await vi.waitFor(() => expect(named.texts()).toEqual(['']));
      release();
      await expect.poll(named.texts).toEqual(['어서 와.']);
      named.again();
      expect(named.texts()).toEqual(['어서 와.']);
      expect(display).toHaveBeenCalledOnce();
      named.leave();

      release = hold();
      const computed = await open(`listenEdit('edit' .. 'Display', function(id, value) return value .. '!' end)`);
      await vi.waitFor(() => expect(computed.texts()).toEqual(['어서 와.']));
      release();
      await expect.poll(computed.texts).toEqual(['어서 와.!']);
      computed.leave();

      display.mockClear();
      const mixed = await open([
        { kind: 'lua', ...PLAIN_LUA, id: 'trigger-0', name: 'named', code: `-- editDisplay\nfunction onInput(id) end` },
        { kind: 'lua', ...PLAIN_LUA, id: 'trigger-1', name: 'listening', code: `listenEdit('editDisplay', function(id, value) return value .. '?' end)` },
      ]);
      await expect.poll(mixed.texts).toEqual(['어서 와.?']);
      mixed.again();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(display).toHaveBeenCalledOnce();
      mixed.leave();
      display.mockRestore();
    }));
});


// The forecast's tool slots; a chat whose memory no tool holds reads no scope for them.
const cachedTools = (session: Session, chat: string) => session.scriptTurns.cachedPrompt(chat, { scope: { messages: [] } as unknown as TurnContext['scope'], memory: null }).tools;

// A screen of the chat as it stands, whose display pass hands the chat's tools a showing. Answers its leaving.
function shownOn(session: Session, chat: string, messages: ReturnType<typeof fold>) {
  const opening = { chat: session.store.get('chat', chat)!.value, messages };
  const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
  const leave = screen.subscribe(() => {});
  screen.setInputs(opening, { width: 1200, height: 800 });
  return leave;
}

async function notesTool(session: Session) {
  const parsed = readTool(new TextEncoder().encode('//@api 1\n//@name notes\n//@author jin\n//@display-name 메모\n//@uses model\n//@menu now 지금 정리\n//@action redo 다시 정리\n//@composer 메모\n//@input tidy 다듬기'));
  if (!parsed.ok) throw new Error('fixture');
  const added = await importTool(session.store, session.files, parsed.tool);
  if (!added.ok) throw new Error(added.error);
  await setModuleAlways(session.store, added.data.id, true);
  return { parsed, added };
}

// A tool that rewrites request bodies (//@uses body), with the user's answer where one is given.
async function bodyTool(session: Session, name: string, allowed?: boolean) {
  const parsed = readTool(new TextEncoder().encode(`//@api 1\n//@name ${name}\n//@author jin\n//@uses body`));
  if (!parsed.ok) throw new Error('fixture');
  const added = await importTool(session.store, session.files, parsed.tool);
  if (!added.ok) throw new Error(added.error);
  await setModuleAlways(session.store, added.data.id, true);
  if (allowed !== undefined) await setGrant(session.store, added.data.id, 'body', allowed);
  return added.data.id;
}

async function toolChat(session: Session) {
  await answerable(session);
  const { parsed, added } = await notesTool(session);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  return { chat, module: added.data.id, variable: toolVar(parsed.tool.manifest, 'summary'), messages: () => fold(session.store.children('entry', chat)) };
}

async function diceChat(session: Session) {
  await answerable(session);
  const parsed = readTool(new TextEncoder().encode('//@api 1\n//@name dice\n//@author jin\n//@tool {"name":"roll","description":"Rolls a die."}'));
  if (!parsed.ok) throw new Error('fixture');
  const added = await importTool(session.store, session.files, parsed.tool);
  if (!added.ok) throw new Error(added.error);
  await setModuleAlways(session.store, added.data.id, true);
  const chat = crypto.randomUUID();
  await server.hold(session.store, chat);
  await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
  return { chat, module: added.data.id, variable: toolVar(parsed.tool.manifest, 'last'), messages: () => fold(session.store.children('entry', chat)) };
}
const calling = (text: string, args: string) =>
  new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text, tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'p1_roll', arguments: args } }] }, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`, { headers: { [RELAY_HEADER]: 'upstream' } });

describe('plugin tools in a chat turn', () => {
  it('runs the calls the model makes, sends the results back, and saves one reply with its calls, each call\'s plugin, and the tool\'s writes', async () => {
    let variable = '';
    const binding: Binding<ToolUnit> = { run: async (_chat, _unit, _scope, event) => ({ ...noOutcome(), ...(event.kind === 'tool' && { value: `${event.name} ${String(event.args.sides)}`, writes: [[variable, '"20"']] as [string, string][] }) }), close: () => {} };
    await server.withSession(async (session) => {
      const fixture = await diceChat(session);
      variable = fixture.variable;
      const log = stubRelay(inTurn([calling('굴려 볼게요. ', '{"sides":20}'), saying('20이 나왔어요.')]));
      expect(await takeTurn(session, fixture.chat, { kind: 'send', text: '굴려 줘' })).toBeNull();
      await expect.poll(() => fixture.messages().length).toBe(2);
      const reply = shown(fixture.messages()[1]!);
      expect(reply.text).toBe('굴려 볼게요. 20이 나왔어요.');
      expect(reply.before).toEqual([[variable, '"20"']]);
      expect(reply.receipt!.tools).toBeUndefined();
      expect(reply.receipt!.continues!.tools).toEqual([{ id: 'c1', name: 'p1_roll', arguments: '{"sides":20}', result: 'roll 20', module: fixture.module }]);
      const ledger = new Usage(session.store);
      const read = await ledger.read(new AbortController().signal);
      ledger.close();
      expect(read.ok && read.data.map(({ call }) => call.id).sort()).toEqual(calls(reply.receipt!).map(({ id }) => id).sort());
      const [asked, again] = log.map(({ sent }) => JSON.parse(sent.body!));
      expect(asked.tools.map((tool: { function: { name: string } }) => tool.function.name)).toEqual(['p1_roll']);
      expect(again.messages.slice(-2)).toMatchObject([{ role: 'assistant', content: '굴려 볼게요. ', tool_calls: [{ id: 'c1' }] }, { role: 'tool', tool_call_id: 'c1', content: 'roll 20' }]);
    }, binding);
  });

  it('asks a model that refuses the tools once more without them, says so on the reply, and offers it none again', async () => {
    await server.withSession(async (session) => {
      const fixture = await diceChat(session);
      const log = stubRelay(inTurn([upstream(400, { error: { message: 'tools are not supported' } }), saying('도구 없이 답할게요.'), saying('또 답할게요.')]));
      expect(await takeTurn(session, fixture.chat, { kind: 'send', text: '굴려 줘' })).toBeNull();
      await expect.poll(() => fixture.messages().length).toBe(2);
      const reply = shown(fixture.messages()[1]!);
      expect(reply).toMatchObject({ text: '도구 없이 답할게요.', receipt: { toolsRefused: true } });
      expect(reply.receipt!.continues).toBeUndefined();
      expect(JSON.parse(log[1]!.sent.body!).tools).toBeUndefined();
      expect(await takeTurn(session, fixture.chat, { kind: 'send', text: '다시' })).toBeNull();
      expect(JSON.parse(log[2]!.sent.body!).tools).toBeUndefined();
    }, { run: async () => noOutcome(), close: () => {} });
  });

  it('asks once more without tools on a refusal that names no tool, and offers them again on the next turn', async () => {
    await server.withSession(async (session) => {
      const fixture = await diceChat(session);
      const log = stubRelay(inTurn([upstream(400, { error: { message: 'invalid schema' } }), saying('도구 없이 답할게요.'), saying('또 답할게요.')]));
      expect(await takeTurn(session, fixture.chat, { kind: 'send', text: '굴려 줘' })).toBeNull();
      await expect.poll(() => fixture.messages().length).toBe(2);
      expect(shown(fixture.messages()[1]!).receipt!.toolsRefused).toBeUndefined();
      expect(await takeTurn(session, fixture.chat, { kind: 'send', text: '다시' })).toBeNull();
      expect(JSON.parse(log[2]!.sent.body!).tools).toBeDefined();
    }, { run: async () => noOutcome(), close: () => {} });
  });
});

describe('tool events through Scripts', () => {
  it('adds live slot text and before writes to a turn, reuses its forecast, and never starts Lua', async () => {
    let variable = '';
    const run = vi.fn<Binding<ToolUnit>['run']>(async (_chat, _units, _scope, event) => ({ ...noOutcome(), ...(event.kind === 'prompt' && { value: 'tool summary', writes: [[variable, '"prepared"']] as [string, string][] }) }));
    const binding = { run, close: () => {} };
    await server.withSession(async (session) => {
      const fixture = await toolChat(session);
      variable = fixture.variable;
      const lua = vi.spyOn(Lua.prototype, 'run');
      const log = stubRelay(() => saying('reply'));
      expect(await takeTurn(session, fixture.chat, { kind: 'send', text: 'hello' })).toBeNull();
      await expect.poll(() => fixture.messages().length).toBe(2);
      expect(shown(fixture.messages()[1]!).before).toEqual([[variable, '"prepared"']]);
      expect(log[0]!.sent.body).toContain('tool summary');
      expect(session.log.entry(fixture.chat, shown(fixture.messages()[1]!).receipt!.id)!.prompt!.parts).toContainEqual(expect.objectContaining({ from: { kind: 'tool', name: '메모' } }));
      const prompts = () => run.mock.calls.filter((args) => args[3].kind === 'prompt').length;
      expect(prompts()).toBe(1);
      expect((await wouldSend(session, fixture.chat, { kind: 'answer' }))!.prompt.messages.some(({ content }) => content === 'tool summary')).toBe(true);
      expect(prompts()).toBe(1);
      expect(lua).not.toHaveBeenCalled();
    }, binding);
  });

  it('anchors a delayed reply write to its saved version across regeneration', async () => {
    let finish!: (outcome: ScriptOutcome) => void;
    let replies = 0;
    const binding: Binding<ToolUnit> = { run: async (_chat, _units, _scope, event) => {
      if (event.kind === 'reply' && replies++ === 0) return new Promise<ScriptOutcome>((resolve) => { finish = resolve; });
      return noOutcome();
    }, close: () => {} };
    await server.withSession(async (session) => {
      const fixture = await toolChat(session);
      stubRelay(() => saying('reply'));
      await takeTurn(session, fixture.chat, { kind: 'send', text: 'hello' });
      await expect.poll(() => replies).toBe(1);
      const original = shown(fixture.messages()[1]!).id;
      await takeTurn(session, fixture.chat, { kind: 'regenerate', message: fixture.messages()[1]!.id });
      await expect.poll(() => fixture.messages()[1]!.versions.length).toBe(2);
      finish({ ...noOutcome(), writes: [[fixture.variable, '"old summary"']] });
      await expect.poll(() => session.store.children('entry', fixture.chat).some(({ value }) => value.type === 'vars' && value.version === original)).toBe(true);
      expect(shown(fixture.messages()[1]!).after ?? []).toEqual([]);
      await selectVersion(session.store, fixture.chat, fixture.messages()[1]!.id, original);
      expect(shown(fixture.messages()[1]!).after).toEqual([[fixture.variable, '"old summary"']]);
    }, binding);
  });

  it('keeps a queued reply snapshot and anchor when another version is shown before the job starts', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const heard: { version: string; snapshot: string }[] = [];
    let variable = '';
    let menuStarted = false;
    const binding: Binding<ToolUnit> = { run: async (_chat, _units, scope, event) => {
      if (event.kind === 'menu') { menuStarted = true; await held; }
      if (event.kind !== 'reply') return noOutcome();
      heard.push({ version: event.reply.version, snapshot: scope.messages.at(-1)!.id });
      if (heard.length !== 1) return noOutcome();
      return {
        ...noOutcome(), writes: [[variable, '"original"']],
        edits: [{ index: event.reply.index, text: 'old edit', wrote: [] }],
        added: [{ role: 'char', text: 'old addition', before: null }],
        tool: { data: [['heard', event.reply.version]], badges: [{ index: event.reply.index, text: 'old badge' }] },
      };
    }, close: () => { release(); } };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      variable = f.variable;
      const menu = session.scriptCommands.menu(f.chat, f.module, 'now');
      await expect.poll(() => menuStarted).toBe(true);
      stubRelay(inTurn([saying('original'), saying('replacement')]));
      await takeTurn(session, f.chat, { kind: 'send', text: 'hello' });
      await expect.poll(() => f.messages().length).toBe(2);
      const original = shown(f.messages()[1]!).id;
      await takeTurn(session, f.chat, { kind: 'regenerate', message: f.messages()[1]!.id });
      await expect.poll(() => f.messages()[1]!.versions.length).toBe(2);
      const replacement = shown(f.messages()[1]!).id;
      expect(heard).toEqual([]);
      release();
      await menu;
      // A later lane job is a barrier for both reply applications, not just their bindings.
      await session.scriptCommands.menu(f.chat, f.module, 'now');
      expect(heard).toEqual([{ version: original, snapshot: original }, { version: replacement, snapshot: replacement }]);
      expect(f.messages()).toHaveLength(2);
      expect(shown(f.messages()[1]!)).toMatchObject({ id: replacement, text: 'replacement' });
      expect(shown(f.messages()[1]!).after ?? []).toEqual([]);
      expect(toolBadges(session.store, f.module, f.chat)).toEqual({ [f.messages()[1]!.id]: { version: original, text: 'old badge' } });
      expect(toolChatData(session.store, f.module, f.chat, 'heard')).toBe(original);
      await selectVersion(session.store, f.chat, f.messages()[1]!.id, original);
      expect(shown(f.messages()[1]!)).toMatchObject({ text: 'original', after: [[variable, '"original"']] });
    }, binding);
  });

  it.each([false, true])('guards delayed reply edits and adds when the story advances: %s', async (advance) => {
    let finish!: (outcome: ScriptOutcome) => void;
    const binding: Binding<ToolUnit> = { run: async (_chat, _units, _scope, event) => event.kind === 'reply' ? new Promise((resolve) => { finish = resolve; }) : noOutcome(), close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      stubRelay(() => saying('reply'));
      await takeTurn(session, f.chat, { kind: 'send', text: 'hello' });
      await expect.poll(() => finish).toBeDefined();
      if (advance) await appendUserMessage(session.store, f.chat, { id: crypto.randomUUID(), text: 'newer' });
      finish({ ...noOutcome(), writes: [[f.variable, '"saved"']], edits: [{ index: 0, text: 'changed user', wrote: [] }, { index: 1, text: 'changed reply', wrote: [] }], added: [{ role: 'char', text: 'added', before: null }] });
      await expect.poll(() => shown(f.messages()[1]!).text).toBe('changed reply');
      expect(shown(f.messages()[0]!).text).toBe(advance ? 'hello' : 'changed user');
      expect(shown(f.messages().at(-1)!).text).toBe(advance ? 'newer' : 'added');
      expect(session.store.children('entry', f.chat).some(({ value }) => value.type === 'vars' && value.set.some(([key]) => key === f.variable))).toBe(true);
      expect(session.scriptInteractions.snapshot().notes.filter(({ kind }) => kind === 'stale-reply')).toHaveLength(advance ? 1 : 0);
    }, binding);
  });

  it('keeps the reply of a turn whose sent message a tool page removed while it ran', async () => {
    let cut = async () => {};
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      cut = async () => { await appendScripted(session.store, f.chat, { edits: [], removed: [f.messages()[0]!.id], added: [], vars: null }); };
      stubRelay(() => saying('reply'));
      expect(await takeTurn(session, f.chat, { kind: 'send', text: 'hello' })).toBeNull();
      await expect.poll(() => f.messages().map((message) => shown(message).text)).toEqual(['reply']);
      await takeTurn(session, f.chat, { kind: 'send', text: 'again' });
      await expect.poll(() => f.messages().map((message) => shown(message).text)).toEqual(['reply', 'again', 'reply']);
    }, { run: async (_chat, _units, _scope, event) => { if (event.kind === 'requesting') { const once = cut; cut = async () => {}; await once(); } return noOutcome(); }, close: () => {} });
  });

  it.each([false, true])('removes the message a delayed reply handler removed only while its reply is the latest: %s', async (advance) => {
    let finish!: (outcome: ScriptOutcome) => void;
    const binding: Binding<ToolUnit> = { run: async (_chat, _units, _scope, event) => event.kind === 'reply' ? new Promise((resolve) => { finish = resolve; }) : noOutcome(), close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      stubRelay(() => saying('reply'));
      await takeTurn(session, f.chat, { kind: 'send', text: 'hello' });
      await expect.poll(() => finish).toBeDefined();
      if (advance) await appendUserMessage(session.store, f.chat, { id: crypto.randomUUID(), text: 'newer' });
      finish({ ...noOutcome(), removed: [0] });
      await expect.poll(() => (advance ? session.scriptInteractions.snapshot().notes.filter(({ kind }) => kind === 'stale-reply') : f.messages()).length).toBe(1);
      expect(f.messages().map((message) => shown(message).text)).toEqual(advance ? ['hello', 'reply', 'newer'] : ['reply']);
    }, binding);
  });

  it('tells a tool the chat was opened, and of the reply being written as it grows, with where it will stand', async () => {
    const heard: ToolEvent[] = [];
    const binding: Binding<ToolUnit> = { run: async (_chat, _units, _scope, event) => {
      if (event.kind === 'opened' || event.kind === 'writing') heard.push(event);
      return noOutcome();
    }, close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      session.scriptCommands.opened(f.chat);
      await expect.poll(() => heard).toEqual([{ kind: 'opened' }]);
      const stream = speaking();
      stubRelay(inTurn([stream.response]));
      const turn = takeTurn(session, f.chat, { kind: 'send', text: 'hello' });
      stream.say('She opened');
      await expect.poll(() => heard).toHaveLength(2);
      const writing = session.talk.snapshot(f.chat)!.reply.id;
      expect(heard[1]).toEqual({ kind: 'writing', writing: { message: { index: 1, id: writing, version: writing }, text: 'She opened', reasoning: '', kind: 'new' } });
      stream.say(' the door.');
      await expect.poll(() => heard).toHaveLength(3);
      expect(heard[2]).toMatchObject({ writing: { text: 'She opened the door.' } });
      stream.end();
      expect(await turn).toBeNull();
    }, binding);
  });

  it('runs a change after the pending reply on the tool lane, keeps its data and badges, and never holds a send behind an action', async () => {
    const heard: string[] = [];
    let finishReply!: (outcome: ScriptOutcome) => void;
    const binding: Binding<ToolUnit> = { run: async (_chat, _units, _scope, event) => {
      heard.push(event.kind === 'change' ? `change:${event.change.kind}:${event.change.index}` : event.kind);
      if (event.kind === 'reply' && heard.filter((kind) => kind === 'reply').length === 1) return new Promise((resolve) => { finishReply = resolve; });
      if (event.kind === 'action') return new Promise(() => {});
      if (event.kind === 'change') return { ...noOutcome(), tool: { data: [['index', { stale: event.change.id }]], badges: [{ index: event.change.index, text: '고침' }] } };
      return noOutcome();
    }, close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      stubRelay(() => saying('reply'));
      await takeTurn(session, f.chat, { kind: 'send', text: 'hello' });
      await expect.poll(() => heard).toContain('reply');
      const said = f.messages()[0]!;
      expect((await editShown(session, f.chat, said, 'hello again', null)).ok).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(heard.filter((kind) => kind.startsWith('change'))).toEqual([]);
      finishReply(noOutcome());
      await expect.poll(() => toolChatData(session.store, f.module, f.chat, 'index')).toEqual({ stale: said.id });
      expect(heard.filter((kind) => kind !== 'writing')).toEqual(['sending', 'prompt', 'requesting', 'replying', 'reply', 'change:edit:0']);
      expect(toolBadges(session.store, f.module, f.chat)).toEqual({ [said.id]: { version: shown(f.messages()[0]!).id, text: '고침' } });

      void session.scriptCommands.action(f.chat, f.module, 'redo', said.id);
      await expect.poll(() => heard).toContain('action');
      expect(await takeTurn(session, f.chat, { kind: 'send', text: 'not held' })).toBeNull();
      await expect.poll(() => f.messages().length).toBe(4);
    }, binding);
  });

  it('hands an input item the draft and returns the text it answers, none for an undeclared item or a stopped run', async () => {
    let hold: Promise<void> = Promise.resolve();
    const binding: Binding<ToolUnit, ToolEvent> = { run: async (_chat, _units, _scope, event) => {
      if (event.kind !== 'input') return noOutcome();
      await hold;
      return { ...noOutcome(), handled: true, value: `${event.text} [${event.item}]` };
    }, close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      expect(await session.scriptCommands.input(f.chat, f.module, 'tidy', 'hello', new AbortController().signal)).toBe('hello [tidy]');
      expect(await session.scriptCommands.input(f.chat, f.module, 'other', 'hello', new AbortController().signal)).toBeNull();
      let release!: () => void;
      hold = new Promise((resolve) => { release = resolve; });
      const stop = new AbortController();
      const stopped = session.scriptCommands.input(f.chat, f.module, 'tidy', 'hello', stop.signal);
      stop.abort();
      release();
      expect(await stopped).toBeNull();
    }, binding);
  });

  it('gives the memory slot to the first tool allowed to claim it, keeps its card past a run, and maps its through', async () => {
    const heard: { module: string; memory: boolean }[] = [];
    let mode: 'before-last' | 'last' = 'before-last';
    const run = vi.fn<Binding<ToolUnit>['run']>(async (_chat, unit, scope, event) => {
      if (event.kind !== 'prompt') return noOutcome();
      heard.push({ module: unit.module, memory: event.turn.memory });
      const through = scope.messages.at(mode === 'last' ? -1 : -2)!.message;
      return { ...noOutcome(), value: { memory: { text: `remembered ${unit.tool.manifest.name}`, through }, tool: `recall ${unit.tool.manifest.name}` } };
    });
    await server.withSession(async (session) => {
      await answerable(session);
      const modules: string[] = [];
      for (const name of ['first', 'second']) {
        const parsed = readTool(new TextEncoder().encode(`//@api 1\n//@name ${name}\n//@author jin\n//@uses memory`));
        if (!parsed.ok) throw new Error('fixture');
        const added = await importTool(session.store, session.files, parsed.tool);
        if (!added.ok) throw new Error(added.error);
        await setModuleAlways(session.store, added.data.id, true);
        modules.push(added.data.id);
      }
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      for (const text of ['one', 'two', 'three']) await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text });
      session.scriptInteractions.claims(chat);
      session.scriptInteractions.claims(chat);
      await expect.poll(() => session.scriptInteractions.snapshot().questions).toHaveLength(2);
      expect(session.scriptInteractions.snapshot().questions.map(({ question }) => question.kind)).toEqual(['plugin', 'plugin']);
      await session.scriptPages.pageWrite(chat, modules[0]!, noOutcome());
      expect(session.scriptInteractions.snapshot().questions).toHaveLength(2);
      for (const { id } of session.scriptInteractions.snapshot().questions) session.scriptInteractions.answer(id, 'yes');
      await expect.poll(() => modules.map((module) => session.store.get('module', module)!.value.takesMemory)).toEqual([true, true]);
      await session.store.projections.evaluate(chat);
      const gather = () => gatherTurn(session, chat, { kind: 'answer' });
      const turn = gather();
      if (!turn || 'kind' in turn) throw new Error('fixture');
      expect(turn.memory).toEqual({ kind: 'tool', name: 'first', text: '', through: -1 });
      const prompted = async () => {
        const result = await session.scriptTurns.prompting(chat, turn, async () => gather(), new AbortController().signal, () => {});
        if ('kind' in result) throw new Error(result.kind);
        return result;
      };

      const first = await prompted();
      expect(heard).toEqual([{ module: modules[0], memory: true }, { module: modules[1], memory: false }]);
      expect(first.turn.memory).toEqual({ kind: 'tool', name: 'first', text: 'remembered first', through: 1 });
      expect(first.tools.map(({ text }) => text)).toEqual(['recall first', 'recall second']);
      await prompted();
      expect(session.scriptInteractions.snapshot().notes.filter(({ kind }) => kind === 'memory-held')).toMatchObject([{ by: 'first', from: { id: modules[1] } }]);

      mode = 'last';
      expect((await prompted()).turn.memory).toMatchObject({ text: 'remembered first', through: -1 });
      expect(session.scriptInteractions.snapshot().notes).toContainEqual(expect.objectContaining({ kind: 'failed', from: { kind: 'module', id: modules[0] } }));

      mode = 'before-last';
      await prompted();
      expect(session.scriptTurns.cachedPrompt(chat, turn).memory).toMatchObject({ text: 'remembered first', through: 1 });
    }, { run, close: () => {} });
  });

  it('answers an unasked consent with no card under a tool deadline, asks from a menu press, and tells a missing 임베딩 모델 or 판단 모델 once', async () => {
    const answers: unknown[] = [];
    const binding: Binding<ToolUnit> = { run: async (_chat, unit, _scope, event, host) => {
      if (event.kind === 'showing' || event.kind === 'menu') {
        answers.push(await host.embed(['query'], 'query', { kind: 'module', id: unit.module }));
        if (event.kind === 'showing') answers.push(await host.model('aux', [{ role: 'user', content: 'x' }], { kind: 'module', id: unit.module }));
        if (event.kind === 'menu') answers.push(await (host as ToolReach).decide('x', { q: { type: 'noul', instructions: 'x' } }, { kind: 'module', id: unit.module }));
      }
      return noOutcome();
    }, close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      await appendUserMessage(session.store, f.chat, { id: crypto.randomUUID(), text: 'hello' });
      await session.store.projections.evaluate(f.chat);
      const leave = shownOn(session, f.chat, f.messages());
      await expect.poll(() => answers).toEqual([{ ok: false, reason: 'not-allowed' }, expect.objectContaining({ success: false, reason: 'not-allowed' })]);
      leave();
      expect(session.scriptInteractions.snapshot().questions).toEqual([]);
      const pressed = session.scriptCommands.menu(f.chat, f.module, 'now');
      await expect.poll(() => session.scriptInteractions.snapshot().questions).toMatchObject([{ question: { kind: 'plugin', grants: ['model'] } }]);
      session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
      await pressed;
      await session.scriptCommands.menu(f.chat, f.module, 'now');
      expect(answers.slice(2)).toEqual(Array(4).fill({ ok: false, reason: 'no-model' }));
      expect(session.scriptInteractions.snapshot().notes.filter(({ kind }) => kind === 'no-model')).toMatchObject([{ role: 'embed' }, { role: 'decide' }]);
    }, binding);
  });

  it("runs a module's 보조 calls on its own model and its 대화 calls on the chat's, and refuses rather than fall back once its own is gone", async () => {
    const answers: ModelResult[] = [];
    const binding: Binding<ToolUnit> = { run: async (_chat, unit, _scope, _event, host) => {
      for (const role of ['aux', 'main'] as const) answers.push(await host.model(role, [{ role: 'user', content: 'x' }], { kind: 'module', id: unit.module }));
      return noOutcome();
    }, close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      const connection = session.store.list('connection')[0]!.id;
      const key = await addModel(session.store, connection, { ...bareModel('own'), name: 'Own' });
      if (!key.ok) throw new Error('fixture');
      await setModels(session.store, { kind: 'module', id: f.module }, true);
      await setModuleModel(session.store, f.module, { connection, model: key.data });
      const log = stubRelay(() => saying('ok'));
      const called = () => log.map(({ sent }) => (JSON.parse(sent.body!) as { model: string }).model);
      await session.scriptCommands.menu(f.chat, f.module, 'now');
      expect(called()).toEqual(['own', 'm']);

      await removeModel(session.store, connection, key.data);
      await session.scriptCommands.menu(f.chat, f.module, 'now');
      expect(answers.slice(2)).toMatchObject([{ success: false, reason: 'no-model' }, { success: true }]);
      expect(called()).toEqual(['own', 'm', 'm']);
      expect(session.scriptInteractions.snapshot().notes.filter(({ kind }) => kind === 'no-model')).toMatchObject([{ role: 'aux', own: true }]);

      await setModuleModel(session.store, f.module, null);
      expect(session.store.get('module', f.module)!.value).not.toHaveProperty('model');
      await session.scriptCommands.menu(f.chat, f.module, 'now');
      expect(called().slice(3)).toEqual(['m', 'm']);
    }, binding);
  });

  it("runs one of a plugin's own models on the model picked for it, as a 보조 call while it has none, and refuses once its pick is gone", async () => {
    const answers: ModelResult[] = [];
    const binding: Binding<ToolUnit> = { run: async (_chat, unit, _scope, _event, host) => {
      answers.push(await (host as ToolReach).model('sorter', [{ role: 'user', content: 'x' }], { kind: 'module', id: unit.module }));
      return noOutcome();
    }, close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      const connection = session.store.list('connection')[0]!.id;
      const own = await addModel(session.store, connection, { ...bareModel('own'), name: 'own' });
      const sorter = await addModel(session.store, connection, { ...bareModel('sorter'), name: 'sorter' });
      if (!own.ok || !sorter.ok) throw new Error('fixture');
      await setModels(session.store, { kind: 'module', id: f.module }, true);
      const log = stubRelay(() => saying('ok'));
      const called = () => log.map(({ sent }) => (JSON.parse(sent.body!) as { model: string }).model);
      await session.scriptCommands.menu(f.chat, f.module, 'now');
      await setModuleModel(session.store, f.module, { connection, model: own.data });
      await session.scriptCommands.menu(f.chat, f.module, 'now');
      await setModuleModel(session.store, f.module, { connection, model: sorter.data }, 'sorter');
      await session.scriptCommands.menu(f.chat, f.module, 'now');
      expect(called()).toEqual(['m', 'own', 'sorter']);

      await removeModel(session.store, connection, sorter.data);
      await session.scriptCommands.menu(f.chat, f.module, 'now');
      expect(answers.at(-1)).toMatchObject({ success: false, reason: 'no-model' });
      expect(session.scriptInteractions.snapshot().notes.filter(({ kind }) => kind === 'no-model')).toMatchObject([{ role: 'aux', own: true }]);

      await setModuleModel(session.store, f.module, null, 'sorter');
      expect(session.store.get('module', f.module)!.value.models).toEqual({});
      await session.scriptCommands.menu(f.chat, f.module, 'now');
      expect(called().slice(3)).toEqual(['own']);
    }, binding);
  });

  it('forgets forecast text when a tool leaves or a chat unloads', async () => {
    const binding: Binding<ToolUnit> = { run: async () => ({ ...noOutcome(), value: 'cached' }), close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      const chat = crypto.randomUUID();
      let lease = session.store.retainChat(chat);
      await lease.ready;
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
      const cache = async () => {
        await session.store.projections.evaluate(chat);
        const gather = () => gatherTurn(session, chat, { kind: 'answer' });
        const turn = gather();
        if (!turn || 'kind' in turn) throw new Error('fixture');
        await session.scriptTurns.prompting(chat, turn, async () => gather(), new AbortController().signal, () => {});
        expect(cachedTools(session, chat)).toHaveLength(1);
      };
      try {
        await cache();
        await setModuleAlways(session.store, f.module, false);
        await setModuleAlways(session.store, f.module, true);
        expect(cachedTools(session, chat)).toEqual([]);
        await cache();
        lease.release();
        await expect.poll(() => session.store.scopeState(chat)).toBe('unloaded');
        lease = session.store.retainChat(chat);
        await lease.ready;
        expect(cachedTools(session, chat)).toEqual([]);
      } finally { lease.release(); }
    }, binding);
  });

  it('hands a reply to each tool after the bot Lua, waits for one past the tool deadline, naming it, and passes it on unchanged once 멈추기 ends the wait', async () => {
    const late: ((value: string) => void)[] = [];
    let hang = false;
    const run = vi.fn<Binding<ToolUnit>['run']>(async (_chat, _unit, _scope, event) => {
      if (event.kind !== 'replying') return noOutcome();
      if (hang) return new Promise((resolve) => late.push((value) => resolve({ ...noOutcome(), handled: true, value })));
      return { ...noOutcome(), handled: true, value: `${event.text} [tool]` };
    });
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      const lua = await importModule(session.store, session.files, { name: 'lua', description: '', namespace: null, risu: null, pack: { regex: [], toggles: [], triggers: [{ kind: 'lua', ...PLAIN_LUA, id: 'lua', name: 'edit', code: "listenEdit('editOutput', function(id, value) return value .. ' [lua]' end)" }] }, lore: [], loreFolders: [], assets: [], unsupported: [] }, () => {});
      if (!lua.ok) throw new Error(lua.error);
      await setModuleAlways(session.store, lua.data.id, true);
      stubRelay(() => saying('reply'));
      await takeTurn(session, f.chat, { kind: 'send', text: 'hello' });
      await expect.poll(() => f.messages().length).toBe(2);
      expect(shown(f.messages()[1]!).text).toBe('reply [lua] [tool]');
      hang = true;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const reply: Written = { id: crypto.randomUUID(), message: null, replaces: null, at: Date.now(), text: 'again', receipt: { state: 'done' } as Written['receipt'] };
        const running: (string | null)[] = [];
        const ending = session.scriptTurns.ending(f.chat, reply, 'user', new AbortController().signal, (name) => running.push(name));
        await vi.waitFor(() => expect(late).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(60_000);
        late[0]!('again, slowly');
        expect((await ending).text).toBe('again, slowly');
        expect(running).toEqual(['메모', null]);
        const stop = new AbortController();
        const stopped = session.scriptTurns.ending(f.chat, reply, 'user', stop.signal, () => {});
        await vi.waitFor(() => expect(late).toHaveLength(2));
        stop.abort();
        expect((await stopped).text).toBe('again [lua]');
        expect(session.scriptInteractions.snapshot().notes.filter(({ kind }) => kind === 'late')).toEqual([]);
      } finally { vi.useRealTimers(); for (const resolve of late) resolve(''); }
    }, { run, close: () => {} });
  });

  it('hands a bot script\'s model call to each tool before it is sent, with the model it asks for, and sends what they answer', async () => {
    const seen: Extract<ToolEvent, { kind: 'calling' }>[] = [];
    const run = vi.fn<Binding<ToolUnit>['run']>(async (_chat, _unit, _scope, event) => {
      if (event.kind !== 'calling') return noOutcome();
      seen.push(event);
      return { ...noOutcome(), handled: true, value: event.messages.map(({ role, content }) => ({ role, content: content.replace('[LP_AX]\n', '') })) };
    });
    await server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `onOutput = async(function(id) setChatVar(id, 'made', axLLM(id, { { role = 'user', content = '[LP_AX]\\nsum' } }).result) end)`);
      await notesTool(session);
      const log = stubRelay(inTurn([saying('reply'), saying('summary')]));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => session.scriptInteractions.snapshot().questions).toMatchObject([{ chat, question: { kind: 'model' } }]);
      session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
      await expect.poll(() => shown(messages()[2]!).after).toEqual([['made', 'summary']]);
      expect(seen).toEqual([{ kind: 'calling', role: 'aux', messages: [{ role: 'user', content: '[LP_AX]\nsum' }] }]);
      expect((JSON.parse(log[1]!.sent.body!) as { messages: unknown }).messages).toEqual([{ role: 'user', content: 'sum' }]);
    }, { run, close: () => {} });
  });

  it('hands the message sent and the request to each tool after the bot Lua, a chat message keeping its id', async () => {
    const seen: Hazelle.RequestMessage[][] = [];
    const run = vi.fn<Binding<ToolUnit>['run']>(async (_chat, _unit, _scope, event) => {
      if (event.kind === 'sending') return { ...noOutcome(), handled: true, value: `${event.text} [tool]` };
      if (event.kind !== 'requesting') return noOutcome();
      seen.push(event.messages);
      return { ...noOutcome(), handled: true, value: [...event.messages, { role: 'system', content: 'from tool' }] };
    });
    await server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `listenEdit('editInput', function(id, value) return value .. ' [lua]' end)
        listenEdit('editRequest', function(id, value) value[#value + 1] = { role = 'system', content = 'from lua' } return value end)`);
      await notesTool(session);
      const log = stubRelay(() => saying('응'));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => log.length).toBe(1);
      const said = messages()[1]!;
      expect(shown(said).text).toBe('안녕 [lua] [tool]');
      expect(seen[0]!.find(({ content }) => content === '안녕 [lua] [tool]')).toMatchObject({ role: 'user', message: said.id });
      const sent = (JSON.parse(log[0]!.sent.body!) as { messages: { content: string }[] }).messages;
      expect(sent.slice(-2).map(({ content }) => content)).toEqual(['from lua', 'from tool']);
    }, { run, close: () => {} });
  });

  it('waits for a tool reading the request past the tool deadline, naming it, until 멈추기 ends the wait', async () => {
    const late: ((value: unknown[]) => void)[] = [];
    const run = vi.fn<Binding<ToolUnit>['run']>(async (_chat, _unit, _scope, event) => event.kind !== 'requesting' ? noOutcome() : new Promise((resolve) => late.push((value) => resolve({ ...noOutcome(), value }))));
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      await appendUserMessage(session.store, f.chat, { id: crypto.randomUUID(), text: 'hello' });
      await session.store.projections.evaluate(f.chat);
      const turn = gatherTurn(session, f.chat, { kind: 'answer' });
      if (!turn || 'kind' in turn) throw new Error('fixture');
      const prompt = { messages: [{ role: 'user' as const, content: 'hello' }], parts: [{ from: { kind: 'script' as const }, tokens: 1, origin: 'message' }] };
      const running: (string | null)[] = [];
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const requesting = session.scriptTurns.requesting(f.chat, turn, prompt, new AbortController().signal, (name) => running.push(name));
        await vi.waitFor(() => expect(late).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(5001);
        late[0]!([{ role: 'user', content: 'hello, noted' }]);
        expect((await requesting).messages).toEqual([{ role: 'user', content: 'hello, noted' }]);
        expect(running).toEqual(['메모', null]);
        const stop = new AbortController();
        const stopped = session.scriptTurns.requesting(f.chat, turn, prompt, stop.signal, () => {});
        await vi.waitFor(() => expect(late).toHaveLength(2));
        stop.abort();
        expect((await stopped).messages).toEqual(prompt.messages);
      } finally { vi.useRealTimers(); for (const resolve of late) resolve([]); }
    }, { run, close: () => {} });
  });

  it('hands each tool of a turn the variables the bot Lua wrote in it', async () => {
    const seen: Record<string, object> = {};
    let read: (chat: string, scope: Parameters<Binding<ToolUnit>['run']>[2]) => Promise<object> = async () => ({});
    await server.withSession(async (session) => {
      read = (chat, scope) => session.store.evaluation.state({ asker: 'tool', chat, tool: 'notes' }, scope, '');
      const { chat } = await chatWith(session, `function onInput(id) setChatVar(id, 'door', 'open') end
        function onStart(id) setChatVar(id, 'bell', 'rung') end`);
      await notesTool(session);
      const log = stubRelay(() => saying('응'));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => log.length).toBe(1);
      expect(seen).toMatchObject({ sending: { variables: [['door', 'open']] }, requesting: { variables: [['door', 'open'], ['bell', 'rung']] } });
    }, { run: async (chat, _unit, scope, event) => {
      if (event.kind === 'sending' || event.kind === 'requesting') seen[event.kind] = await read(chat, scope);
      return noOutcome();
    }, close: () => {} });
  });

  it('logs a tool as having changed the request only when its answer differs from what it was handed', async () => {
    const answers = [(messages: Hazelle.RequestMessage[]) => messages, (messages: Hazelle.RequestMessage[]) => messages.map((message) => ({ ...message, content: `${message.content}, noted` }))];
    const run = vi.fn<Binding<ToolUnit>['run']>(async (_chat, _unit, _scope, event) => event.kind !== 'requesting' ? noOutcome() : { ...noOutcome(), value: answers.shift()!(event.messages) });
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      await appendUserMessage(session.store, f.chat, { id: crypto.randomUUID(), text: 'hello' });
      await session.store.projections.evaluate(f.chat);
      const turn = gatherTurn(session, f.chat, { kind: 'answer' });
      if (!turn || 'kind' in turn) throw new Error('fixture');
      const prompt = { messages: [{ role: 'user' as const, content: 'hello' }], parts: [{ from: { kind: 'script' as const }, tokens: 1, origin: 'message' }] };
      for (let at = 0; at < 2; at++) await session.scriptTurns.requesting(f.chat, turn, prompt, new AbortController().signal, () => {});
      expect(session.scriptJournal.log(f.chat).entries.filter(({ stage }) => stage === 'requesting').map(({ changed }) => changed)).toEqual([false, true]);
    }, { run, close: () => {} });
  });

  it('hands the reply request\'s body to each tool let rewrite it, in pack order, and sends and logs what they made of it', async () => {
    const order: string[] = [];
    const handed: Record<string, object> = {};
    const run = vi.fn<Binding<ToolUnit>['run']>(async (_chat, unit, _scope, event) => {
      if (event.kind !== 'wiring') return noOutcome();
      const { name } = unit.tool.manifest;
      order.push(name);
      handed[name] = event.body;
      return { ...noOutcome(), value: { ...event.body, [name]: event.wire.format } };
    });
    await server.withSession(async (session) => {
      const { chat } = await chatWith(session, '');
      await notesTool(session);
      await bodyTool(session, 'first', true);
      await bodyTool(session, 'second', true);
      await bodyTool(session, 'refused', false);
      const log = stubRelay(() => saying('응'));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => log.length).toBe(1);
      expect([...order].sort()).toEqual(['first', 'second']);
      expect(handed[order[1]!]).toMatchObject({ [order[0]!]: 'chat-completions' });
      expect(JSON.parse(log[0]!.sent.body!)).toMatchObject({ first: 'chat-completions', second: 'chat-completions' });
      await expect.poll(() => session.log.of(chat).entries[0]?.rewritten).toEqual(order);
    }, { run, close: () => {} });
  });

  it('skips a tool the user has not answered for rewriting bodies, and reaches it on the next request once they allow it', async () => {
    const handed: string[] = [];
    const run = vi.fn<Binding<ToolUnit>['run']>(async (_chat, unit, _scope, event) => {
      if (event.kind !== 'wiring') return noOutcome();
      handed.push(unit.tool.manifest.name);
      return { ...noOutcome(), value: { ...event.body, seen: true } };
    });
    await server.withSession(async (session) => {
      const { chat } = await chatWith(session, '');
      const module = await bodyTool(session, 'first');
      const log = stubRelay(() => saying('응'));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => log.length).toBe(1);
      expect([handed, JSON.parse(log[0]!.sent.body!).seen]).toEqual([[], undefined]);
      await setGrant(session.store, module, 'body', true);
      expect(await takeTurn(session, chat, { kind: 'send', text: '또' })).toBeNull();
      await expect.poll(() => log.length).toBe(2);
      expect([handed, JSON.parse(log[1]!.sent.body!).seen]).toEqual([['first'], true]);
    }, { run, close: () => {} });
  });

  it('sends the body as built where a tool\'s answer changes a field the reply is read by, telling its journal', async () => {
    const run = vi.fn<Binding<ToolUnit>['run']>(async (_chat, _unit, _scope, event) => event.kind !== 'wiring' ? noOutcome() : { ...noOutcome(), value: { ...event.body, stream: false, temperature: 2 } });
    await server.withSession(async (session) => {
      const { chat } = await chatWith(session, '');
      const module = await bodyTool(session, 'first', true);
      const log = stubRelay(() => saying('응'));
      expect(await takeTurn(session, chat, { kind: 'send', text: '안녕' })).toBeNull();
      await expect.poll(() => log.length).toBe(1);
      expect(JSON.parse(log[0]!.sent.body!)).toMatchObject({ stream: true });
      expect(JSON.parse(log[0]!.sent.body!)).not.toHaveProperty('temperature');
      expect(session.scriptInteractions.snapshot().notes).toContainEqual(expect.objectContaining({ kind: 'failed', from: { kind: 'module', id: module }, message: expect.stringContaining('stream') }));
    }, { run, close: () => {} });
  });

  it('shows each message after the bot Lua and then the tools, which see where it stands', async () => {
    const run = vi.fn<Binding<ToolUnit>['run']>(async (_chat, _unit, _scope, event) => event.kind !== 'showing' ? noOutcome()
      : { ...noOutcome(), handled: true, value: event.shown.map(({ at, text }) => `${text} [${at ? at.index : 'greeting'}]`) });
    await server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `listenEdit('editDisplay', function(id, value) return value .. ' [lua]' end)`);
      await notesTool(session);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: '안녕' });
      const opening = { chat: session.store.get('chat', chat)!.value, messages: messages() };
      const screen = session.read.screen(chat, session.talk, session.illustrator, session.translator, opening, session.display);
      const leave = screen.subscribe(() => {});
      screen.setInputs(opening, { width: 1200, height: 800 });
      await expect.poll(() => screen.snapshot().display.texts).toEqual(['어서 와. [lua] [greeting]', '안녕 [lua] [0]']);
      leave();
    }, { run, close: () => {} });
  });

  it('waits for a tool answering the prompt past the tool deadline, naming it and what it says it is doing, until 멈추기 ends the wait and leaves its last answer the forecast\'s', async () => {
    const late: ((value: string) => void)[] = [];
    const run = vi.fn<Binding<ToolUnit, ToolEvent, ToolReach>['run']>(async (_chat, _unit, _scope, event, host) => {
      if (event.kind !== 'prompt') return noOutcome();
      host.progress('고르는 중');
      return new Promise((resolve) => late.push((value) => resolve({ ...noOutcome(), value })));
    });
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      await appendUserMessage(session.store, f.chat, { id: crypto.randomUUID(), text: 'hello' });
      await session.store.projections.evaluate(f.chat);
      const turn = gatherTurn(session, f.chat, { kind: 'answer' });
      if (!turn || 'kind' in turn) throw new Error('fixture');
      const running: unknown[] = [];
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const prompting = session.scriptTurns.prompting(f.chat, turn, async () => turn, new AbortController().signal, (...told) => running.push(told));
        await vi.waitFor(() => expect(late).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(60_000);
        late[0]!('slowly');
        expect(await prompting).toMatchObject({ tools: [{ text: 'slowly' }] });
        expect(running).toEqual([['메모'], ['메모', '고르는 중'], [null]]);
        const stop = new AbortController();
        const stopped = session.scriptTurns.prompting(f.chat, turn, async () => turn, stop.signal, () => {});
        await vi.waitFor(() => expect(late).toHaveLength(2));
        stop.abort();
        expect(await stopped).toMatchObject({ tools: [] });
        expect(cachedTools(session, f.chat)).toMatchObject([{ text: 'slowly' }]);
        expect(session.scriptInteractions.snapshot().notes.filter(({ kind }) => kind === 'late')).toEqual([]);
      } finally { vi.useRealTimers(); for (const resolve of late) resolve(''); }
    }, { run, close: () => {} });
  });

  it('shows a message as it came once a tool misses the deadline of its showing, and notes that tool', async () => {
    const run = vi.fn<Binding<ToolUnit>['run']>((_chat, _unit, _scope, event) => event.kind === 'showing' ? new Promise(() => {}) : Promise.resolve(noOutcome()));
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      await appendUserMessage(session.store, f.chat, { id: crypto.randomUUID(), text: 'hello' });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const leave = shownOn(session, f.chat, f.messages());
        await vi.waitFor(() => expect(run).toHaveBeenCalled());
        await vi.advanceTimersByTimeAsync(5001);
        await vi.waitFor(() => expect(session.scriptInteractions.snapshot().notes.filter(({ kind }) => kind === 'late')).toMatchObject([{ from: { kind: 'module', id: f.module } }]));
        leave();
      } finally { vi.useRealTimers(); }
    }, { run, close: () => {} });
  });

  it('dismisses an aborted prompt question, drops its late result, and lets the next prompt run', async () => {
    let finish!: (outcome: ScriptOutcome) => void;
    let answer: string | null | undefined;
    let prompts = 0;
    const binding: Binding<ToolUnit> = { run: async (_chat, unit, _scope, event, host) => {
      if (event.kind !== 'prompt') return noOutcome();
      if (prompts++ > 0) return { ...noOutcome(), value: 'next' };
      const late = new Promise<ScriptOutcome>((resolve) => { finish = resolve; });
      answer = await host.ask({ kind: 'input', text: 'Continue?' }, { kind: 'module', id: unit.module });
      return late;
    }, close: () => {} };
    await server.withSession(async (session) => {
      const f = await toolChat(session);
      await appendUserMessage(session.store, f.chat, { id: crypto.randomUUID(), text: 'hello' });
      await session.store.projections.evaluate(f.chat);
      const turn = gatherTurn(session, f.chat, { kind: 'answer' });
      if (!turn || 'kind' in turn) throw new Error('fixture');
      const stop = new AbortController();
      const pending = session.scriptTurns.prompting(f.chat, turn, async () => turn, stop.signal, () => {});
      await expect.poll(() => session.scriptInteractions.snapshot().questions).toHaveLength(1);
      stop.abort();
      expect(await pending).toMatchObject({ tools: [], turn: { reply: { before: [] } } });
      expect(answer).toBeNull();
      expect(session.scriptInteractions.snapshot()).toEqual({ notes: [], questions: [] });
      finish({ ...noOutcome(), value: 'late', writes: [[f.variable, '"late"']], added: [{ role: 'char', text: 'late', before: null }] });
      expect(await session.scriptTurns.prompting(f.chat, turn, async () => turn, new AbortController().signal, () => {})).toMatchObject({ tools: [{ text: 'next' }] });
      expect(cachedTools(session, f.chat)).toMatchObject([{ text: 'next' }]);
      expect(f.messages()).toHaveLength(1);
      expect(session.store.children('entry', f.chat).filter(({ value }) => value.type === 'vars')).toEqual([]);
    }, binding);
  });

  it('asks module Lua on its own behalf even with no character, and remembers it in another chat', () => server.withSession(async (session) => {
    await answerable(session);
    const added = await importModule(session.store, session.files, { name: 'module', description: '', namespace: null, risu: null, pack: { regex: [], toggles: [], triggers: [{ kind: 'lua', ...PLAIN_LUA, id: 'lua', name: 'model', code: 'askModel = async(function(id) LLM(id, {{role="user", content="summarize"}}) end)' }] }, lore: [], loreFolders: [], assets: [], unsupported: [] }, () => {});
    if (!added.ok) throw new Error(added.error);
    await setModuleAlways(session.store, added.data.id, true);
    const log = stubRelay(() => saying('summary'));
    for (let index = 0; index < 2; index++) {
      const chat = crypto.randomUUID();
      await server.hold(session.store, chat);
      await startChat(session.store, chat, { title: null, character: null, models: {} }, null);
      await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
      const pressed = session.scriptCommands.press(chat, { trigger: 'askModel', id: '' }).answered;
      if (!index) {
        await expect.poll(() => session.scriptInteractions.snapshot().questions).toMatchObject([{ from: { kind: 'module', id: added.data.id }, question: { kind: 'model' } }]);
        session.scriptInteractions.answer(session.scriptInteractions.snapshot().questions[0]!.id, 'yes');
      }
      await pressed;
      expect(session.store.get('module', added.data.id)!.value.botModels).toBe(true);
      expect(session.scriptInteractions.snapshot().questions).toEqual([]);
    }
    expect(log).toHaveLength(2);
  }));
});

it('keeps bounded per-chat hook logs with Lua output and writes, notifies readers, and forgets unloaded scopes', () => server.withSession(async (session) => {
  const card = blankCard('logger');
  card.triggers = [{ id: 'log', kind: 'lua', ...PLAIN_LUA, name: 'logger', code: `function onButtonClick(id, data)
    log({ message = data })
    setChatVar(id, 'last', data)
    request(id, 'unsupported')
    if data == 'flood' then for i = 1, 20 do log(string.rep('x', 1100)) end end
    return false
  end` }];
  const character = await session.store.create('character', { card, folder: null, loreFolders: [] });
  if (!character.ok) throw new Error(character.error);
  const chat = crypto.randomUUID();
  const lease = session.store.retainChat(chat);
  await lease.ready;
  const notify = vi.fn();
  const stop = session.scriptJournal.subscribeLog(chat, notify);
  try {
    await startChat(session.store, chat, { title: null, character: character.data.id, models: {} }, null);
    await appendUserMessage(session.store, chat, { id: crypto.randomUUID(), text: 'hello' });
    expect(await session.scriptCommands.press(chat, { data: 'awake' }).answered).toBe(true);
    expect(session.scriptJournal.log(chat).entries).toHaveLength(1);
    const entry = session.scriptJournal.log(chat).entries[0]!;
    expect(entry).toMatchObject({ stage: 'button', pack: { kind: 'character', id: character.data.id }, script: 'logger', writes: [['last', 'awake']], missing: ['request'], stopped: true, changed: false, errors: [] });
    expect(entry.logs.map((line) => JSON.parse(line))).toEqual([{ message: 'awake' }]);
    expect(entry.duration).toBeGreaterThanOrEqual(0);
    expect(notify).toHaveBeenCalledTimes(1);
    for (let n = 0; n < 20; n++) await session.scriptCommands.press(chat, { data: 'flood' }).answered;
    const log = session.scriptJournal.log(chat);
    expect(log.entries.length).toBeLessThanOrEqual(SCRIPT_LOG_LIMITS.entries);
    expect(log.entries.reduce((size, each) => size + JSON.stringify(each).length, 0)).toBeLessThanOrEqual(SCRIPT_LOG_LIMITS.characters);
    expect(log.omitted).toBeGreaterThan(0);
    expect(log.entries.at(-1)!.truncated).toBe(true);
    lease.release();
    await expect.poll(() => session.store.scopeState(chat)).toBe('unloaded');
    expect(session.scriptJournal.log(chat)).toEqual({ entries: [], omitted: 0 });
  } finally { stop(); lease.release(); }
}));

describe('a trial of one trigger', () => {
  it('runs the draft alone for the event on the chat as it stands, saving nothing and calling no model', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(session, `function onOutput(id) setChatVar(id, 'stored', '1') end`);
      const scope = (await chatNow(session, chat, new AbortController().signal))!;
      const draft = {
        kind: 'lua' as const,
        ...PLAIN_LUA,
        id: 'trigger-0',
        name: 'main',
        owner: { kind: 'character' as const, id: session.store.get('chat', chat)!.value.character! },
        code: `onOutput = async(function(id)
          setChatVar(id, 'last', getCharacterLastMessage(id))
          alertNormal(id, 'hi')
          LLM(id, { { role = 'user', content = 'hi' } })
        end)`,
      };
      const trial = await session.scriptPreview.trial(chat, scope, draft, { kind: 'output' }, new AbortController().signal);
      expect(trial.outcome.writes).toEqual([['last', '어서 와.']]);
      expect(trial).toMatchObject({ said: [{ tone: 'normal', text: 'hi' }], calls: { model: 1, embed: 0, background: 0 } });
      expect(messages()).toHaveLength(1);
      expect(session.scriptJournal.log(chat).entries).toEqual([]);
    }));
});

describe('a rehearsal of the pre-send scripts', () => {
  it('saves nothing and keeps no page log, handing back what each stage did and the request as it would be', () =>
    server.withSession(async (session) => {
      const { chat, messages } = await chatWith(
        session,
        `function onInput(id) setChatVar(id, 'order', 'input') end
        listenEdit('editInput', function(id, value) return value .. ' [' .. getChatVar(id, 'order') .. ']' end)
        function onStart(id)
          setChatVar(id, 'turn', getChat(id, -1).data)
          addChat(id, 'char', 'narration')
          upsertLocalLoreBook(id, 'Gate', 'the gate is shut', { alwaysActive = true })
        end
        listenEdit('editRequest', function(id, value) value[#value + 1] = { role = 'system', content = 'from lua' } return value end)`,
      );
      const sending = (await wouldSend(session, chat, { kind: 'send', text: '안녕' }, undefined, 'view'))!;
      const entries = session.store.children('entry', chat).length;
      const rehearsal = (await session.scriptPreview.rehearse(chat, sending, new AbortController().signal))!;
      expect(session.store.children('entry', chat)).toHaveLength(entries);
      expect(session.store.children('lore', chat)).toEqual([]);
      expect(messages()).toHaveLength(1);
      expect(session.scriptJournal.log(chat).entries).toEqual([]);
      expect(rehearsal.trace.entries.map(({ stage }) => stage)).toEqual(['onInput', 'editInput', 'onStart', 'editRequest']);
      expect(rehearsal).toMatchObject({ stopped: null, input: '안녕 [input]', changed: true });
      expect(rehearsal.scope.messages.slice(-2).map(({ text, before }) => [text, before])).toEqual([['안녕 [input]', [['order', 'input']]], ['narration', undefined]]);
      expect(rehearsal.scope.pending).toEqual([['turn', '안녕 [input]']]);
      expect(rehearsal.scope.lore.map(({ parent, value }) => [parent, value.name])).toContainEqual([chat, 'Gate']);
      const after = rehearsal.prompt!;
      if ('kind' in after) throw new Error(after.kind);
      expect(JSON.stringify(after.messages)).toContain('narration');
      expect(JSON.stringify(after.messages)).toContain('the gate is shut');
      expect(rehearsal.request!.at(-1)).toEqual({ role: 'system', content: 'from lua' });
    }));

  it('calls no model, answering the script with a refusal and counting the call', () =>
    server.withSession(async (session) => {
      const { chat } = await chatWith(session, `onStart = async(function(id) setChatVar(id, 'answer', LLM(id, { { role = 'user', content = 'hi' } }).result) end)`);
      const log = stubRelay(() => saying('never'));
      const sending = (await wouldSend(session, chat, { kind: 'send', text: '안녕' }, undefined, 'view'))!;
      const rehearsal = (await session.scriptPreview.rehearse(chat, sending, new AbortController().signal))!;
      expect(log).toHaveLength(0);
      expect(rehearsal.calls).toEqual({ model: 1, embed: 0, decide: 0, draw: 0, speak: 0, background: 0, fetch: 0 });
      expect(rehearsal.scope.pending).toEqual([['answer', NOT_REHEARSED]]);
    }));

  it("says a script's lorebook read ran away", () =>
    server.withSession(async (session) => {
      const doubling = "'{{settempvar::x::abcdefghijklmnop}}' .. string.rep('{{settempvar::x::{{gettempvar::x}}{{gettempvar::x}}}}', 22)";
      const { chat } = await chatWith(
        session,
        `function onInput(id) upsertLocalLoreBook(id, 'Grow', ${doubling}, { alwaysActive = true }) end
        function onStart(id) loadLoreBooks(id) end`,
      );
      const sending = (await wouldSend(session, chat, { kind: 'send', text: '안녕' }, undefined, 'view'))!;
      const rehearsal = (await session.scriptPreview.rehearse(chat, sending, new AbortController().signal))!;
      expect(rehearsal.loreRanAway).toBe(true);
    }));

  it('builds the request with memory over the messages onStart added', () =>
    server.withSession(async (session) => {
      const { chat } = await chatWith(session, `function onStart(id) addChat(id, 'char', 'narration') end`);
      const sending = (await wouldSend(session, chat, { kind: 'send', text: '안녕' }, undefined, 'view'))!;
      expect(sending.turn.memory?.kind).toBe('built-in');
      const prompt = vi.spyOn(session.store.evaluation, 'prompt');
      const rehearsal = (await session.scriptPreview.rehearse(chat, sending, new AbortController().signal))!;
      const memory = prompt.mock.lastCall![1].memory;
      if (memory?.kind !== 'built-in') throw new Error(memory?.kind);
      expect(memory.shown.map(({ message }) => message)).toEqual(rehearsal.scope.messages.map(({ message }) => message));
      expect(rehearsal.scope.messages.at(-1)!.text).toBe('narration');
    }));

  it("keeps editRequest's writes pending after onStart's", () =>
    server.withSession(async (session) => {
      const { chat } = await chatWith(
        session,
        `function onStart(id) setChatVar(id, 'turn', 'start') end
        listenEdit('editRequest', function(id, value) setChatVar(id, 'request', 'seen') return value end)`,
      );
      const sending = (await wouldSend(session, chat, { kind: 'send', text: '안녕' }, undefined, 'view'))!;
      const rehearsal = (await session.scriptPreview.rehearse(chat, sending, new AbortController().signal))!;
      expect(rehearsal.scope.pending).toEqual([['turn', 'start'], ['request', 'seen']]);
    }));
});
