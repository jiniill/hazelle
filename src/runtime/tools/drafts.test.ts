import { expect, it, vi } from 'vitest';
import { identity, readTool, toolSource } from '../../engine/import/tool';
import { toolId } from '../../model/tool';
import { LIMITS } from '../../tool-api/limits';
import { setModuleDeleted } from '../library/modules';
import { testServer } from '../testing';
import { addDraftAsk, applyDraft, applyPreview, blankDraft, copyDraft, createDraft, deleteDraft, draftOfTool, draftsOf, draftState, draftTrial, importFile, installedDiffers, installedFile, restoreDraft, saveDraft, undoFileImport } from './drafts';
import { importTool } from './store';

const server = testServer();
const file = blankDraft('jin');
const text = toolSource(file.identity, file.body);
const ask = { ask: '바꿔 줘', note: '바꿨어요.', model: { connection: 'c', model: 'm' }, cost: null, at: 1 };

it('refuses an oversized UTF-8 file on every draft write without losing its previous body or history', async () => {
  const { store } = await server.account();
  const id = crypto.randomUUID();
  const large = '가'.repeat(Math.ceil(LIMITS.rowBytes.value / 3));
  const fits = 'a'.repeat(LIMITS.rowBytes.value - new TextEncoder().encode(toolSource(file.identity, '')).byteLength);
  const refused = { ok: false, error: 'draft-too-large' };
  expect(await createDraft(store, id, { ...file, body: large })).toEqual(refused);
  expect(store.list('tooldraft')).toEqual([]);
  expect(await createDraft(store, id, { ...file, body: fits })).toEqual({ ok: true, data: null });
  expect(await saveDraft(store, id, { body: large })).toEqual(refused);
  expect(await addDraftAsk(store, id, ask, large)).toEqual(refused);
  expect(store.get('tooldraft', id)!.value).toMatchObject({ body: fits, asks: [] });
});

it('derives all three states from the draft alone, its identity included', () => {
  const draft = { ...file, module: null, applied: null, asks: [], at: 0 };
  expect(draftState(draft)).toBe('unapplied');
  expect(draftState({ ...draft, applied: text })).toBe('applied');
  expect(draftState({ ...draft, applied: text, identity: { ...file.identity, displayName: '새 이름' } })).toBe('differs');
});

