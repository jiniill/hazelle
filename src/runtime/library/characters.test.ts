import { unavailableCalibration } from '../../model/token-calibration';
import { serverBackend } from '../store/backend';
import { describe, expect, it, vi } from 'vitest';
import type { Card, LoreEntry } from '../../engine/import/types';
import { KEEP_DELETED, STARTER_AVATAR_ID, STARTER_CHARACTER_ID, cardTranslation, openingTranslation, type Character, type Lore } from '../../model/library';
import { cachePrintId } from '../../model/cache';
import { memoryId } from '../../model/memory';
import { likenessId } from '../../model/likeness';
import { randomBytes } from '../../vault/aead';
import { sealFile } from '../../vault/files';
import { api, holdAccount } from '../api';
import { addAssets, addCharacter, followShared, addStarter, removeAssets, replaceAsset, restoreAssets, copyCharacter, createCharacter, illustrateSwitches, importCharacter, setIllustrate, pinToggle, setPinnedTogglesSpread, hideTool, setToolOrder, resetToggles, setAvatar, setDeleted, setBackdrop, setLook, setPictures, setCardTranslation, setOpeningTranslation, setToggleValues, setTranslate, translateSwitches, setRoles, setSpeech, setVoices, speechSwitches } from './characters';
import { markDeleted, purgeExpired, purgeNow } from './removal';
import { createFolder } from './folders';
import { appendUserMessage, removeChat, restoreChat, startChat } from '../chat/chat-log';
import { Files } from '../files/files';
import { thumbnail } from '../files/picture';
import type { ObjectStore } from '../store/store';
import { accountSettings } from '../account-settings';
import type { Write } from '../store/object-writes';
import { BATCH_LIMITS } from '../../contracts/objects';
import { png, testServer } from '../testing';
import { blankCard } from '../../engine/import/card';

const server = testServer();
// The sweep a removal for good starts is runtime/files/files' to test.
const unswept = { sweep: async () => {} } as unknown as Files;
vi.mock('../files/picture', () => ({ thumbnail: vi.fn(async () => 'data:thumb') }));

// An MP4's box header naming its brand.
const mp4 = () => new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypisom'), ...randomBytes(16)]);
const picture = () => ({ bytes: randomBytes(64), type: 'image/png' });
const bare = (name: string, over: Partial<Character> = {}): Character => ({ card: blankCard(name), folder: null, loreFolders: [], ...over });
const none = { avatar: null, assets: [], lore: [], likeness: null };

async function savedChat(store: ObjectStore, character: string | null = null) {
  const id = crypto.randomUUID();
  await server.hold(store, id);
  await startChat(store, id, { title: null, character, models: {} }, null);
  await appendUserMessage(store, id, { id: crypto.randomUUID(), text: '안녕' });
  // The summary follows unawaited, and none is written while a later write to the chat is still pending.
  await store.projections.save(id);
  return id;
}

