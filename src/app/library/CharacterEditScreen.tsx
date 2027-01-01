import type { ChatSummary } from '../../model/chat';
import type { CharacterShelf } from '../../model/library';
import { framePage } from '../common/frame';
import { backBar, openPart } from '../shell/router';
import type { Back, CharacterAt } from '../shell/routes';
import { EditorRoom } from '../ui';
import { CharacterEditor } from './CharacterEditor';

// at: what the address has open, nothing on a character's own page beside its chats.
export function CharacterEditScreen({ shelf, at, back }: { shelf: CharacterShelf<ChatSummary>; at: CharacterAt; back: Back | null }) {
  // A part's own 뒤로, back to the list of parts, comes before the page's.
  return (
    <EditorRoom>
      {(layout) => {
        const open = (next: CharacterAt) => openPart({ kind: 'edit', character: shelf.id, ...next }, layout === 'split');
        return (
          <CharacterEditor
            shelf={shelf}
            layout={layout}
            part={at.part ?? null}
            onPart={(next) => open(next ? { part: next } : {})}
            script={at.script ?? null}
            onScript={(next) => open(next ? { part: 'scripts', script: next } : { part: 'scripts' })}
            entry={at.entry ?? null}
            onEntry={(next) => open(next ? { part: 'lore', entry: next } : { part: 'lore' })}
            frame={(parts) => framePage({ ...parts, head: { ...backBar(back), ...parts.head } })}
          />
        );
      }}
    </EditorRoom>
  );
}
