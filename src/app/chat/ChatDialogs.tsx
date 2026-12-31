import { NoticesBox } from '../common/NoticesBox';
import type { Writes } from '../../model/chat';
import { ChatOnboarding } from './ChatOnboarding';
import { ChatCarry } from './ChatCarry';
import { ChatNameDialog } from './ChatEdits';
import { ChatFirstKey } from './ChatFirstKey';
import { ChatExport } from './ChatExport';
import { ChatPresetsDialog } from './ChatPresets';
import { PersonaDialog } from './ChatPersonaPicker';
import { PromptDialog } from '../common/ChatPromptPicker';
import { ReadingDialog } from './ChatReading';
import { SceneDialog } from './ChatPicture';
import type { OpenChat } from './useChat';

// The persona and prompt dialogs mount here, not beside their chips: a folded composer hides its tool bar and a hidden
// header its actions, and a dialog inside them.
export function ChatDialogs({ chat }: { chat: OpenChat }) {
  const { dialog, item, reshaping, pictureSizes, actions } = chat;
  if (reshaping) return <SceneDialog reshaping={reshaping} sizes={pictureSizes} onDraw={actions.draw} onClose={() => actions.reshape(null)} />;
  if (dialog === 'first-key') return <ChatFirstKey chat={chat.place} pickModel={actions.pickModel} onClose={actions.closeDialog} />;
  if (dialog === 'persona') return (
    <PersonaDialog
      persona={chat.persona}
      characterName={chat.shelf?.character.card.name ?? null}
      pinned={chat.shelf?.character.persona}
      onChoose={actions.choosePersona}
      onPin={actions.pinPersona}
      onClose={actions.closeDialog}
    />
  );
  if (dialog === 'prompt') return <PromptDialog prompt={chat.prompt} plain={chat.card === null} out={chat.promptOut && chat.card === null} onChoose={actions.setPrompt} onKeepOut={actions.keepPromptOut} onEdit={(id) => actions.side({ kind: 'prompts', id, pane: null })} onClose={actions.closeDialog} />;
  if (dialog === 'presets') return <ChatPresetsDialog chat={chat} />;
  if (dialog === 'notices') return <NoticesBox onClose={actions.closeDialog} />;
  if (dialog === 'reading') return <ReadingDialog character={chat.shelf && { id: chat.shelf.id, look: chat.shelf.character.look }} onClose={actions.closeDialog} />;
  if (dialog === 'onboarding' && chat.onboarding) {
    const done = (answers: Writes) => {
      actions.startWith(answers);
      actions.closeDialog();
    };
    return <ChatOnboarding chatId={chat.chatId} chat={chat.place} onboarding={chat.onboarding} name={chat.card!.name} onDone={done} onClose={actions.closeDialog} />;
  }
  if (dialog === 'export' && item) return <ChatExport item={item} messages={chat.messages} view={chat.view} placed={chat.placed} pictures={chat.pictures} flipped={chat.flipped} busy={chat.busy} bot={chat.decor.bot} characterName={chat.card?.name ?? null} names={chat.names} replyLanguage={chat.translate.replyLanguage} onTranslate={chat.features.translate ? actions.translate : undefined} onClose={actions.closeDialog} />;
  if (dialog === 'carry' && item) return <ChatCarry chat={item.id} onClose={actions.closeDialog} />;
  if (dialog === 'rename' && item) {
    return <ChatNameDialog title={item.title} origin={item.chat.origin !== undefined} onSave={actions.rename} onClose={actions.closeDialog} />;
  }
  return null;
}