describe('importCharacter', () => {
  it('gives the lorebook folders ids, and each entry its folder by id', async () => {
    const { store, files } = await server.account();
    const entry = (name: string, folder: number | null) => ({ name, folder }) as LoreEntry;
    const saved = await importCharacter(store, files, { card: { name: '루나' } as Card, lore: [entry('등대', 1), entry('항구', null)], loreFolders: ['마을', '바다'], assets: [] }, null, () => {});
    const id = saved.ok ? saved.data.id : '';
    const character = store.get('character', id)!.value;
    expect(character.folder).toBeNull();
    expect(character.loreFolders.map((folder) => folder.name)).toEqual(['마을', '바다']);
    const folderOf = Object.fromEntries(store.children('lore', id).map((lore) => [lore.value.name, lore.value.folder]));
    expect(folderOf).toEqual({ 등대: character.loreFolders[1]!.id, 항구: null });
  });

  it('stores the picture and each asset a picture or video, once however often it appears, and counts the others', async () => {
    const { store, files } = await server.account();
    const [smile, clip, image] = [png(), mp4(), picture()];
    const assets = [
      { name: 'smile', read: async () => smile },
      { name: 'grin', read: async () => smile },
      { name: 'clip', read: async () => clip },
      { name: 'notes', read: async () => randomBytes(8) },
      { name: 'lost', read: async () => null },
    ];
    const steps: string[] = [];
    const saved = await importCharacter(store, files, { card: { name: '루나' } as Card, lore: [], loreFolders: [], assets }, image, (step) => steps.push(step.kind));
    expect(saved).toMatchObject({ ok: true, data: { unsupported: [{ kind: 'missing-asset', count: 1 }, { kind: 'unsupported-file', count: 1 }], faceless: false } });
    const id = saved.ok ? saved.data.id : '';
    const stored = store.children('asset', id).map(({ value }) => value);
    expect(stored.map(({ name, type, size }) => [name, type, size])).toEqual([
      ['smile', 'image/png', smile.length],
      ['grin', 'image/png', smile.length],
      ['clip', 'video/mp4', clip.length],
    ]);
    expect(stored[0]!.file).toEqual(stored[1]!.file);
    expect(await files.read(stored[0]!.file)).toEqual({ ok: true, data: smile });
    const avatar = store.children('avatar', id)[0]!.value;
    expect(await files.read(avatar.file)).toEqual({ ok: true, data: image.bytes });
    expect(new Set(steps)).toEqual(new Set(['picture', 'assets', 'saving']));
  });

  it('leaves out a picture the operator blocked or a video past the picture cap, counted, and keeps the rest of the bot', async () => {
    const { store } = await server.account();
    const [blocked, over, kept] = [png(), mp4(), png()];
    const refusals = new Map([[(await sealFile(blocked)).ref.id, 'file-blocked'], [(await sealFile(over)).ref.id, 'files-full']]);
    const files = new Files(serverBackend(async <T,>(...args: Parameters<typeof api>) => {
      const error = args[0] === 'PUT' ? refusals.get(args[1].slice('files/'.length)) : undefined;
      return error ? { ok: false as const, error } : api<T>(...args);
    }), store);
    const assets = [
      { name: 'taken', read: async () => blocked },
      { name: 'over', read: async () => over },
      { name: 'smile', read: async () => kept },
    ];
    const saved = await importCharacter(store, files, { card: { name: '루나' } as Card, lore: [], loreFolders: [], assets }, null, () => {});
    expect(saved).toMatchObject({ ok: true, data: { unsupported: [{ kind: 'refused-picture', count: 1 }, { kind: 'refused-video', count: 1 }] } });
    expect(store.children('asset', saved.ok ? saved.data.id : '').map(({ value }) => value.name)).toEqual(['smile']);
  });

  it('owns thumbnail failures and upload refusals in faceless while an absent source picture is not a failure', async () => {
    const { store, files } = await server.account();
    const card = { card: blankCard('루나'), lore: [], loreFolders: [], assets: [] };
    const missing = await importCharacter(store, files, card, null, () => {});
    expect(missing).toMatchObject({ ok: true, data: { faceless: false } });

    vi.mocked(thumbnail).mockRejectedValueOnce(new Error('unreadable picture'));
    const unreadable = await importCharacter(store, files, card, picture(), () => {});
    expect(unreadable).toMatchObject({ ok: true, data: { faceless: true } });
    const refused = new Files(serverBackend(async <T,>(...args: Parameters<typeof api>) => args[0] === 'PUT' ? { ok: false as const, error: 'too-large' } : api<T>(...args)), store);
    expect(await importCharacter(store, refused, card, picture(), () => {})).toMatchObject({ ok: true, data: { faceless: true } });
    expect(store.list('avatar')).toEqual([]);
    expect(store.list('character')).toHaveLength(3);
  });
});

describe('createCharacter', () => {
  it('shows the blank character under its id before the write is answered, so its page opens at once, dated for 최근', async () => {
    const { store } = await server.account();
    const id = crypto.randomUUID();
    const saving = createCharacter(store, '새 캐릭터', id);
    expect(store.get('character', id)?.value).toEqual({ ...bare('새 캐릭터'), changed: expect.any(Number) });
    expect(await saving).toEqual({ ok: true, data: id });
  });
});

describe('setAvatar', () => {
  it('rewrites a copy’s avatar in place while the original keeps the file they shared, and gives one to a character without', async () => {
    const { store, files } = await server.account();
    const card = { card: blankCard('루나'), lore: [], loreFolders: [], assets: [] };
    const first = picture();
    const imported = await importCharacter(store, files, card, first, () => {});
    const original = imported.ok ? imported.data.id : '';
    const copied = await copyCharacter(store, original, '루나 2', () => {});
    const copy = copied.ok ? copied.data : '';
    const [held] = store.children('avatar', copy);
    const next = png();
    vi.mocked(thumbnail).mockResolvedValueOnce('data:next');
    expect(await setAvatar(store, files, copy, next)).toMatchObject({ ok: true, data: { id: held!.id, value: { type: 'image/png', size: next.length, thumb: 'data:next' } } });
    const [changed, ...more] = store.children('avatar', copy);
    expect(more).toEqual([]);
    expect(await files.read(changed!.value.file)).toEqual({ ok: true, data: next });
    const kept = store.children('avatar', original)[0]!.value;
    expect(kept).toEqual(held!.value);
    expect(await files.read(kept.file)).toEqual({ ok: true, data: first.bytes });

    const faceless = await importCharacter(store, files, card, null, () => {});
    const id = faceless.ok ? faceless.data.id : '';
    expect(await setAvatar(store, files, id, randomBytes(64))).toEqual({ ok: false, error: 'picture-unreadable' });
    const given = await setAvatar(store, files, id, next);
    expect(given.ok && given.data.parent).toBe(id);
    expect(store.children('avatar', id).map(({ value }) => value.file)).toEqual([changed!.value.file]);
  });

  it('answers a refused upload as picture-refused and leaves the avatar as it was', async () => {
    const { store, files } = await server.account();
    const imported = await importCharacter(store, files, { card: blankCard('루나'), lore: [], loreFolders: [], assets: [] }, picture(), () => {});
    const id = imported.ok ? imported.data.id : '';
    const before = store.children('avatar', id);
    const refused = new Files(serverBackend(async <T,>(...args: Parameters<typeof api>) => args[0] === 'PUT' ? { ok: false as const, error: 'files-full' } : api<T>(...args)), store);
    expect(await setAvatar(store, refused, id, png())).toEqual({ ok: false, error: 'picture-refused' });
    expect(store.children('avatar', id)).toEqual(before);
  });
});

