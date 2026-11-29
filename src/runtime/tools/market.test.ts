import { expect, it } from 'vitest';
import { fromBase64 } from '../../base64';
import { readTool } from '../../engine/import/tool';
import { publishTool, readPublished, type Shelved } from '../export/share';
import { agreeToShare } from '../export/share-link';
import { testServer } from '../testing';
import { openListed, readListed, readMarket, readSharedPicture, unlistPlugin } from './market';
import { importTool } from './store';

const server = testServer();
// The operator the harness signs up.
const username = 'jin';
const PIXEL = fromBase64('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==');
const file = (version: string, author: string) => {
  const read = readTool(new TextEncoder().encode(`//@api 1\n//@name notes\n//@author ${author}\n//@display-name 메모\n//@version ${version}\n//@uses model\nhazelle.on('message', () => {});`));
  if (!read.ok) throw new Error('fixture');
  return read.tool;
};
const shelf = async () => {
  const market = await readMarket(null, { sort: 'received' });
  if (!market.ok) throw new Error(market.error);
  return market.data.rows;
};

it('lists a plugin published onto the shelf, opens it with its page and its earlier versions, and takes it off', async () => {
  const { store, files } = await server.operator();
  await agreeToShare();
  const made = await importTool(store, files, file('1.0', username));
  if (!made.ok) throw new Error(made.error);
  const module = made.data.id;
  const saved = await files.save([PIXEL]);
  if (!saved.ok || !saved.data[0]) throw new Error('fixture');
  const shelved: Shelved = { place: 'badge', line: '  메모를 적어요  ', intro: '채팅 옆에서 메모해요.', pictures: [saved.data[0]] };
  expect(await readPublished(store, module)).toEqual({ ok: true, data: null });

  // A screenshot picked now goes in as its bytes, and is saved as the same file.
  const first = await publishTool(store, files, module, { change: '처음', shelved: { ...shelved, pictures: [PIXEL] } }, username);
  if (!first.ok) throw new Error(first.error);
  const { share, key } = first.data.share.value;
  const [card] = await shelf();
  expect(card).toMatchObject({ id: share, key, name: '메모', line: '메모를 적어요', author: username, official: true, place: 'badge', uses: ['model'], label: '1.0', picture: saved.data[0], version: 1 });
  expect(await readListed(share)).toMatchObject({ ok: true, data: { id: share } });
  const picture = await readSharedPicture({ id: share, operator: false }, card!.picture!);
  expect(picture.ok && picture.data?.type).toBe('image/png');

  await importTool(store, files, file('1.1', username));
  await publishTool(store, files, module, { change: '둘째', shelved: { ...shelved, place: 'page' } }, username);
  const opened = await openListed((await shelf())[0]!);
  if (!opened.ok) throw new Error(opened.error);
  expect(opened.data).toMatchObject({ version: 2, opened: { change: '둘째', shelved: { place: 'page', line: '메모를 적어요', intro: '채팅 옆에서 메모해요.', pictures: [saved.data[0]] }, history: [{ label: '1.0', change: '처음' }] } });
  expect(opened.data.opened.tool.manifest.version).toBe('1.1');
  expect((await readPublished(store, module)).ok).toBe(true);

  expect((await unlistPlugin(share)).ok).toBe(true);
  expect(await shelf()).toEqual([]);
  await publishTool(store, files, module, { change: '', shelved }, username);
  expect(await shelf()).toHaveLength(1);
  await publishTool(store, files, module, { change: '', shelved: null }, username);
  expect(await shelf()).toEqual([]);
});

it('refuses a listed plugin whose file names an author other than the account that listed it', async () => {
  const { store, files } = await server.operator();
  await agreeToShare();
  const made = await importTool(store, files, file('1.0', 'someone-else'));
  if (!made.ok) throw new Error(made.error);
  // What a changed client could send: the app refuses to publish another author's file.
  const published = await publishTool(store, files, made.data.id, { change: '', shelved: { place: 'badge', line: '', intro: '', pictures: [] } }, 'someone-else');
  expect(published.ok).toBe(true);
  const [card] = await shelf();
  expect(card).toMatchObject({ author: username });
  expect(await openListed(card!)).toEqual({ ok: false, error: 'not-author' });
});
