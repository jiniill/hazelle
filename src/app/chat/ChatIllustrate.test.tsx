import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { IllustrateSetup } from '../../runtime/library/characters';
import { ILLUSTRATE_NOTE_UNSENT, TASK_MODELS } from '../common/words';
import { illustrateTool } from './ChatIllustrate';

// The chosen 삽화 prompt sends no 삽화 노트, so the note's warning shows wherever the app's own prompt is what reads it.
vi.mock('../session', () => ({ useCaptured: () => ({ kind: 'prompt', prompt: { value: { blocks: [] } } }), useStore: () => ({}), useConnections: () => [] }));
vi.mock('../common/TaskPrompt', () => ({ TaskModelRow: ({ label }: { label: string }) => label, TaskPromptMenu: () => null, PerCharacter: () => null, appliesTo: () => '' }));
vi.mock('./useChatNote', () => ({ useChatNote: () => ({ text: '잠옷 차림', status: '', change: () => {} }) }));
vi.mock('../ui/overlays/Hint', () => ({ Hint: () => null }));

const illustrate = { auto: false, spend: false, ladder: [], pov: false, comic: false, own: false } as IllustrateSetup;
// As the markup writes it.
const UNSENT = ILLUSTRATE_NOTE_UNSENT.replaceAll("'", '&#x27;');
const form = (holder: string | null) =>
  renderToStaticMarkup(illustrateTool({ id: 'chat', illustrate, note: '잠옷 차림', sceneWriter: holder ? { held: { tool: { manifest: { displayName: holder } } } as never } : ({} as never), card: null, onChange: () => {}, onOwnChange: () => {}, onSaveNote: async () => ({ ok: true }), onEditPrompt: () => {} }).open as ReactElement);

it('shows no 장면 작성 모델 and no unsent-note warning while a plugin holds the chat’s 삽화', () => {
  expect(form(null)).toContain(TASK_MODELS.illustrate);
  expect(form(null)).toContain(UNSENT);
  expect(form('화실')).not.toContain(TASK_MODELS.illustrate);
  expect(form('화실')).not.toContain(UNSENT);
});