it('keeps the latest 30 asks, optionally replaces the body and sorts by edit time rather than revision', async () => {
  const { store } = await server.account();
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  await createDraft(store, first, file);
  await createDraft(store, second, file);
  await store.update('tooldraft', first, (draft) => ({ ...draft, at: 300, asks: Array.from({ length: 30 }, (_, at) => ({ ...ask, at })) }));
  await store.update('tooldraft', second, (draft) => ({ ...draft, at: 100 }));
  expect(draftsOf(store).map(({ id }) => id)).toEqual([first, second]);
  const now = vi.spyOn(Date, 'now').mockReturnValue(500);
  await saveDraft(store, first, { body: 'changed' });
  await addDraftAsk(store, first, { ...ask, at: 30 }, null);
  expect(store.get('tooldraft', first)!.value).toMatchObject({ body: 'changed', at: 500 });
  expect(store.get('tooldraft', first)!.value.asks.map(({ at }) => at)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  await addDraftAsk(store, first, ask, file.body);
  expect(store.get('tooldraft', first)!.value.body).toBe(file.body);
  now.mockRestore();
  expect((await deleteDraft(store, second)).ok).toBe(true);
  expect(store.get('tooldraft', second)).toBeNull();
  expect(await restoreDraft(store, second, { ...file, module: null, applied: null, asks: [], at: 100 })).toEqual({ ok: true, data: null });
  expect(store.get('tooldraft', second)!.value.at).toBe(100);
});

it('applies through the importer, raising an unchanged version once per change, and records the exact applied file', async () => {
  const { store, files } = await server.account();
  const id = crypto.randomUUID();
  await createDraft(store, id, file);
  const current = () => store.get('tooldraft', id)!.value;
  expect(applyPreview(store, current())).toMatchObject({ ok: true, previous: null });
  const installed = await applyDraft(store, files, id);
  if (!installed.ok) throw new Error(installed.error);
  const module = installed.data.id;
  expect(current()).toMatchObject({ module, applied: text });
  expect(await files.read(store.get('tool', toolId(module))!.value.file)).toEqual({ ok: true, data: new TextEncoder().encode(text) });
  await store.update('module', module, (value) => ({ ...value, botModels: true }));
  await saveDraft(store, id, { identity: { ...current().identity, displayName: '바꾼 이름', description: '바꾼 설명' }, body: `//@uses model\n\n${file.body}` });
  expect(applyPreview(store, current())).toMatchObject({ ok: true, manifest: { version: '0.1.1', displayName: '바꾼 이름', description: '바꾼 설명' }, previous: { module, manifest: { version: '0.1.0' } } });
  const updated = await applyDraft(store, files, id);
  expect(updated).toMatchObject({ ok: true, data: { id: module, previous: { manifest: { version: '0.1.0' } } } });
  expect(store.get('module', module)!.value).toMatchObject({ name: '바꾼 이름', description: '바꾼 설명' });
  expect(store.get('module', module)!.value.botModels).toBeUndefined();
  expect(current()).toMatchObject({ identity: { version: '0.1.1' }, applied: toolSource({ ...file.identity, displayName: '바꾼 이름', description: '바꾼 설명', version: '0.1.1' }, `//@uses model\n\n${file.body}`) });
  expect(draftState(current())).toBe('applied');
  expect(applyPreview(store, current())).toMatchObject({ ok: true, manifest: { version: '0.1.1' } });
  await saveDraft(store, id, { identity: { ...current().identity, version: '2.0.0' }, body: file.body });
  expect(applyPreview(store, current())).toMatchObject({ ok: true, manifest: { version: '2.0.0' } });
  await saveDraft(store, id, { identity: { ...current().identity, name: 'renamed' } });
  expect(applyPreview(store, current())).toMatchObject({ ok: true, previous: null });
  const added = await applyDraft(store, files, id);
  expect(added.ok && added.data.id).not.toBe(module);
  expect(store.list('module')).toHaveLength(2);
  await setModuleDeleted(store, module, Date.now());
  await saveDraft(store, id, { identity: { ...current().identity, name: file.identity.name } });
  expect(await applyDraft(store, files, id)).toEqual({ ok: false, error: 'gone' });
});

it('opens the installed file once as identity and body, reuses its edited draft and refuses Risu or oversized plugins, whose file is still read for a test with no draft', async () => {
  const { store, files } = await server.account();
  const read = readTool(new TextEncoder().encode(text));
  if (!read.ok) throw new Error('fixture');
  const installed = await importTool(store, files, read.tool);
  if (!installed.ok) throw new Error(installed.error);
  const module = installed.data.id;
  const opened = await draftOfTool(store, files, module);
  if (!opened.ok) throw new Error(opened.error);
  const draft = store.get('tooldraft', opened.data)!.value;
  expect(draft).toMatchObject({ identity: file.identity, body: file.body, applied: text, module });
  // A test of it runs over that plugin's stored data; one under another name, over none.
  expect(draftTrial(store, file)).toMatchObject({ ok: true, trial: { module } });
  expect(draftTrial(store, { identity: { ...file.identity, name: 'another' }, body: file.body })).toMatchObject({ ok: true, trial: { module: null } });
  await saveDraft(store, opened.data, { body: 'unfinished' });
  const reading = vi.spyOn(files, 'read');
  expect(await draftOfTool(store, files, module)).toEqual(opened);
  expect(reading).not.toHaveBeenCalled();
  await deleteDraft(store, opened.data);
  await store.update('tool', toolId(module), (tool) => ({ ...tool, size: LIMITS.rowBytes.value + 1 }));
  expect(await draftOfTool(store, files, module)).toEqual({ ok: false, error: 'draft-too-large' });
  expect(await installedFile(store, files, module)).toEqual({ ok: true, data: file });
  expect(draftsOf(store)).toEqual([]);
  await store.update('tool', toolId(module), (tool) => ({ ...tool, manifest: { ...tool.manifest, risu: { verdict: 'all', missing: [], hosts: [] } } }));
  expect(await draftOfTool(store, files, module)).toEqual({ ok: false, error: 'risu-plugin' });
  expect(await installedFile(store, files, module)).toEqual({ ok: false, error: 'risu-plugin' });
});

it('carries a draft without edits along with an imported file, keeps one with edits, tells 적용 what it would replace, and asks every consent again of the file', async () => {
  const { store, files } = await server.account();
  const written = (body: string, meta = '') => { const read = readTool(new TextEncoder().encode(`//@version 1.0.0\n//@author jin\n\n//@api 1\n//@name notes\n${meta}\n\n${body}`)); if (!read.ok) throw new Error('fixture'); return read.tool; };
  const first = await importFile(store, files, written('first();', '//@display-name 첫 메모\n//@description 처음 설명'));
  if (!first.ok) throw new Error(first.error);
  const opened = await draftOfTool(store, files, first.data.id);
  if (!opened.ok) throw new Error(opened.error);
  const draft = () => store.get('tooldraft', opened.data)!.value;
  expect(await installedDiffers(store, files, draft())).toBe(false);

  const answers = () => store.get('module', first.data.id)!.value;
  await store.update('module', first.data.id, (current) => ({ ...current, botModels: false, takesMemory: true, network: true }));
  const second = await importFile(store, files, written('second();', '//@display-name 새 메모\n//@description 바뀐 설명'));
  if (!second.ok) throw new Error(second.error);
  for (const answer of ['botModels', 'takesMemory', 'network'] as const) expect(answers()[answer]).toBeUndefined();
  expect(answers()).toMatchObject({ name: '새 메모', description: '바뀐 설명' });
  expect(draft()).toMatchObject({ body: 'second();' });
  expect(draftState(draft())).toBe('applied');
  expect(await installedDiffers(store, files, draft())).toBe(false);

  await undoFileImport(store, second.data, second.data.previous!);
  expect(answers()).toMatchObject({ name: '첫 메모', description: '처음 설명' });
  expect(draft()).toMatchObject({ body: 'first();' });
  expect(await installedDiffers(store, files, draft())).toBe(false);

  await saveDraft(store, opened.data, { body: 'mine();' });
  expect(await installedDiffers(store, files, draft())).toBe(false);
  expect(await importFile(store, files, written('third();'))).toMatchObject({ ok: true, data: { carried: null } });
  expect(draft()).toMatchObject({ body: 'mine();' });
  expect(await installedDiffers(store, files, draft())).toBe(true);
});

it('answers every grant of a file over the plugin it lands on, and asks them all again once undone', async () => {
  const { store, files } = await server.account();
  const written = (version: string) => { const read = readTool(new TextEncoder().encode(`//@api 1\n//@name notes\n//@author jin\n//@version ${version}\n//@uses model\n//@uses network\nhazelle.on('message', () => {});`)); if (!read.ok) throw new Error('fixture'); return read.tool; };
  const first = await importFile(store, files, written('1.0'), undefined, { model: true, network: true });
  if (!first.ok) throw new Error(first.error);
  const answers = () => store.get('module', first.data.id)!.value;
  expect(answers()).toMatchObject({ botModels: true, network: true });
  const second = await importFile(store, files, written('1.1'), undefined, { model: true, network: false });
  if (!second.ok) throw new Error(second.error);
  expect(answers()).toMatchObject({ botModels: true, network: false });
  await undoFileImport(store, second.data, second.data.previous!);
  expect(answers().botModels).toBeUndefined();
  expect(answers().network).toBeUndefined();
});

it('starts with a readable native plugin and accepts every allowed username character without a fallback author', () => {
  const author = '진_Jin.9-';
  expect(identity(author)).toBe(true);
  const blank = blankDraft(author);
  expect(readTool(new TextEncoder().encode(toolSource(blank.identity, blank.body)))).toMatchObject({ ok: true, tool: { manifest: { api: 1, author, version: '0.1.0' } } });
});

it('copies another author\'s plugin into a draft of this account\'s own, under a new name with its other header lines kept', async () => {
  const { store } = await server.account();
  const read = readTool(new TextEncoder().encode("//@api 1\n//@name notes\n//@author mira\n//@display-name 메모\n//@version 2.1\n//@description 메모를 적어요\n//@uses model\nhazelle.on('message', () => {});"));
  if (!read.ok) throw new Error('fixture');
  const copied = await copyDraft(store, 'jin', read.tool, '메모 (사본)');
  if (!copied.ok) throw new Error(copied.error);
  const draft = store.get('tooldraft', copied.data)!.value;
  expect(draft).toMatchObject({ identity: { author: 'jin', displayName: '메모 (사본)', description: '메모를 적어요', version: '0.1.0' }, module: null, applied: null });
  expect(draft.identity.name).not.toBe('notes');
  expect(draft.body).toContain('//@uses model');
  expect(applyPreview(store, draft)).toMatchObject({ ok: true, manifest: { author: 'jin', uses: ['model'] }, previous: null });
});
