import { describe, expect, it, vi } from 'vitest';
import { illustratorPrompt, PICTURE_SIZES } from '../../../engine/illustrate';
import { readTool } from '../../../engine/import/tool';
import { setIllustrate } from '../../library/characters';
import { setModuleAlways } from '../../library/modules';
import { answerable, inTurn, pluginChat, png, speaking, stubRelay, testServer } from '../../testing';
import { replyMessage, startChat } from '../../chat/chat-log';
import { takeTurn } from '../../chat/turn';
import type { Session } from '../../session';
import { importTool } from '../store';
import { attachIllustration } from '../../tasks/illustrate';
import { costlyOf, drawnOf, illustrateOf, undrawnOf } from './illustrate';

const server = testServer();

describe('Setup illustrate', () => {
  it("hands the chat's 삽화 as set: 삽화 수, 유료 생성 시 확인 생략, the 삽화 prompt's settings, tags, its blocks to the holder alone, and each size's pixels", () =>
    server.withSession(async (session) => {
      const { store } = session;
      const prompt = await store.create('prompt', { ...illustratorPrompt(), picture: { size: 'large' as const, steps: 23, seed: 7 }, tags: { artist: 'artist:ink', quality: 'best', negative: 'text' } });
      if (!prompt.ok) throw new Error(prompt.error);
      await setIllustrate(store, null, { prompt: prompt.data.id, ladder: [{ from: 3000, count: 2 }], spend: true });
      const chat = crypto.randomUUID();
      await server.hold(store, chat);
      await startChat(store, chat, { title: null, character: null, models: {} }, null);
      const holder = await holding(session)();
      await setModuleAlways(store, holder, true);
      const handed = illustrateOf(store, store.get('chat', chat)!.value, holder);
      expect(handed).toMatchObject({ ladder: [{ from: 3000, count: 2 }], spend: true, picture: { size: 'large', steps: 23, scale: null, rescale: null, sampler: null, seed: 7 }, sizes: PICTURE_SIZES });
      expect(handed.prompt).toMatchObject({ name: '기본 삽화', tags: { artist: 'artist:ink', quality: 'best', negative: 'text' } });
      expect(handed.prompt!.blocks![0]).toEqual({ name: '삽화 지시', role: 'system', text: expect.stringContaining('You direct the illustrations') });
      expect(handed.prompt!.blocks!.find((block) => 'slot' in block && block.slot === 'recent')).toEqual({ name: null, role: 'system', slot: 'recent', wrapper: expect.any(String), count: 2, translations: false });
      expect(illustrateOf(store, store.get('chat', chat)!.value, 'another').prompt).toEqual({ ...handed.prompt, blocks: null });

      await setIllustrate(store, null, { prompt: 'gone' });
      expect(illustrateOf(store, store.get('chat', chat)!.value, 'any')).toMatchObject({ prompt: null, picture: { size: 'normal', steps: null, seed: null } });
    }));
});

describe('draw answers', () => {
  it('say what was sent, why a picture costs, and a failure in the cause the app words, never the provider body', () => {
    const sent = { model: { id: 'v5' }, prompt: '1girl', negative: '', characters: [], width: 832, height: 1216, seed: 9, steps: 28, scale: null, rescale: null, sampler: 'k_euler', options: { x: 1 } } as never;
    expect(drawnOf({ type: 'image/png', bytes: new Uint8Array([1]), sent })).toEqual({ ok: true, type: 'image/png', bytes: new Uint8Array([1]), sent: { width: 832, height: 1216, steps: 28, scale: null, rescale: null, sampler: 'k_euler', seed: 9 } });
    expect(costlyOf('size')).toEqual({ ok: false, reason: 'costs', why: 'size' });
    expect(undrawnOf({ kind: 'provider', status: 402, detail: 'Anlas: 0' })).toEqual({ ok: false, reason: 'failed', cause: 'balance', status: 402 });
    expect(undrawnOf({ kind: 'provider', status: 418, detail: '' })).toEqual({ ok: false, reason: 'failed', cause: 'refused', status: 418 });
    expect(undrawnOf({ kind: 'relay', code: 'blocked-host' })).toEqual({ ok: false, reason: 'failed', code: 'blocked-host' });
    expect(undrawnOf({ kind: 'offline' })).toEqual({ ok: false, reason: 'failed', cause: 'offline' });
    expect(undrawnOf({ kind: 'not-a-picture' })).toEqual({ ok: false, reason: 'failed', cause: 'not-a-picture' });
  });
});