describe('addAssets', () => {
  it('stores each picked picture under its file name without the extension, and counts a file that is no picture', async () => {
    const { store, files } = await server.account();
    const imported = await importCharacter(store, files, { card: blankCard('루나'), lore: [], loreFolders: [], assets: [] }, null, () => {});
    const id = imported.ok ? imported.data.id : '';
    const smile = png();
    expect(await addAssets(store, files, id, [new File([smile], 'smile.happy.png'), new File([randomBytes(16)], 'notes.txt')])).toEqual({ ok: true, data: { added: 1, unsupported: [{ kind: 'unsupported-file', count: 1 }] } });
    const [asset, ...more] = store.children('asset', id);
    expect(more).toEqual([]);
    expect(asset!.value).toMatchObject({ name: 'smile.happy', type: 'image/png', size: smile.length });
    expect(await files.read(asset!.value.file)).toEqual({ ok: true, data: smile });
  });

  it('stores backgrounds as their own use, pictures only', async () => {
    const { store, files } = await server.account();
    const imported = await importCharacter(store, files, { card: blankCard('루나'), lore: [], loreFolders: [], assets: [] }, null, () => {});
    const id = imported.ok ? imported.data.id : '';
    expect(await addAssets(store, files, id, [new File([png()], 'night.png'), new File([mp4()], 'dance.mp4')], 'background')).toEqual({ ok: true, data: { added: 1, unsupported: [{ kind: 'unsupported-file', count: 1 }] } });
    const [night] = store.children('asset', id);
    expect(night!.value).toMatchObject({ name: 'night', type: 'image/png', use: 'background' });
    expect(await replaceAsset(store, files, night!.id, mp4())).toEqual({ ok: false, error: 'picture-unreadable' });
  });

  it('removes several assets in one write and brings them back as they were', async () => {
    const { store, files } = await server.account();
    const imported = await importCharacter(store, files, { card: blankCard('루나'), lore: [], loreFolders: [], assets: [] }, null, () => {});
    const id = imported.ok ? imported.data.id : '';
    await addAssets(store, files, id, [new File([png()], 'a.png'), new File([png()], 'b.png'), new File([png()], 'c.png')]);
    const before = store.children('asset', id);
    const removed = await removeAssets(store, before.slice(0, 2).map(({ id }) => id));
    expect(store.children('asset', id).map(({ value }) => value.name)).toEqual([before[2]!.value.name]);
    expect(await restoreAssets(store, removed.ok ? removed.data : [])).toEqual({ ok: true, data: null });
    expect(store.children('asset', id).map(({ id, value }) => ({ id, value })).toSorted((a, b) => a.value.name.localeCompare(b.value.name))).toEqual(before.map(({ id, value }) => ({ id, value })).toSorted((a, b) => a.value.name.localeCompare(b.value.name)));
  });

  it('replaces an asset’s picture under the same id and name, and leaves it as it was for a file that is no picture', async () => {
    const { store, files } = await server.account();
    const imported = await importCharacter(store, files, { card: blankCard('루나'), lore: [], loreFolders: [], assets: [] }, null, () => {});
    const id = imported.ok ? imported.data.id : '';
    await addAssets(store, files, id, [new File([png()], 'smile.png')]);
    const [held] = store.children('asset', id);
    expect(await replaceAsset(store, files, held!.id, randomBytes(16))).toEqual({ ok: false, error: 'picture-unreadable' });
    const next = png();
    expect(await replaceAsset(store, files, held!.id, next)).toMatchObject({ ok: true, data: { id: held!.id, value: { name: 'smile', size: next.length } } });
    expect(await files.read(store.children('asset', id)[0]!.value.file)).toEqual({ ok: true, data: next });
  });
});

describe('addStarter', () => {
  it('makes her once at her fixed ids, with her description, greeting and picture', async () => {
    const { store, files } = await server.account();
    const bytes = png();
    const starter = { name: '아린', description: '숲지기', greeting: '살폈다.', picture: async () => bytes };
    expect(await addStarter(store, files, starter)).toEqual({ ok: true, data: { id: STARTER_CHARACTER_ID, created: true } });
    expect(store.get('character', STARTER_CHARACTER_ID)!.value.card).toMatchObject({ name: '아린', description: '숲지기', greetings: ['살폈다.'] });
    await vi.waitFor(() => expect(store.get('avatar', STARTER_AVATAR_ID)?.parent).toBe(STARTER_CHARACTER_ID));
    expect(await files.read(store.get('avatar', STARTER_AVATAR_ID)!.value.file)).toEqual({ ok: true, data: bytes });

    await markDeleted(store, 'character', STARTER_CHARACTER_ID, Date.now());
    expect(await addStarter(store, files, { ...starter, name: '다른 이름' })).toEqual({ ok: true, data: { id: STARTER_CHARACTER_ID, created: false } });
    expect(store.get('character', STARTER_CHARACTER_ID)!.value).toMatchObject({ card: { name: '아린' }, deleted: expect.any(Number) });
  });

  it('leaves her without a picture that does not load', async () => {
    const { store, files } = await server.account();
    expect((await addStarter(store, files, { name: '아린', description: '', greeting: '', picture: () => Promise.reject(new Error('offline')) })).ok).toBe(true);
    expect(store.children('avatar', STARTER_CHARACTER_ID)).toEqual([]);
  });
});

