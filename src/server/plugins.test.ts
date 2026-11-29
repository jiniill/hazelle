import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { VISITOR_HEADER } from '../contracts/http';
import type { Listing, Market } from '../contracts/plugins';
import type { MyShares } from '../contracts/shares';
import { sha256Hex } from './http';
import { testApp } from './testing';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => {
  t = await testApp();
});
afterAll(() => t.dispose());
beforeEach(async () => {
  await t.reset();
  await t.env.db.prepare('UPDATE service SET signup_cap = 4').run();
});

let made = 0;
async function stored(cookie: string) {
  const body = new Uint8Array([++made, made >> 8, 7]);
  const id = sha256Hex(body);
  await t.put(`files/${id}`, body, cookie);
  return id;
}

const KEY = 'k'.repeat(43);
const listing = (over: Partial<Listing> = {}): Listing => ({ key: KEY, place: 'badge', uses: [], label: '1.0.0', picture: null, ...over });
type Account = Awaited<ReturnType<typeof t.signUp>>;

async function sharer(name: string): Promise<Account> {
  const account = await t.signUp(name);
  await t.put('shares/consent', undefined, account.cookie);
  return account;
}

// A plugin's link with one picture, listed as given; a listing with a picture names that one.
async function publish(account: Account, name: string, line: string, listed: Listing | null, share?: string) {
  const manifest = await stored(account.cookie);
  const picture = await stored(account.cookie);
  const body = { manifest, files: [picture], cover: { name, creator: 'anyone', line }, listing: listed && { ...listed, picture: listed.picture && { ...listed.picture, id: picture } } };
  const answer = await t.post(share ? `shares/${share}/versions` : 'shares', body, account.cookie);
  return { status: answer.status, id: share ?? ((await answer.json()) as { id: string }).id, picture };
}

const shelf = async (query = '') => (await (await t.get(`plugins${query}`)).json()) as Market;
const names = async (query = '') => (await shelf(query)).plugins.map(({ name }) => name);

it("lists a listed plugin with its account as author, 공식 for the operator's, and the newest version's card", async () => {
  const operator = await sharer('operator');
  const maker = await sharer('maker');
  const own = await publish(operator, 'Official', '공식 플러그인', listing({ uses: ['model'] }));
  const lamp = await publish(maker, 'Lamp', '등불을 켜요', listing({ picture: { id: '', key: KEY } }));
  for (let taken = 0; taken < 3; taken++) await t.raw(`shares/${lamp.id}/received`, { method: 'POST', headers: { 'content-type': 'application/json', [VISITOR_HEADER]: `v${taken}` } });

  const { plugins, next } = await shelf();
  expect(next).toBeNull();
  expect(plugins).toMatchObject([
    { id: own.id, name: 'Official', line: '공식 플러그인', author: 'operator', official: true, uses: ['model'], label: '1.0.0', picture: null, version: 1, key: KEY },
    { id: lamp.id, name: 'Lamp', author: 'maker', official: false, uses: [], place: 'badge', picture: { id: lamp.picture, key: KEY }, received: 3 },
  ]);
  expect(await names('?sort=newest')).toEqual(['Lamp', 'Official']);
  expect(await (await t.get(`plugins/${lamp.id}`)).json()).toMatchObject({ id: lamp.id, name: 'Lamp', author: 'maker' });
  expect((await t.get(`plugins/${(await publish(maker, 'Sealed', '링크로만', null)).id}`)).status).toBe(404);

  const second = await publish(maker, 'Lamp', '더 밝아요', listing({ label: '1.1.0', place: 'page' }), lamp.id);
  expect(second.status).toBe(200);
  expect((await shelf('?author=maker')).plugins).toMatchObject([{ id: lamp.id, line: '더 밝아요', label: '1.1.0', place: 'page', version: 2 }]);
  expect(((await (await t.get('shares/mine', maker.cookie)).json()) as MyShares).shares.map(({ listed }) => listed)).toEqual([false, true]);
});

it('searches name, line and author, filters by place and by no uses, and pages', async () => {
  await sharer('operator');
  const maker = await sharer('maker');
  await publish(maker, 'Lamp', '등불을 켜요', listing());
  await publish(maker, 'Dice 100%', '주사위', listing({ place: 'menu', uses: ['network'] }));
  expect(await names('?q=등불')).toEqual(['Lamp']);
  expect(await names('?q=make')).toHaveLength(2);
  expect(await names('?q=100%25')).toEqual(['Dice 100%']);
  expect(await names('?q=%25')).toEqual(['Dice 100%']);
  expect(await names('?place=menu')).toEqual(['Dice 100%']);
  expect(await names('?plain=1')).toEqual(['Lamp']);
  const first = await shelf('?sort=newest&limit=1');
  expect([first.plugins.map(({ name }) => name), first.next]).toEqual([['Dice 100%'], '1']);
  expect(await names('?sort=newest&limit=1&after=1')).toEqual(['Lamp']);
  expect((await t.get('plugins?sort=best')).status).toBe(400);
  expect((await t.get('plugins?place=nowhere')).status).toBe(400);
});

it('leaves the shelf when unlisted, published without a listing, held or cut, and refuses a listing that is not whole', async () => {
  const operator = await sharer('operator');
  const maker = await sharer('maker');
  const other = await sharer('other');
  const lamp = await publish(maker, 'Lamp', '등불', listing());
  expect((await t.delete(`shares/${lamp.id}/listing`, undefined, other.cookie)).status).toBe(404);
  expect((await t.delete(`shares/${lamp.id}/listing`, undefined, maker.cookie)).status).toBe(204);
  expect(await names()).toEqual([]);

  await publish(maker, 'Lamp', '등불', listing(), lamp.id);
  expect(await names()).toEqual(['Lamp']);
  await publish(maker, 'Lamp', '등불', null, lamp.id);
  expect(await names()).toEqual([]);

  await publish(maker, 'Lamp', '등불', listing(), lamp.id);
  expect((await t.post(`admin/shares/${lamp.id}/hold`, undefined, operator.cookie)).status).toBe(204);
  expect(await names()).toEqual([]);
  expect((await t.post(`admin/shares/${lamp.id}/release`, undefined, operator.cookie)).status).toBe(204);
  expect(await names()).toEqual(['Lamp']);
  expect((await t.delete(`shares/${lamp.id}`, undefined, maker.cookie)).status).toBe(204);
  expect(await names()).toEqual([]);
  expect(await t.env.db.prepare('SELECT COUNT(*) AS n FROM plugin_listings').first('n')).toBe(0);

  const manifest = await stored(maker.cookie);
  const refused = async (body: object) => (await t.post('shares', { manifest, files: [], ...body }, maker.cookie)).status;
  expect(await refused({ cover: null, listing: listing() })).toBe(400);
  expect(await refused({ cover: { name: 'Long', creator: '', line: '가'.repeat(61) }, listing: listing() })).toBe(400);
  expect(await refused({ cover: { name: 'Lamp', creator: '', line: '' }, listing: listing({ place: 'nowhere' as never }) })).toBe(400);
  expect(await refused({ cover: { name: 'Lamp', creator: '', line: '' }, listing: listing({ picture: { id: manifest, key: KEY } }) })).toBe(400);
});
