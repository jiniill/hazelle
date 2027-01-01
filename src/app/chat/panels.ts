import type { Card } from '../../engine/import/types';
import type { From } from '../../engine/pipeline';
import type { Block } from '../../model/prompt';
import type { PromptDoor } from '../common/TaskPrompt';
import type { CharacterPart, PromptPane } from '../shell/routes';
import type { ToggleSection } from './toggles';

// fromToggles routes editor back to chat toggles; modules open beside chat only through that route.
// block selects a prompt block and entry a lorebook entry, absent for their lists.
export type Side = { kind: 'prompts'; id: string | null; pane: PromptPane | null; block?: string; fromToggles?: true } | { kind: 'character'; id: string; part: CharacterPart | null; entry?: string; fromToggles?: true } | { kind: 'module'; id: string };
export type InspectTab = 'request' | 'cache' | 'variables' | 'modules' | 'scripts' | 'log';
// The request log entry the 기록 tab opens with, by its receipt's id. press tells one ask from the next, so asking for the
// entry already asked for opens it again.
export type LogCall = { id: string; press: number };
type InspectPanel = { kind: 'inspect'; tab: InspectTab; call?: LogCall };
export type InfoTab = 'reply' | 'lore' | 'memory' | 'request' | 'response';
export type Panel = InspectPanel | { kind: 'settings' } | { kind: 'toggles' } | { kind: 'memory'; record: string | null } | { kind: 'info'; tab: InfoTab } | { kind: 'tool'; module: string } | { kind: 'bookmarks' } | { kind: 'lineage' } | { kind: 'lore' } | { kind: 'autopilot' } | { kind: 'state' } | { kind: 'phone' } | Side;

const isSide = (panel: Panel): panel is Side => panel.kind === 'prompts' || panel.kind === 'character' || panel.kind === 'module';

// The inspect panel stays open beside an editor where two panels stand beside the page (pairs), so a break is
// fixed while its preview follows; elsewhere one panel at a time, the newest.
export type Panels = { panel: Exclude<Panel, InspectPanel> | null; inspect: InspectPanel | null };

export const NO_PANELS: Panels = { panel: null, inspect: null };

// A panel kept open into the chat it opens, such as the 분기 지도 whose nodes open chats: that chat takes it as it mounts.
let carried: { chat: string; panel: Panel } | null = null;

export function carryPanel(chat: string, panel: Panel) {
  carried = { chat, panel };
}

export function takeCarried(chat: string): Panel | null {
  const held = carried;
  carried = null;
  return held?.chat === chat ? held.panel : null;
}

export const inspectShown = ({ panel, inspect }: Panels, pairs: boolean) => panel === null || pairs ? inspect : null;

export function opened(current: Panels, panel: Panel, pairs: boolean): Panels {
  if (panel.kind === 'inspect') return { panel: pairs && current.panel && isSide(current.panel) ? current.panel : null, inspect: panel };
  return { panel, inspect: pairs && isSide(panel) ? current.inspect : null };
}

// Only local prompt blocks and character description/lore have editors.
// Old prints without ids, module/persona entries and utility blocks do not.
export function editorOf(from: From, prompt: { id: string; blocks: Block[] } | null, character: string | null, loreOwner: (id: string) => string | null): Side | null {
  switch (from.kind) {
    case 'block':
      if (from.slot === 'description') return character === null ? null : { kind: 'character', id: character, part: 'character' };
      return prompt && from.slot === null && prompt.blocks.some((block) => block.id === from.id) ? { kind: 'prompts', id: prompt.id, pane: null, block: from.id } : null;
    case 'lore':
    case 'depth':
      return character !== null && from.id !== undefined && loreOwner(from.id) === character ? { kind: 'character', id: character, part: 'lore', entry: from.id } : null;
    default:
      return null;
  }
}

// Where a chat's 로어북 최대 분량 is set, as chat-context reads it: the character's own, in its editor's
// 로어북 part; null for the account's, in 설정 › 채팅.
export const loreBudgetEditor = (character: { id: string; card: Card } | null): Side | null => (character && character.card.loreSettings.tokenBudget !== null ? { kind: 'character', id: character.id, part: 'lore' } : null);

export const promptEditor = (door: PromptDoor): Side => (door ? { kind: 'prompts', ...door } : { kind: 'prompts', id: null, pane: null });

// Where a section of the chat's 토글 panel has its toggles edited, beside the chat.
export function toggleEditor({ from, id }: Pick<ToggleSection, 'from' | 'id'>): Side {
  switch (from) {
    case 'card':
      return { kind: 'character', id, part: 'toggles', fromToggles: true };
    case 'module':
      return { kind: 'module', id };
    default:
      return { kind: 'prompts', id, pane: 'toggles', fromToggles: true };
  }
}