describe('addCharacter', () => {
  it('sends a batch over one request with its chat roots in the character’s request', async () => {
    const { store } = await server.account();
    const id = crypto.randomUUID();
    const roots = Array.from({ length: 2 }, (): Write => ({ type: 'create', kind: 'chat', id: crypto.randomUUID(), parent: null, value: { title: null, character: id, models: {} } }));
    const lore = Array.from({ length: BATCH_LIMITS.items - roots.length }, (_, index) => ({ name: `lore ${index}` }) as Lore);
    const requests = vi.spyOn(globalThis, 'fetch');
    expect((await addCharacter(store, bare('루나'), { ...none, lore }, () => {}, { id, chats: roots })).ok).toBe(true);
    const batches = requests.mock.calls.filter(([url]) => url === '/api/objects/batch').map(([, init]) => (JSON.parse(init!.body as string) as { writes: { id: string }[] }).writes.map((write) => write.id));
    expect(batches).toHaveLength(2);
    expect(batches.at(-1)!.slice(-3)).toEqual([...roots.map((root) => root.id), id]);
  });
});

describe('copyCharacter', () => {
  it('copies the card under its new name with the lorebook, the picture and the 삽화 profiles, and remembers the origin', async () => {
    const { store, files } = await server.account();
    const luna: Character = { card: { name: '루나' } as Card, folder: 'f', loreFolders: [{ id: 'town', name: '마을' }] };
    const entry = { name: '등대', content: '폭풍 치는 밤의 등대', folder: 'town' } as Lore;
    const saved = await importCharacter(store, files, { card: luna.card, lore: [], loreFolders: [], assets: [{ name: 'smile', read: async () => png() }] }, picture(), () => {});
    const imported = saved.ok ? saved.data.id : '';
    const [avatar] = store.children('avatar', imported).map(({ value }) => value);
    const assets = store.children('asset', imported).map(({ value }) => value);
    const likeness = { portraits: [{ name: '루나', aliases: [], look: 'girl', outfits: [], artist: '', source: 'text' as const }], at: 1, receipt: null };
    const original = await addCharacter(store, luna, { avatar: avatar!, assets, lore: [entry], likeness }, () => {});
    const id = original.ok ? original.data : '';

    const copied = await copyCharacter(store, id, '루나 (사본)', () => {});
    const copy = copied.ok ? copied.data : '';
    expect(store.get('character', copy)?.value).toEqual({ ...luna, card: { ...luna.card, name: '루나 (사본)' }, origin: { id, name: '루나' }, changed: expect.any(Number) });
    expect(store.children('lore', copy).map((lore) => lore.value)).toEqual([entry]);
    expect(store.children('avatar', copy).map(({ value }) => value)).toEqual([avatar]);
    expect(store.children('asset', copy).map(({ value }) => value)).toEqual(assets);
    expect(store.get('likeness', likenessId(copy))).toMatchObject({ parent: copy, value: likeness });
  });
});

