import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { ToolManifest } from '../../tool-api/manifest';
import type { IllustrateSetup } from '../../runtime/library/characters';
import { ILLUSTRATE_NOTE_UNSENT, TASK_MODELS } from '../common/words';
import { illustrateTool } from './ChatIllustrate';

// The chosen 삽화 prompt sends no 삽화 노트, so the note's warning shows wherever the app's own prompt is what reads it.
vi.mock('../toast', () => ({ useOwnUndo: () => () => {} }));
vi.mock('../common/useAutosave', () => ({ useAutosave: () => ({ unsaved: {} }) }));
vi.mock('../common/DetailFold', () => ({ DetailFold: ({ above, children }: { above: ReactElement; children: ReactElement }) => <>{above}{children}</> }));
vi.mock('../session', () => ({ useSession: () => ({}), useCaptured: () => ({ kind: 'prompt', prompt: { value: { blocks: [] } } }), useStore: () => ({}), useConnections: () => [] }));
vi.mock('../common/TaskPrompt', () => ({ TaskModelRow: ({ label }: { label: string }) => label, TaskPromptMenu: () => null, PerCharacter: () => null, appliesTo: () => '' }));
vi.mock('./useChatNote', () => ({ useChatNote: () => ({ text: '잠옷 차림', status: '', change: () => {} }) }));
vi.mock('../ui/overlays/Hint', () => ({ Hint: () => null }));

const illustrate = { auto: false, spend: false, ladder: [], pov: false, comic: false, own: false } as IllustrateSetup;
// As the markup writes it.
const UNSENT = ILLUSTRATE_NOTE_UNSENT.replaceAll("'", '&#x27;');
const menu = (holder: Partial<ToolManifest> | null) => illustrateTool({
  id: 'chat', illustrate, note: '잠옷 차림',
  sceneWriter: holder ? { held: { module: 'studio', tool: { manifest: { displayName: '화실', settings: [], ...holder }, settings: { style: '수채화' } } } as never } : ({} as never),
  card: null, onChange: () => {}, onOwnChange: () => {}, onSaveNote: async () => ({ ok: true }), onEditPrompt: () => {}, onTool: () => {},
});
const form = (holder: Partial<ToolManifest> | null) => renderToStaticMarkup(menu(holder).open as ReactElement);

it('shows no 장면 작성 모델 and no unsent-note warning while a plugin holds the chat’s 삽화', () => {
  expect(form(null)).toContain(TASK_MODELS.illustrate);
  expect(form(null)).toContain(UNSENT);
  expect(form({})).not.toContain(TASK_MODELS.illustrate);
  expect(form({})).not.toContain(UNSENT);
});

it('keeps a legacy holder’s controls and offers the holder’s page without requiring extra settings', () => {
  const legacy = form({});
  for (const label of ['페르소나 시점', '만화 형식', '삽화 수', '삽화 노트', '삽화 프롬프트']) expect(legacy).toContain(label);
  expect(legacy).not.toContain('플러그인 열기');
  expect(form({ page: { label: '화실' } })).toContain('플러그인 열기');
});

it('shows only opted-in plugin fields and hides only the declared built-in controls', () => {
  const holder: Partial<ToolManifest> = {
    page: { label: '화실' }, illustrate: { hide: ['ladder', 'pov', 'note'] },
    settings: [{ key: 'style', type: 'text', label: '화풍', illustrate: true }, { key: 'other', type: 'switch', label: '비공개 옵션', composer: true }],
  };
  const shown = form(holder);
  for (const label of ['화실', '화풍', '수채화', '플러그인 열기', '만화 형식', '삽화 프롬프트', '유료 생성 시 확인 생략', '자동 삽화']) expect(shown).toContain(label);
  for (const label of ['비공개 옵션', '페르소나 시점', '삽화 수', '삽화 노트']) expect(shown).not.toContain(label);
  expect(menu(holder).live).toBe(false);
  expect(menu(null).live).toBe(true);
});