// Sketches at a paragraph of its message in each 삽화 handler, says what each refusal threw in the caption of the
// picture it puts in slot a, and leaves slot b sketched.
const SKETCHER = `//@api 1
//@name sketcher
//@author jin
//@display-name 스케치
//@uses illustrate
hazelle.on('illustrating', (chat, ask) => chat.sketch(ask.message, { slot: 'p' }));
hazelle.on('illustrate', async (chat, ask) => {
  const refused = [];
  for (const [at, options] of [[{ ...ask.message, id: 'elsewhere' }, {}], [ask.message, { paragraph: 9 }]]) await chat.sketch(at, options).catch((error) => refused.push(error.message));
  await chat.sketch(ask.message, { paragraph: 0, slot: 'a', shape: 'landscape' });
  await chat.sketch(ask.message, { slot: 'b' });
  await chat.picture(ask.message, new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1]), { slot: 'a', caption: refused.join(' ') });
});`;

const holding = (session: Session) => async () => {
  const parsed = readTool(new TextEncoder().encode(SKETCHER));
  if (!parsed.ok) throw new Error('fixture');
  const made = await importTool(session.store, session.files, parsed.tool);
  if (!made.ok) throw new Error(made.error);
  await session.store.update('module', made.data.id, (current) => ({ ...current, takesIllustrate: true }));
  return made.data.id;
};

// The sketches of a message each time the Illustrator's state changes.
function watched(session: Session, message: () => string) {
  const seen: unknown[] = [];
  session.illustrator.subscribe(() => seen.push(session.illustrator.snapshot().get(message())?.sketches.map((sketch) => ('slot' in sketch ? [sketch.slot, sketch.paragraph, sketch.shape] : null))));
  return seen;
}

describe('chat.sketch', () => {
  it("shows the app's 그리는 중 where the holder said, refuses another message or a paragraph not there, and goes with its picture or its handler's end", () => {
    let session!: Session;
    return pluginChat(server, (opened) => holding((session = opened))(), async (_run, reply) => {
      const chat = session.store.list('chat')[0]!.id;
      const seen = watched(session, () => reply.id);
      session.illustrator.draw(chat, reply.id, reply.version);
      await vi.waitFor(() => {
        expect(session.store.children('illustration', chat)).toHaveLength(1);
        expect(session.illustrator.snapshot().has(reply.id)).toBe(false);
      });
      expect(session.store.children('illustration', chat)[0]!.value).toMatchObject({ slot: 'a', caption: 'not-illustrating no-paragraph' });
      expect(seen).toContainEqual([['a', 0, 'landscape'], ['b', 0, 'portrait']]);
      expect(seen).toContainEqual([['b', 0, 'portrait']]);
    });
  });

  it('shows a sketch under a reply still written, gone once the handler that put it ends', () => {
    let session!: Session;
    return pluginChat(server, (opened) => holding((session = opened))(), async () => {
      const chat = session.store.list('chat')[0]!.id;
      await answerable(session);
      await setIllustrate(session.store, null, { auto: true });
      const stream = speaking();
      stubRelay(inTurn([stream.response]));
      const turn = takeTurn(session, chat, { kind: 'answer' });
      let writing = '';
      const seen = watched(session, () => writing);
      await vi.waitFor(() => { const now = session.talk.snapshot(chat); expect(now).toBeDefined(); writing = replyMessage(now!.reply); });
      stream.say('She opened the door.\nThe room');
      await vi.waitFor(() => expect(seen).toContainEqual([['p', 1, 'portrait']]), { timeout: 5000 });
      await vi.waitFor(() => expect(seen.at(-1)).toBeUndefined());
      stream.say(' was dark.\n');
      stream.end();
      expect(await turn).toBeNull();
    });
  });
});

describe('chat.picture slots', () => {
  it("keep 8 a tool's pictures on a version, or as many as 삽화 수 asks for at the most", () => {
    let session!: Session;
    return pluginChat(server, (opened) => holding((session = opened))(), async (_run, reply, _session, module) => {
      const chat = session.store.list('chat')[0]!.id;
      const put = (slot: string) => attachIllustration(session, null, chat, { module, name: '스케치' }, { message: reply.id, version: reply.version }, png(), { caption: null, paragraph: null, slot });
      for (let slot = 0; slot < 8; slot++) expect(await put(`s${slot}`)).toEqual({ ok: true, data: null });
      expect(await put('s8')).toEqual({ ok: false, error: 'too-many-slots' });
      await setIllustrate(session.store, null, { ladder: [{ from: 1000, count: 2 }, { from: 6000, count: 10 }] });
      expect(await put('s8')).toEqual({ ok: true, data: null });
      expect(await put('s9')).toEqual({ ok: true, data: null });
      expect(await put('s10')).toEqual({ ok: false, error: 'too-many-slots' });
    });
  });
});