describe('purgeExpired', () => {
  it('removes a character deleted a week ago with everything it owns, and keeps one deleted since', async () => {
    const { store, files } = await server.account();
    const now = Date.now();
    const saved = await importCharacter(store, files, { card: blankCard('old'), lore: [{ name: 'lore', folder: null } as LoreEntry], loreFolders: [], assets: [{ name: 'smile', read: async () => png() }] }, picture(), () => {});
    const expired = saved.ok ? saved.data.id : '';
    await setDeleted(store, expired, now - KEEP_DELETED);
    await addCharacter(store, bare('recent', { deleted: now - 1000 }), none, () => {});
    const chat = await store.create('chat', { title: null, character: expired, models: {} });
    await store.create('entry', { type: 'message', role: 'user', at: now, text: '안녕', receipt: null }, { parent: chat.ok ? chat.data.id : '' });

    await server.hold(store, chat.ok ? chat.data.id : '');
    await purgeExpired(store, unswept, now, new AbortController().signal);
    expect(store.list('character').map((kept) => kept.value.card.name)).toEqual(['recent']);
    expect([store.list('chat'), store.children('entry', chat.ok ? chat.data.id : ''), store.list('lore'), store.list('avatar'), store.list('asset')].map((left) => left.length)).toEqual([0, 0, 0, 0, 0]);
  });

  it('leaves a character another device brought back since this one listed it, with its chats', async () => {
    const { store, open } = await server.account();
    const now = Date.now();
    const added = await addCharacter(store, bare('루나', { deleted: now - KEEP_DELETED }), none, () => {});
    const id = added.ok ? added.data : '';
    const chat = await store.create('chat', { title: null, character: id, models: {} });
    const other = await open();
    await other.pull();
    await setDeleted(other, id, null);

    await purgeExpired(store, unswept, now, new AbortController().signal);
    expect([store.get('character', id)?.value.deleted, store.get('chat', chat.ok ? chat.data.id : '')?.id]).toEqual([undefined, chat.ok ? chat.data.id : '']);
  });

  it('removes a prompt deleted a week ago and keeps a persona deleted since', async () => {
    const { store } = await server.account();
    const now = Date.now();
    const prompt = await store.create('prompt', { name: '옛', blocks: [], toggles: [], authorNote: '', models: {}, deleted: now - KEEP_DELETED });
    await store.create('persona', { name: '린', description: '', picture: null, deleted: now - 1000 });

    await purgeExpired(store, unswept, now, new AbortController().signal);
    expect([store.get('prompt', prompt.ok ? prompt.data.id : ''), store.list('persona').map(({ value }) => value.name)]).toEqual([null, ['린']]);
  });

  it('finishes a removal begun before, however long the character has left', async () => {
    const { store } = await server.account();
    const now = Date.now();
    await addCharacter(store, bare('루나', { deleted: now, purging: true }), { ...none, lore: [{ name: 'lore' } as Lore] }, () => {});

    await purgeExpired(store, unswept, now, new AbortController().signal);
    expect([store.list('character'), store.list('lore')].map((left) => left.length)).toEqual([0, 0]);
  });

  it('removes a chat deleted a week ago with all it owns (its cache print too), which the account no longer counts, and keeps one deleted since', async () => {
    const { accountId, store, files } = await server.account();
    let bytes = 0;
    holdAccount(accountId, (heard) => { if (heard.kind === 'bytes') bytes = heard.bytes; });
    const expired = await savedChat(store);
    await store.create('memory', { records: [], chapters: [], state: [], threads: [{ id: 't', text: '등대', opened: null }] }, { id: memoryId(expired), parent: expired });
    await store.create('cacheprint', { call: 'r', connection: 'c', account: null, model: 'm', messages: [{ role: 'user', hash: 'h', tokens: 1, from: { kind: 'block', name: null, slot: 'chat' }, point: true }] }, { id: cachePrintId(expired), parent: expired });
    await store.create('stream', { calibration: unavailableCalibration('historical'), key: {}, call: { connection: 'c', source: 'c', model: 'm', modelName: 'm' }, at: 0, result: 'r', for: { kind: 'reply', message: null, replaces: null, continues: null } }, { parent: expired });
    const scene = { paragraph: 0, shape: 'square' as const, setting: '', framing: '', characters: [] };
    const saved = await files.save([new Uint8Array(1)]);
    if (!saved.ok) throw new Error(saved.error);
    await store.create('illustration', { message: 'm', version: 'v', scene, receipt: null, model: { connection: 'c', model: 'm' }, sent: { prompt: '', negative: '', characters: [], width: 1024, height: 1024, seed: 1 }, file: saved.data[0]!, type: 'image/png', size: 1, at: 0 }, { parent: expired });
    await removeChat(store, expired);
    const now = Date.now() + KEEP_DELETED;
    const recent = await savedChat(store);
    await markDeleted(store, 'chat', recent, now);
    const owned = (chat: string) => (['entry', 'summary', 'memory', 'cacheprint', 'stream', 'illustration'] as const).flatMap((kind) => store.children(kind, chat)).length;
    expect(owned(expired)).toBe(6);
    const before = bytes;

    await purgeExpired(store, unswept, now, new AbortController().signal);
    expect([store.list('chat').map(({ id }) => id), owned(expired), owned(recent)]).toEqual([[recent], 0, 2]);
    expect(bytes).toBeLessThan(before);
  });

  it('finishes a chat’s removal cut short, which can no longer be brought back', async () => {
    const { store } = await server.account();
    const chat = await savedChat(store);
    await removeChat(store, chat);
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url === '/api/objects/batch' && (JSON.parse(init?.body as string) as { writes: { id: string; body: string | null }[] }).writes.some((write) => write.id === chat && write.body === null) ? Promise.resolve(Response.json({ error: 'server-error' }, { status: 500 })) : real(url, init)));
    await purgeExpired(store, unswept, Date.now() + KEEP_DELETED, new AbortController().signal);
    expect([store.get('chat', chat)?.value.purging, store.children('entry', chat).length]).toEqual([true, 0]);
    expect(await restoreChat(store, chat)).toEqual({ ok: false, error: 'gone' });

    vi.stubGlobal('fetch', real);
    await purgeExpired(store, unswept, Date.now(), new AbortController().signal);
    expect(store.list('chat')).toEqual([]);
  });
});

describe('setToggleValues', () => {
  it('keeps values per character and for 캐릭터 없이, and resetToggles drops a character’s', async () => {
    const { store } = await server.account();
    const added = await addCharacter(store, bare('루나'), none, () => {});
    const id = added.ok ? added.data : '';
    await setToggleValues(store, id, { sims: '1' });
    await setToggleValues(store, id, { mode: '2' });
    await setToggleValues(store, null, { sims: '0' });
    expect([store.get('character', id)?.value.toggles, accountSettings(store).toggles]).toEqual([{ sims: '1', mode: '2' }, { sims: '0' }]);
    await resetToggles(store, id);
    expect(store.get('character', id)?.value.toggles).toBeUndefined();
  });
});

describe('setPinnedTogglesSpread', () => {
  it('stores the spread layout and drops the field for the gathered one', async () => {
    const { store } = await server.account();
    await setPinnedTogglesSpread(store, true);
    expect(accountSettings(store).pinnedTogglesSpread).toBe(true);
    await setPinnedTogglesSpread(store, false);
    expect(accountSettings(store)).not.toHaveProperty('pinnedTogglesSpread');
  });
});

