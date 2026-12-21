import { FileText } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Stored } from '../../model/kinds';
import { chatPrompt, isDefaultPrompt, ofSort, setDefaultPrompt, type PromptChoice } from '../../runtime/library/prompts';
import { useSearch } from './useSearch';
import { byLastUse, byPromptName, groupPrompts, promptFolder } from './promptCopies';
import { folderNote, placeIn, useFolderIndex, whereIs } from './folders/filing';
import { FolderPath } from './folders/FolderParts';
import { EMPTY_USE, promptUseWords, usePromptUse } from './usePromptUse';
import { defaultMark, DELETED_PROMPT, follows, NO_PROMPT, promptName, searchOf, THINGS } from './words';
import { useCaptured, useSettings, useStore, usePrompts } from '../session';
import { useToast } from '../toast';
import { Button, ChipButton, Dialog, Empty, Icon, List, ListItem, Row } from '../ui';
import type { ChatSettingsActions } from './useChatSettings';

// Without its own choice it follows the default live, and a deleted one shows as missing, never as another prompt.
// out: a 캐릭터 없이 chat that keeps the prompt out (model/chat keepsPromptOut).
export const conversationName = (prompt: PromptChoice, out: boolean) => out ? NO_PROMPT : prompt.kind === 'prompt' ? prompt.prompt.value.name : prompt.own ? DELETED_PROMPT : '기본 프롬프트 없음';

export function ChatPromptPicker({ prompt, out, open, onOpen }: { prompt: PromptChoice; out: boolean; open: boolean; onOpen: () => void }) {
  const label = conversationName(prompt, out);
  return (
    <ChipButton
      label={label}
      title="이 채팅의 프롬프트"
      leading={<Icon icon={FileText} size="sm" />}
      tone={prompt.kind === 'missing' && !out ? 'warn' : 'plain'}
      phone="icon"
      popup="dialog"
      expanded={open}
      ref={null}
      onClick={onOpen}
    />
  );
}

// Mount per opening to reset search/folder; avoid touch autofocus, whose keyboard covers choices.
// Characterless chats lead with utility mode; out marks it selected.
type DialogProps = { prompt: PromptChoice; onEdit: (id: string | null) => void; onClose: () => void } & (
  | { shared: true }
  | { shared?: false; plain: boolean; out: boolean; onChoose: ChatSettingsActions['setPrompt']; onKeepOut: ChatSettingsActions['keepPromptOut'] }
);
export function PromptDialog(props: DialogProps) {
  const { prompt, onEdit, onClose } = props;
  const out = !props.shared && props.out;
  const store = useStore();
  const all = usePrompts();
  const prompts = useMemo(() => all.filter((each) => ofSort(each, 'conversation')), [all]);
  const uses = usePromptUse();
  const settings = useSettings();
  const toast = useToast();
  const field = useRef<HTMLInputElement>(null);
  const fallback = useCaptured((store) => chatPrompt(store, {}), []);
  const grouped = useMemo(() => groupPrompts(prompts), [prompts]);
  const own = !out && (props.shared || prompt.own) && prompt.kind === 'prompt' ? prompt.prompt.id : null;
  const search = useSearch(prompts.toSorted(byPromptName), searchOf(THINGS.prompt.noun), (item) => [promptName(item.value.name)], { ref: field, onEnter: (first) => choose(first.id) });
  const index = useFolderIndex('prompt', grouped.top, promptFolder);
  const [place, setPlace] = useState(() => (own !== null && prompt.kind === 'prompt' ? promptFolder(prompt.prompt) : null));
  const at = placeIn(index, place, search.words !== '');

  function choose(value: string | null) {
    onClose();
    if (props.shared) {
      if (value !== null) toast.settled(setDefaultPrompt(store, value));
    } else toast.settled(props.onChoose(value));
  }
  function keepOut() {
    onClose();
    if (!props.shared) toast.settled(props.onKeepOut());
  }
  function open(id: string | null) {
    onClose();
    onEdit(id);
  }

  // A picker shows every copy under its original, since the one to pick is often a copy.
  const row = (item: Stored<'prompt'>, nested: boolean): ReactNode => (
    <ListItem
      key={item.id}
      title={promptName(item.value.name)}
      badge={defaultMark(isDefaultPrompt(settings, item), item.value.name)}
      note={[!nested && search.words ? whereIs(index, promptFolder(item)) : undefined, promptUseWords(uses.get(item.id) ?? EMPTY_USE)].filter(Boolean).join(' · ')}
      selected={item.id === own}
      onClick={() => choose(item.id)}
    >
      {nested && grouped.copies.get(item.id)?.map((copy) => row(copy, true))}
    </ListItem>
  );

  const footer = (
    <Row kind="actions">
      {prompt.kind === 'prompt' && (
        <Button variant="link" onClick={() => open(prompt.prompt.id)}>
          이 프롬프트 편집
        </Button>
      )}
      <Button variant="link" onClick={() => open(null)}>
        프롬프트 관리
      </Button>
    </Row>
  );
  return (
    <Dialog title={props.shared ? '기본 프롬프트' : '이 채팅의 프롬프트'} onClose={onClose} toolbar={search.field || undefined} footer={footer}>
      {index.folders.length > 0 && !search.words && <FolderPath kind="prompt" path={at.path} onGo={setPlace} />}
      {search.none && <Empty>{search.none}</Empty>}
      <List label="프롬프트">
        {!props.shared && props.plain && !search.words && !at.here && <ListItem title={NO_PROMPT} selected={out} onClick={keepOut} />}
        {!props.shared && !search.words && !at.here && <ListItem title={follows('기본 프롬프트')} description={fallback.kind === 'prompt' ? fallback.prompt.value.name : '기본 프롬프트 없음'} selected={!out && !prompt.own} onClick={() => choose(null)} />}
        {at.folders.map((folder) => (
          <ListItem key={folder.id} folder title={folder.value.name} note={folderNote('prompt', index.byFolder.get(folder.id)!)} onClick={() => setPlace(folder.id)} />
        ))}
        {search.words ? search.found.map((item) => row(item, false)) : at.placed(grouped.top).toSorted(byLastUse(uses, grouped.copies)).map((item) => row(item, true))}
      </List>
    </Dialog>
  );
}
