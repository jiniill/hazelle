import { describe, expect, it } from 'vitest';
import { readTool } from '../../engine/import/tool';
import { toolId } from '../../model/tool';
import { openVersion, publishTool } from '../export/share';
import { api } from '../api';
import { agreeToShare, cutShare, readShareState } from '../export/share-link';
import { saveTool } from '../import/save';
import { testServer } from '../testing';
import { setService } from '../service/admin';
import { heldElsewhere, readUpdate, updateTool } from './source';
import { importTool, undoToolImport } from './store';

const server = testServer();
const file = (version: string, author = 'jin') => {
  const read = readTool(new TextEncoder().encode(`//@api 1\n//@name notes\n//@author ${author}\n//@version ${version}\nhazelle.on('message', () => {});`));
  if (!read.ok) throw new Error('fixture');
  return read.tool;
};
const live = async (share: string) => {
  const state = await readShareState(share);
  if (!state.ok || state.data.state !== 'live') throw new Error('not live');
  return state.data;
};

// jin publishes 1.0 then 1.1 under one link; the versions are opened as a taker would, signed out.
async function published() {
  const account = await server.operator();
  const { store, files } = account;
  await setService({ signupCap: 2, accountBytesCap: null, accountFileBytesCap: null });
  await agreeToShare();
  const made = await importTool(store, files, file('1.0'));
  if (!made.ok) throw new Error(made.error);
  const module = made.data.id;
  const first = await publishTool(store, files, module, { change: '처음', shelved: null }, 'jin');
  if (!first.ok) throw new Error(first.error);
  const { share, key } = first.data.share.value;
  const one = await openVersion({ id: share, operator: false }, (await live(share)).manifest, key);
  await importTool(store, files, file('1.1'));
  const second = await publishTool(store, files, module, { change: '  둘째  ', shelved: null }, 'jin');
  return { account, store, files, module, share, key, one, second };
}

describe('a plugin taken from a link', () => {
  it('is published only by its author, never a RisuAI one, and opens as the file with its line', async () => {
    const { store, files, module, share, key, one, second } = await published();
    expect(one.ok && one.data.kind === 'plugin' && [one.data.tool.manifest.version, one.data.change]).toEqual(['1.0', '처음']);
    expect(second.ok && [second.data.share.value.share, second.data.version]).toEqual([share, 2]);
    expect(store.children('share', module)).toHaveLength(1);
    const latest = await openVersion({ id: share, operator: false }, (await live(share)).manifest, key);
    expect(latest.ok && latest.data.kind === 'plugin' && [latest.data.tool.manifest.version, latest.data.change]).toEqual(['1.1', '둘째']);
    expect(await publishTool(store, files, module, { change: '', shelved: null }, 'mina')).toEqual({ ok: false, error: 'not-author' });
    await store.update('tool', toolId(module), (current) => ({ ...current, manifest: { ...current.manifest, risu: { verdict: 'all', missing: [], hosts: [] } } }));
    expect(await publishTool(store, files, module, { change: '', shelved: null }, 'jin')).toEqual({ ok: false, error: 'not-native' });
  });

  it('remembers its link, updates with the version found and goes back, and tells code changed here', async () => {
    const { share, key, one } = await published();
    if (!one.ok || one.data.kind !== 'plugin') throw new Error('fixture');
    const { store, files } = await server.account('taker');
    expect(heldElsewhere(store, one.data.tool, share)).toBeNull();
    const taken = await saveTool({ store, files }, one.data.tool, null, { share, key, version: 1 });
    if (!taken.ok) throw new Error(taken.error);
    const module = taken.data.saved.id;
    const tool = () => store.get('tool', toolId(module))!.value;
    expect(tool().source).toEqual({ share, key, version: 1, file: tool().file.id });
    expect(heldElsewhere(store, one.data.tool, share)).toBeNull();
    expect(heldElsewhere(store, one.data.tool, 'another')?.parent).toBe(module);

    const found = await readUpdate(store, module);
    if (found?.kind !== 'newer') throw new Error(found?.kind);
    expect([found.version, found.tool.manifest.version, found.change, found.changed]).toEqual([2, '1.1', '둘째', false]);
    const updated = await updateTool(store, files, module, found);
    if (!updated.ok || !updated.data.previous) throw new Error('update');
    expect([tool().manifest.version, tool().source?.version]).toEqual(['1.1', 2]);
    expect(await readUpdate(store, module)).toEqual({ kind: 'current' });
    await undoToolImport(store, module, updated.data.previous, updated.data.answered);
    expect([tool().manifest.version, tool().source?.version]).toEqual(['1.0', 1]);

    // A file imported over it keeps the link and is told from what was taken.
    await importTool(store, files, file('1.0-mine'));
    expect(tool().source?.share).toBe(share);
    expect(await readUpdate(store, module)).toMatchObject({ kind: 'newer', changed: true });
  });

  const taker = async (author: Awaited<ReturnType<typeof published>>) => {
    if (!author.one.ok || author.one.data.kind !== 'plugin') throw new Error('fixture');
    const { share, key } = author;
    const account = await server.account('taker');
    const taken = await saveTool(account, author.one.data.tool, null, { share, key, version: 2 });
    if (!taken.ok) throw new Error(taken.error);
    return { ...account, module: taken.data.saved.id };
  };

  it('stays on, with no more updates, when its author cuts the link', async () => {
    const author = await published();
    const mine = await taker(author);
    expect(await readUpdate(mine.store, mine.module)).toEqual({ kind: 'current' });
    server.as(author.account);
    expect((await cutShare(author.store, author.share)).ok).toBe(true);
    server.as(mine);
    expect(await readUpdate(mine.store, mine.module)).toEqual({ kind: 'cut' });
    expect(mine.store.get('module', mine.module)!.value.deleted).toBeUndefined();
  });

  it('goes to 휴지통 once when the operator blocks its link, and one from a file is never asked about', async () => {
    const author = await published();
    const mine = await taker(author);
    server.as(author.account);
    expect(await api('POST', `admin/shares/${author.share}/block`, { version: 2, notice: '차단했어요.', suspend: false })).toMatchObject({ ok: true });
    server.as(mine);
    expect(await readUpdate(mine.store, mine.module)).toEqual({ kind: 'removed' });
    expect(mine.store.get('module', mine.module)!.value.deleted).toBeDefined();
    expect(await readUpdate(mine.store, mine.module)).toBeNull();

    const fromFile = await importTool(mine.store, mine.files, file('1.0', 'mina'));
    expect(fromFile.ok && (await readUpdate(mine.store, fromFile.data.id))).toBeNull();
  });
});