describe('hideTool', () => {
  it('lists a hidden tool and drops the field when none is left', async () => {
    const { store } = await server.account();
    await hideTool(store, 'note', true);
    expect(accountSettings(store).hiddenTools).toEqual(['note']);
    await hideTool(store, 'note', false);
    expect(accountSettings(store)).not.toHaveProperty('hiddenTools');
  });
});

describe('setToolOrder', () => {
  it('reorders this chat\'s tools and leaves a plugin only other chats have in its slot', async () => {
    const { store } = await server.account();
    await setToolOrder(store, ['note', 'elsewhere', 'attach']);
    await setToolOrder(store, ['attach', 'note']);
    expect(accountSettings(store).toolOrder).toEqual(['attach', 'elsewhere', 'note']);
  });
});

describe('pinToggle', () => {
  it('keeps pinned keys in pin order, once each, and drops the field with the last', async () => {
    const { store } = await server.account();
    await pinToggle(store, 'sims', true);
    await pinToggle(store, 'mode', true);
    await pinToggle(store, 'sims', true);
    expect(accountSettings(store).pinnedToggles).toEqual(['mode', 'sims']);
    await pinToggle(store, 'mode', false);
    await pinToggle(store, 'sims', false);
    expect(accountSettings(store)).not.toHaveProperty('pinnedToggles');
  });
});

describe('setCardTranslation', () => {
  it('keeps one per text and language, and drops those of texts the card no longer holds', async () => {
    const { store } = await server.account();
    const added = await addCharacter(store, { ...bare('루나'), card: { ...blankCard('루나'), description: 'Old', greetings: ['Hello'] } }, none, () => {});
    const id = added.ok ? added.data : '';
    const made = (text: string) => ({ text, receipt: null, at: 1 });
    await setCardTranslation(store, id, 'Old', 'Korean', made('옛'));
    await setCardTranslation(store, id, 'Hello', 'Korean', made('안녕'));
    await setCardTranslation(store, id, 'Hello', 'Korean', made('안녕하세요'));
    await store.update('character', id, (current) => ({ ...current, card: { ...current.card, description: 'New' } }));
    await setCardTranslation(store, id, 'New', 'Korean', made('새'));
    expect(store.get('character', id)!.value.cardTranslations!.map(({ source, translation }) => [source, translation.text])).toEqual([
      ['Hello', '안녕하세요'],
      ['New', '새'],
    ]);
    expect(cardTranslation(store.get('character', id)!.value, 'Hello', 'Japanese')).toBeUndefined();
  });

  it('keeps a greeting the editor translated from a new chat, and one a chat translated from the editor', async () => {
    const { store } = await server.account();
    const added = await addCharacter(store, { ...bare('루나'), card: { ...blankCard('루나'), greetings: ['<b>Hello</b>'] } }, none, () => {});
    const id = added.ok ? added.data : '';
    await setCardTranslation(store, id, '<b>Hello</b>', 'Korean', { text: '<b>안녕</b>', receipt: null, at: 1 });
    expect(openingTranslation(store.get('character', id)!.value, '<b>Hello</b>', 'Korean')).toBeUndefined();
    await setOpeningTranslation(store, id, '<b>Hello</b>', 'Korean', { text: '안녕', receipt: null, at: 2 });
    const { value } = store.get('character', id)!;
    expect(openingTranslation(value, '<b>Hello</b>', 'Korean')?.text).toBe('안녕');
    expect(cardTranslation(value, '<b>Hello</b>', 'Korean')?.text).toBe('<b>안녕</b>');
  });
});

describe('setPictures', () => {
  it('merges the fields given, and a field set back to its default leaves nothing stored', async () => {
    const { store } = await server.account();
    const added = await addCharacter(store, bare('루나'), none, () => {});
    const id = added.ok ? added.data : '';
    await setPictures(store, id, { peek: 30 });
    await setPictures(store, id, { fold: false, widest: 90 });
    expect(store.get('character', id)?.value.pictures).toEqual({ peek: 30, fold: false, widest: 90 });
    await setPictures(store, id, { peek: undefined, fold: undefined, widest: undefined });
    expect(store.get('character', id)?.value).not.toHaveProperty('pictures');
  });
});

describe('setBackdrop and setLook', () => {
  it('keep a background picture off and its shades, and a preset, and leave nothing stored once set back', async () => {
    const { store } = await server.account();
    const added = await addCharacter(store, bare('루나'), none, () => {});
    const id = added.ok ? added.data : '';
    await setBackdrop(store, id, { off: true, veil: 'low' });
    await setBackdrop(store, id, { blur: 'mid' });
    await setLook(store, id, 'sea');
    expect(store.get('character', id)?.value).toMatchObject({ backdrop: { off: true, veil: 'low', blur: 'mid' }, look: 'sea' });
    await setBackdrop(store, id, { off: undefined, veil: undefined, blur: undefined });
    await setLook(store, id, null);
    expect(store.get('character', id)?.value).not.toHaveProperty('backdrop');
    expect(store.get('character', id)?.value).not.toHaveProperty('look');
  });
});

