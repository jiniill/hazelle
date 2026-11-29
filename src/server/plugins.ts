import { Hono } from 'hono';
import { MARKET_PAGE, MARKET_SEARCH, MARKET_SORTS, PLUGIN_PLACES, type ListedPicture, type ListedPlugin, type Market, type MarketSort, type PluginPlace } from '../contracts/plugins';
import { countVisit, fail, type AppEnv } from './http';
import { LIVE } from './shares';

// The plugin shelf: the listed shares that are live, read by anyone. A card's name and line are the share's cover, and
// its author is the share's account, never anything the publish said.

const ORDER: Record<MarketSort, string> = { received: 'official DESC, s.received DESC, publishedAt DESC', newest: 'publishedAt DESC' };
const like = (words: string) => `%${words.replace(/[\\%_]/g, '\\$&')}%`;

type Row = Omit<ListedPlugin, 'official' | 'uses' | 'picture'> & { official: number; uses: string; picture: string | null };

export const plugins = new Hono<AppEnv>();

plugins.get('/', countVisit('reads'), async (c) => {
  const { q = '', place, plain, author, sort = 'received', after = '0', limit = String(MARKET_PAGE) } = c.req.query();
  const from = Number(after);
  const most = Number(limit);
  if (!MARKET_SORTS.includes(sort as MarketSort) || !Number.isSafeInteger(from) || from < 0 || !Number.isSafeInteger(most) || most < 1 || most > MARKET_PAGE) return fail(c, 400, 'bad-input');
  if (q.length > MARKET_SEARCH || (place !== undefined && !PLUGIN_PLACES.includes(place as PluginPlace))) return fail(c, 400, 'bad-input');
  const words = q.trim();
  const { results } = await c.env.db
    .prepare(
      `SELECT s.id, l.key, json_extract(s.cover, '$.name') AS name, json_extract(s.cover, '$.line') AS line, a.username AS author,
         a.id IS (SELECT operator_account FROM installation) AS official, l.place, l.uses, l.label, l.picture, s.received, v.version, v.created_at AS publishedAt
       FROM plugin_listings l JOIN shares s ON s.id = l.share JOIN accounts a ON a.incarnation = s.incarnation
         JOIN share_versions v ON v.share = s.id AND v.version = (SELECT MAX(version) FROM share_versions WHERE share = s.id)
       WHERE ${LIVE} AND s.cover IS NOT NULL
         AND (?1 = '' OR json_extract(s.cover, '$.name') LIKE ?2 ESCAPE '\\' OR json_extract(s.cover, '$.line') LIKE ?2 ESCAPE '\\' OR a.username LIKE ?2 ESCAPE '\\')
         AND (?3 IS NULL OR l.place = ?3) AND (?4 = 0 OR l.uses = '[]') AND (?5 IS NULL OR a.username = ?5)
       ORDER BY ${ORDER[sort as MarketSort]}, s.id LIMIT ?6 OFFSET ?7`,
    )
    .bind(words, like(words), place ?? null, plain === '1' ? 1 : 0, author ?? null, most + 1, from)
    .all<Row>();
  const page = results.slice(0, most).map((row): ListedPlugin => ({ ...row, official: row.official === 1, uses: JSON.parse(row.uses) as string[], picture: row.picture === null ? null : (JSON.parse(row.picture) as ListedPicture) }));
  return c.json({ plugins: page, next: results.length > most ? from + most : null } satisfies Market, 200, { 'cache-control': 'no-store' });
});
