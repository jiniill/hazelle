import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { blankCard } from '../../engine/import/card';
import { CharacterEditor } from './CharacterEditor';

const change = vi.fn();
const fields = new Map<string, { value: unknown; onChange: (value: unknown) => void }>();
vi.mock('../ui', async (original) => ({
  ...await original<typeof import('../ui')>(),
  TextField: ({ label, value, onChange }: { label: string; value: string; onChange: (value: unknown) => void }) => {
    fields.set(label, { value, onChange });
    return null;
  },
  PhraseField: ({ label, phrases, onChange }: { label: string; phrases: string[]; onChange: (value: unknown) => void }) => {
    fields.set(label, { value: phrases, onChange });
    return null;
  },
  useWide: () => true,
}));
vi.mock('../session', () => ({ useStore: () => ({ get: () => null }), useCharacter: () => null, useChildren: () => [], useStored: () => null, useModules: () => [], useSettings: () => ({}), useFiles: () => null }));
vi.mock('../toast', () => ({ useToast: () => ({}) }));
vi.mock('../display', () => ({ useDisplay: () => ({ display: {} }) }));
vi.mock('../common/FaceChange', () => ({ FaceChange: () => null }));
vi.mock('../common/code/Trial', () => ({ useTrial: () => ({ variables: [] }) }));
vi.mock('../common/FeatureSwitches', () => ({ featureHolds: () => '', FeatureSwitches: () => null }));
vi.mock('../common/useAutosave', () => ({ useOptionalAutosave: () => null, useAutosave: () => ({ unsaved: {}, change }), mergeStatus: vi.fn(), saveWords: vi.fn() }));
vi.mock('../../runtime/chat/chat-context', () => ({ packsOf: () => [] }));
vi.mock('./useCharacterActions', () => ({ useCharacterActions: () => ({}) }));
vi.mock('./useNoteDraft', () => ({ useNoteDraft: () => ({}) }));
vi.mock('./useCardTranslation', () => ({ useCardTranslation: () => ({ part: () => ({}), translationOf: () => undefined }) }));

it.each([{}, { creator: '원작자', creatorNotes: '원문', tags: ['바다'] }])('edits profile metadata as individual autosave patches on a card with %o', (original) => {
  const card = { ...blankCard('루나'), ...original };
  const shelf = { id: 'a', character: { card, folder: null, loreFolders: [] }, face: null, avatar: null, chats: [] };
  fields.clear();
  change.mockClear();
  renderToStaticMarkup(<CharacterEditor shelf={shelf} layout="split" part="profile" onPart={vi.fn()} entry={null} onEntry={vi.fn()} script={null} onScript={vi.fn()} frame={({ body }) => body} />);
  expect(fields.get('제작자')!.value).toBe(card.creator);
  expect(fields.get('소개')!.value).toBe(card.creatorNotes);
  expect(fields.get('태그')!.value).toEqual(card.tags);
  fields.get('제작자')!.onChange('루나');
  fields.get('태그')!.onChange(['별']);
  fields.get('소개')!.onChange('밤하늘');
  expect(change.mock.calls).toEqual([[{ creator: '루나' }], [{ tags: ['별'] }], [{ creatorNotes: '밤하늘' }]]);
});