describe('purgeNow', () => {
  it('leaves the character in place when a removal fails midway, past bringing back, and finishes when tried again', async () => {
    const { store, open } = await server.account();
    const added = await addCharacter(store, bare('루나', { deleted: Date.now() }), { ...none, lore: [{ name: 'lore' } as Lore] }, () => {});
    const id = added.ok ? added.data : '';
    const chat = await store.create('chat', { title: null, character: id, models: {} });
    const chatId = chat.ok ? chat.data.id : '';
    await store.create('entry', { type: 'message', role: 'user', at: 1, text: '안녕', receipt: null }, { parent: chatId });

    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url === '/api/objects/batch' && (JSON.parse(init?.body as string) as { writes: { id: string; body: string | null }[] }).writes.some((write) => write.id === chatId && write.body === null) ? Promise.resolve(Response.json({ error: 'server-error' }, { status: 500 })) : real(url, init)));
    expect(await purgeNow(store, unswept, 'character', id, () => {})).toEqual({ ok: false, error: 'server-error' });
    const other = await open();
    await other.pull();
    expect([other.get('character', id), other.get('chat', chatId)].map((kept) => kept?.id)).toEqual([id, chatId]);
    await server.hold(other, chatId);
    expect([other.children('entry', chatId), other.list('lore')].map((left) => left.length)).toEqual([0, 0]);
    expect(await setDeleted(other, id, null)).toEqual({ ok: false, error: 'gone' });

    vi.stubGlobal('fetch', real);
    const steps: [number, number][] = [];
    expect(await purgeNow(store, unswept, 'character', id, (removed, total) => steps.push([removed, total]))).toEqual({ ok: true, data: null });
    expect(steps).toEqual([
      [0, 3],
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
    expect([store.list('character'), store.list('chat')].map((left) => left.length)).toEqual([0, 0]);
  });

  it("takes its chat folders with it, and leaves another's and 캐릭터 없이's", async () => {
    const { store } = await server.account();
    const [gone, other] = await Promise.all([addCharacter(store, bare('루나', { deleted: Date.now() }), none, () => {}), addCharacter(store, bare('미라'), none, () => {})]);
    const [id, kept] = [gone.ok ? gone.data : '', other.ok ? other.data : ''];
    for (const character of [id, kept, null]) await createFolder(store, { chats: character }, '모험', null);

    expect(await purgeNow(store, unswept, 'character', id, () => {})).toEqual({ ok: true, data: null });
    expect(store.list('folder').map(({ value }) => value.of === 'chat' && value.character)).toEqual([kept, null]);
  });

  it('takes its deleted chats with it, their messages included', async () => {
    const { store } = await server.account();
    const added = await addCharacter(store, bare('루나', { deleted: Date.now() }), none, () => {});
    const id = added.ok ? added.data : '';
    const chat = await savedChat(store, id);
    await removeChat(store, chat);

    expect(await purgeNow(store, unswept, 'character', id, () => {})).toEqual({ ok: true, data: null });
    expect([store.list('chat'), store.children('entry', chat)].map((left) => left.length)).toEqual([0, 0]);
  });

  it('removes a deleted chat with its messages and leaves its character, and refuses a chat not deleted', async () => {
    const { store } = await server.account();
    const added = await addCharacter(store, bare('루나'), none, () => {});
    const id = added.ok ? added.data : '';
    const [binned, kept] = [await savedChat(store, id), await savedChat(store, id)];
    await removeChat(store, binned);

    expect(await purgeNow(store, unswept, 'chat', kept, () => {})).toEqual({ ok: false, error: 'gone' });
    expect(await purgeNow(store, unswept, 'chat', binned, () => {})).toEqual({ ok: true, data: null });
    expect([store.list('chat').map((chat) => chat.id), store.children('entry', binned).length, store.get('character', id)?.id]).toEqual([[kept], 0, id]);
  });
});

describe('translation switches', () => {
  it('are shared by every chat until a character is changed, which keeps its own from then on and follows the shared ones again on reset', async () => {
    const { store } = await server.account();
    const [id, sol] = await Promise.all([store.create('character', bare('루나')), store.create('character', bare('솔'))]).then((made) => made.map((each) => (each.ok ? each.data.id : ''))) as [string, string];
    await setTranslate(store, null, { replyLanguage: 'Japanese', input: true });
    expect(translateSwitches(store, id)).toMatchObject({ own: false, input: true, replyLanguage: 'Japanese' });
    await setTranslate(store, id, { replies: true });
    await setTranslate(store, id, { input: false });
    expect(translateSwitches(store, id)).toMatchObject({ own: true, replies: true, input: false, replyLanguage: 'Japanese' });
    expect([translateSwitches(store, sol), translateSwitches(store, null)]).toMatchObject([{ own: false, replies: false, input: true }, { own: false, replies: false, input: true }]);
    await followShared(store, id, 'translate');
    await setTranslate(store, null, { replyLanguage: 'English' });
    expect(translateSwitches(store, id)).toMatchObject({ own: false, replies: false, input: true, replyLanguage: 'English' });
    expect(store.get('character', id)!.value).not.toHaveProperty('ownTranslate');
  });

  it('read ofSource off until it is set, where the other switches are set: shared, or a character’s own', async () => {
    const { store } = await server.account();
    const made = await store.create('character', bare('루나'));
    const luna = made.ok ? made.data.id : '';
    expect(translateSwitches(store, null).ofSource).toBe(false);
    await setTranslate(store, luna, { ofSource: true });
    expect([translateSwitches(store, luna).ofSource, translateSwitches(store, null).ofSource]).toEqual([true, false]);
    expect(store.get('character', luna)!.value.ownTranslate).toMatchObject({ ofSource: true });
  });
});

describe('삽화 switches', () => {
  it('start with auto and spend off, are shared by every chat and 캐릭터 없이, and a character’s own replaces them once it is changed', async () => {
    const { store } = await server.account();
    const [luna, sol] = await Promise.all([store.create('character', bare('루나')), store.create('character', bare('솔'))]).then((made) => made.map((each) => (each.ok ? each.data.id : '')));
    expect([illustrateSwitches(store, luna!), illustrateSwitches(store, null)]).toEqual([{ auto: false, spend: false, ladder: [], pov: false, comic: false, own: false }, { auto: false, spend: false, ladder: [], pov: false, comic: false, own: false }]);

    const model = { connection: 'c', model: 'nai-diffusion-5' };
    await setIllustrate(store, null, { auto: true, spend: false, model });
    expect([illustrateSwitches(store, sol!), illustrateSwitches(store, null)]).toEqual([{ auto: true, spend: false, ladder: [], pov: false, comic: false, model, own: false }, { auto: true, spend: false, ladder: [], pov: false, comic: false, model, own: false }]);
    await setIllustrate(store, luna!, { prompt: 'p', model: undefined });
    expect([illustrateSwitches(store, luna!), illustrateSwitches(store, sol!)]).toEqual([{ auto: true, spend: false, ladder: [], pov: false, comic: false, prompt: 'p', own: true }, { auto: true, spend: false, ladder: [], pov: false, comic: false, model, own: false }]);
    await followShared(store, luna!, 'illustrate');
    expect(illustrateSwitches(store, luna!)).toEqual({ auto: true, spend: false, ladder: [], pov: false, comic: false, model, own: false });
  });
});

describe('음성 voices', () => {
  it("read a character's own over the shared ones whether or not it keeps its own switches, the 서술 목소리 absent where none is picked", async () => {
    const { store } = await server.account();
    const [luna, sol] = await Promise.all([store.create('character', bare('루나')), store.create('character', bare('솔'))]).then((made) => made.map((each) => (each.ok ? each.data.id : '')));
    const shared = { connection: 'c', id: 'shared', name: 'Ari' };
    const own = { connection: 'c', id: 'own', name: 'Bo' };
    const narrator = { connection: 'c', id: 'narrator', name: 'Cy' };
    await setVoices(store, null, { voice: shared });
    expect([speechSwitches(store, luna!), speechSwitches(store, null)]).toMatchObject([{ voice: shared, narrator: undefined }, { voice: shared, narrator: undefined }]);

    await setVoices(store, luna!, { voice: own });
    await setSpeech(store, luna!, { auto: true });
    expect(store.get('character', luna!)!.value.ownSpeech).toEqual({ auto: true });
    expect([speechSwitches(store, luna!), speechSwitches(store, sol!)]).toMatchObject([{ voice: own, narrator: undefined, own: true }, { voice: shared, narrator: undefined, own: false }]);

    await setVoices(store, null, { narrator });
    await followShared(store, luna!, 'speech');
    expect(speechSwitches(store, luna!)).toMatchObject({ voice: own, narrator, own: false, voices: { picked: { voice: own }, defaults: { voice: shared, narrator } } });
    await setVoices(store, luna!, { voice: undefined, narrator: own });
    expect(speechSwitches(store, luna!)).toMatchObject({ voice: shared, narrator: own });
  });

  it("keep a character's 배역 in its order with names trimmed, refuse one unnamed or named twice, and drop it emptied", async () => {
    const { store } = await server.account();
    const made = await store.create('character', bare('루나'));
    if (!made.ok) throw new Error('fixture');
    const luna = made.data.id;
    const voice = { connection: 'c', id: 'v', name: 'Ari' };
    await setVoices(store, luna, { voice });
    expect(await setRoles(store, luna, [{ name: '  민서 ', voice }, { name: '준호', voice }])).toMatchObject({ ok: true });
    expect(store.get('character', luna)!.value.voices).toEqual({ voice, roles: [{ name: '민서', voice }, { name: '준호', voice }] });
    expect(speechSwitches(store, luna)).toMatchObject({ voice, roles: [{ name: '민서' }, { name: '준호' }] });

    expect(await setRoles(store, luna, [{ name: ' ', voice }])).toEqual({ ok: false, error: 'unnamed' });
    expect(await setRoles(store, luna, [{ name: '민서', voice }, { name: '민서 ', voice }])).toEqual({ ok: false, error: 'named-twice' });
    expect(await setRoles(store, luna, Array.from({ length: 255 }, (_, at) => ({ name: `${at}`, voice })))).toEqual({ ok: false, error: 'too-many' });
    expect(store.get('character', luna)!.value.voices?.roles).toHaveLength(2);

    await setRoles(store, luna, []);
    expect(store.get('character', luna)!.value.voices).toEqual({ voice });
  });
});
