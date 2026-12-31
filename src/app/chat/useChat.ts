import { useEffect, useMemo, useRef, useState } from 'react';
import { entryName } from '../../connectors/types';
import { resolveAssets, withAttachments, type PictureUrl } from '../../engine/assets';
import { holdsPersona, unused } from '../../engine/pipeline';
import { activeOnboarding } from '../../engine/import/onboarding';
import { calls, keepsPromptOut, shown, type ChatItem, type ChatSummary } from '../../model/chat';
import type { CharacterShelf } from '../../model/library';
import { autoDiagnose, noteChat } from '../../runtime/diagnostics/auto-diagnosis';
import { autoChat, turnFacts } from '../../runtime/diagnostics/diagnostic-state';
import { draftKey } from '../../runtime/device/drafts';
import { chatTranslate, featuresOf } from '../../runtime/tasks/features';
import { replyMessage } from '../../runtime/chat/chat-log';
import { keepAttachments } from '../../runtime/files/attachments';
import { pickVersion, unpolish } from '../../runtime/chat/message-acts';
import { badgesByVersion, roomsByMessage, toolActions, toolComposer } from './toolMenu';
import type { ScreenAt } from '../../runtime/scripts/pages';
import { triggersOf } from '../../runtime/scripts/selection';
import { greetingOf } from '../../runtime/chat/greetings';
import type { Shown } from '../../runtime/chat/talk';
import { blocked, isBlocked, type Target } from '../../runtime/chat/turn-context';
import { inkedOf, packsOf, togglesOf, usageShownOf } from '../../runtime/chat/chat-context';
import { polishAgain, takeTurn, turnHalted, type TurnFailure } from '../../runtime/chat/turn';
import { skippedStep, type Skip, type StepFailure } from '../../runtime/chat/turn-steps';
import { agentsOf } from '../../runtime/tasks/agent-lists';
import type { PersonaChoice } from '../../runtime/library/personas';
import type { PromptChoice } from '../../runtime/library/prompts';
import { ACTS } from '../common/acts';
import { describeTurnFailure } from '../common/failure';
import { NO_PERSONA_SLOT } from '../common/prompt-words';
import { describeUnused } from '../common/unused';
import { useCopy } from '../common/useCopy';
import { LORE_BUDGET_LABEL, CHAT_SHOW_FAILED } from '../common/words';
import { useAssetUrl, useCaptured, useChatDisplay, useChatMemory, useChatTools, useChildren, useSession, useToolFrames, useToolRooms, useReplying } from '../session';
import { useToast } from '../toast';
import { useChatEdits } from './ChatEdits';
import { footPlace, storyPlace, useMenuHandle, useTimePin, useVeil, useViewport, type BotButton, type Reading } from '../ui';
import { nodeSelector } from '../../tool-api/layer-node';
import { useSendNotes } from './useSendNotes';
import { displayedRows } from './exportLog';
import { useTakenUp } from './useDraft';
import { useToolInput } from './useToolInput';
import { budgetCut } from './infoReply';
import { toggleRows } from './toggles';
import { anchorOf, useFollow } from './useFollow';
import { useStorySteps } from './useStorySteps';
import { useChatSearch, type SearchSeed } from './useChatSearch';
import { useChatStatus } from './useChatStatus';
import { useMessageEdit } from './useMessageEdit';
import { useNewChat } from './useNewChat';
import { useChatBookmarks } from './useChatBookmarks';
import { useChatIllustrations } from './useChatIllustrations';
import { useChatSpeech } from './useChatSpeech';
import { useChatRemarks } from './useChatRemarks';
import { useChatState } from './useChatState';
import { useChatPolishing } from './useChatPolishing';
import { useChatTranslation } from './useChatTranslation';
import { useChatAttachments } from './useChatAttachments';
import { useChatSettings } from '../common/useChatSettings';
import { useChatPanels } from './useChatPanels';
import { useChatToggles } from './useChatToggles';
import { joinParts } from './joinParts';

// The chats told this session that a reply's lorebook entries went past the 로어북 최대 분량: each is told once.
const cutTold = new Set<string>();
const NO_PICTURE: PictureUrl = () => undefined;

export type OpenChat = ReturnType<typeof useChat>;

// One actions object flows only between the hubs: ChatScreen, ChatComposer, ChatHeader, ChatLog, ChatMessage and
// ChatMemoryRecord. Leaves receive only the data and callbacks they use; hubs wire those callbacks to action entries.
export type ChatActions = OpenChat['actions'];

// item null is a new chat, saved under chatId with its first message; shelf null is 캐릭터 없이.
export function useChat(chatId: string, item: ChatItem | null, shelf: CharacterShelf<ChatSummary> | null, reply: Reading['reply'], seed: SearchSeed | null) {
  const session = useSession();
  const { store, talk, drafts } = session;
  const replying = useReplying(chatId);
  const toast = useToast();
  const edits = useChatEdits();
  const copy = useCopy();
  const id = item ? chatId : null;
  const stored = useChatTools(id);
  const { chat, route, prompt, persona, actions: settingActions } = useChatSettings(id, item?.chat ?? null, shelf?.id ?? null);
  const tools = useMemo(() => id === null ? session.tools.menusOf(chat) : stored, [id, chat, stored]);
  useEffect(() => {
    if (id === null) return;
    noteChat({ id, read: () => autoChat(session, id, null, session.memory.snapshot()) });
    session.scriptCommands.opened(id);
    return () => noteChat(null);
  }, [id]);
  useEffect(() => {
    if (!id) return session.tools.draft(chatId, chat);
    void session.tools.warm(id);
    session.scriptInteractions.claims(id);
  }, [id, tools]);
  const { toggles, scripted, features, stages, translate, usageShown, inked } = useCaptured((store) => {
    const packs = packsOf(store, chat);
    return {
      toggles: toggleRows(togglesOf(store, chat, prompt, packs)),
      // Any trigger may answer a press: a Lua one by a function of the button's name, a block one by its own name.
      scripted: triggersOf(packs).length > 0,
      features: featuresOf(store, chat),
      stages: agentsOf(store, chat),
      translate: chatTranslate(store, chat),
      usageShown: usageShownOf(store),
      inked: inkedOf(store),
    };
  }, [chat, prompt]);
  const card = shelf?.character.card ?? null;
  const promptOut = keepsPromptOut(card, chat);
  const pre = stages.pre.length > 0;
  const post = stages.post.length > 0;
  const agents = useMemo(() => ({ pre, post }), [pre, post]);
  const { unstarted, unsaved, firstVisit, pickGreeting, starting } = useNewChat(chatId, item === null, chat, shelf, translate.replyLanguage);
  const openingMessages = useMemo(() => unstarted ? [unstarted] : [], [unstarted]);
  const [width, height] = useViewport().split('x').map(Number);
  const { messages, display: view, placed, pending: displayPending, error: displayError, retry: retryDisplay, retryRegex, stuck } = useChatDisplay(chatId, { chat, messages: openingMessages }, { width: width!, height: height! });
  const opening = unstarted && messages[0]!;
  // A display that fails after one was shown leaves that one up; one that never showed says so in the log (ChatLog).
  useEffect(() => {
    if (displayError === undefined || displayPending) return;
    toast.error(CHAT_SHOW_FAILED, { detail: displayError instanceof Error ? displayError.message : undefined, action: { label: ACTS.retry.label, onClick: retryDisplay } });
  }, [displayError]);
  const { texts, css, picture, background } = view;
  const bot = shelf?.character.decor !== false;
  // 이미지 가리기 draws no picture of the bot's CSS, its background or the character's (Story's cleanCss, StoryBackdrop),
  // so none is read.
  const veiled = useVeil() !== null;
  const pictured = !veiled && picture !== null && shelf?.character.backdrop?.off !== true;
  const read = useAssetUrl([bot, css, background, pictured, veiled]);
  const url = veiled ? NO_PICTURE : read;
  const decor = useMemo(() => ({ bot, css: bot ? resolveAssets(css, url) : '', buttons: scripted ? ('live' as const) : ('inert' as const) }), [bot, css, url, scripted]);
  // Apart from decor, which every message reads: a background that changes draws no message again.
  const backdrop = useMemo(() => (bot ? resolveAssets(background, url) : ''), [bot, background, url]);
  // The character's background picture is its own, not the bot's markup, so 봇 스타일 leaves it; null while it loads.
  const backdropPicture = pictured ? resolveAssets(picture, url) || null : null;
  const names = {
    character: card && { name: card.nickname || card.name, image: shelf!.face },
    me: persona.kind === 'persona' ? { name: persona.persona.value.name, image: persona.persona.value.picture } : null,
    modelName: 'kind' in route ? null : entryName(route.model),
  };
  const { actions: translationActions, ...translation } = useChatTranslation(chatId, chat, messages, texts, translate);
  const { actions: illustrationActions, ...illustration } = useChatIllustrations(chatId, id, chat, messages);
  const { actions: speechActions, ...speech } = useChatSpeech(chatId, id, chat);
  const { actions: remarkActions, ...remark } = useChatRemarks(chatId, id);
  const polishing = useChatPolishing(chatId);
  const toolData = useChildren('toolchat', id);
  const badges = useMemo(() => badgesByVersion(toolData, tools), [toolData, tools]);
  const frames = useToolFrames();
  const messageTools = useMemo(() => toolActions(tools, session.tools.actions), [tools, frames]);
  const keptRooms = useToolRooms();
  const rooms = useMemo(() => roomsByMessage(tools, keptRooms, id, chat.rooms), [tools, keptRooms, id, chat.rooms]);
  const composerTools = useMemo(() => toolComposer(tools), [tools]);
  const busy = replying !== null;
  const { actions: stateActions, states, stateShown } = useChatState(chatId, id, chat, messages, busy);
  const last = messages.at(-1);
  // A cost still 확인 중 after a reload is looked up again wherever the usage line shows it, as ChatInfo does for its own.
  useEffect(() => {
    if (!id || !usageShown) return;
    for (const message of messages) {
      const { receipt } = shown(message);
      for (const call of receipt ? calls(receipt) : []) if (call.cost === 'pending') session.costs.settle(id, call);
    }
  }, [id, usageShown, messages]);

  const replyTarget = replying ? replyMessage(replying) : null;
  const anchor = replying && !replying.continues ? anchorOf(messages, replyTarget!) : null;

  const draft = draftKey(id, chat.character);
  const { actions: attachActions, ...attaching } = useChatAttachments(id, draft, chat, route);
  const toolInput = useToolInput(chatId, () => (store.get('chat', chatId) ? chatId : draft), saved);
  const { follow: toBottom, beforeTurn, seekTo, ...scroll } = useFollow(messages.length, busy, anchor, reply === 'stay');
  const story = useStorySteps(messages, scroll.scrollRef, seekTo, follow);
  const memory = useChatMemory(id);
  const aimed = useTakenUp(draft);
  const sendNotes = useSendNotes(chatId, unsaved, chat, messages, memory, draft, aimed.threads, busy || displayPending === true);
  // Ruled 2026-11-09: asked as a new chat opens and never after its first save, when it has begun from the answers.
  const onboarding = useMemo(() => (item === null ? activeOnboarding(card?.onboarding) : null), [item === null, card?.onboarding]);
  const modelMenu = useMenuHandle();
  const castMenu = useMenuHandle();
  const { actions: panelActions, openInfo, flipTool, ...panels } = useChatPanels(chatId, id, tools, firstVisit && onboarding !== null, features.memory, messages, replyTarget);
  const timePin = useTimePin();
  const [branching, setBranching] = useState(false);
  const { found, search, actions: searchActions } = useChatSearch(messages, view, translation.flipped, seekTo, seed);
  const { bookmarked, actions: bookmarkActions } = useChatBookmarks(id, chat.bookmarks, messages, busy, searchActions.find);
  const { actions: statusActions, ...status } = useChatStatus(chat, shelf?.character ?? null, view, messages, translation.flipped);
  const { actions: toggleActions } = useChatToggles(chat, prompt, toggles);
  const { editing, focusRequests, actions: editActions } = useMessageEdit(id, messages, (message) => ask({ kind: 'regenerate', message: message.id }), translationActions.carryFlip);
  const sending = useRef(false);
  // After a pre-network refusal, derive the current blocker so fixes anywhere clear the composer warning.
  const [stopped, setStopped] = useState(false);
  const problem = useCaptured((store) => (stopped ? blocked({ store }, chat) : null), [stopped, chat]);
  // A failed 토큰 절약 call or pre agent, shown on the composer until the next turn, which may ask again without it.
  // skip: what that turn went without, and the failed step.
  const [skippable, setSkippable] = useState<{ failure: StepFailure; target: Target; skip: Skip } | null>(null);

  useEffect(() => {
    if (id) session.memory.check(id);
  }, [id, features.memory]);

  // Only a reply this page asked for has what it sent (runtime/models/request-log), so it is told the moment that reply lands.
  const lastReply = messages.findLast((message) => message.role === 'assistant');
  const lastCall = lastReply && shown(lastReply).receipt?.id;
  useEffect(() => {
    if (!lastReply || !lastCall || cutTold.has(chatId)) return;
    const cut = budgetCut(session.log.entry(chatId, lastCall)?.prompt?.lore ?? null);
    if (cut === 0) return;
    cutTold.add(chatId);
    toast.show(`켜진 로어북 항목 중 ${cut}개가 빠졌어요`, {
      detail: `${LORE_BUDGET_LABEL}을 넘었어요.`,
      action: { label: '정보 보기', onClick: () => openInfo(lastReply.id, 'lore') },
    });
  }, [lastCall]);

  function report(failure: TurnFailure | null, target?: Target, skip: Skip = {}) {
    if (!failure) return;
    if (isBlocked(failure)) return setStopped(true);
    // 멈추기 or a store that closed under the turn: nothing failed, and the draft is already back (send).
    if (turnHalted(failure)) return;
    if (failure.kind !== 'busy') autoDiagnose({ event: 'turn-failed', detail: failure.kind, chat: { id: chatId, read: () => autoChat(session, chatId, null, session.memory.snapshot(), { turn: turnFacts(failure) }) } });
    const skipped = target && skippedStep(failure, skip);
    if (skipped) return setSkippable({ ...skipped, target });
    const kept = failure.kind === 'unsaved' ? failure.reply : null;
    toast.error(describeTurnFailure(failure), kept === null ? undefined : { action: { label: '다시 저장', onClick: () => void talk.saveAgain(kept).then(report) } });
  }

  function follow() {
    toBottom();
    timePin.clear();
  }

  function asking() {
    beforeTurn();
    setSkippable(null);
    timePin.clear();
  }

  // The one way the composer's turn goes out: a typed message, one of 오토파일럿's, or 응답 받기 on an empty composer, a new
  // chat's included. onSaid: the message is saved (Talk.run).
  async function turn(target: Target, skip: Skip = {}, onSaid?: () => void) {
    setStopped(false);
    asking();
    const failure = await takeTurn(session, chatId, target, id === null ? starting() : null, skip, onSaid);
    report(failure, target, skip);
    return failure;
  }

  // Empty sends request a reply. Composer waits for pending pictures; save attachment rows before the turn reads them.
  async function send(skip: Skip = {}) {
    if (busy || sending.current || toolInput.running) return;
    if (blocked(session, chat)) return setStopped(true);
    if (!drafts.text(draft).trim() && !attaching.attachments.draft.length) {
      const taken = drafts.take(draft);
      const failure = await turn({ kind: 'answer', threads: taken.threads }, skip);
      // A reply made and not saved was asked it already (다시 저장 keeps it).
      if (failure && failure.kind !== 'unsaved') drafts.putBack(store.get('chat', chatId) ? chatId : draft, taken);
      return;
    }
    sending.current = true;
    try {
      const settled = await Promise.all(drafts.attachments(draft).flatMap((each) => (each.kind === 'picture' ? [each.saved] : [])));
      if (settled.some(({ kind }) => kind === 'failed')) {
        toast.show('올리지 못한 이미지가 있어요. 빼고 다시 보내 주세요.');
        return;
      }
      if (talk.snapshot(chatId)) return;
      const taken = drafts.take(draft);
      // Wherever the chat's draft is by now: a new chat may have been saved meanwhile, or not at all.
      const putBack = () => drafts.putBack(store.get('chat', chatId) ? chatId : draft, taken);
      let saved = false;
      try {
        const text = taken.text.trim();
        const pictures = settled.flatMap((state) => (state.kind === 'saved' ? [state.value] : []));
        const files = taken.attachments.flatMap((each) => (each.kind === 'file' ? [each.value] : []));
        if (pictures.length || files.length) {
          const unstarted = id === null && (await starting().saved);
          const kept = unstarted || (await keepAttachments(store, chatId, pictures, files));
          if (!kept.ok) {
            putBack();
            toast.failed(kept);
            return;
          }
        }
        const failure = await turn({ kind: 'send', text: withAttachments({ pictures: pictures.map(({ name }) => name), files: files.map(({ name }) => name) }, text), threads: taken.threads }, skip, () => {
          saved = true;
          drafts.sent(taken);
        });
        // An unsaved reply or a kept failure means the user's message was saved.
        if (failure && failure.kind !== 'unsaved' && !failure.kept) putBack();
        else {
          drafts.sent(taken);
          drafts.release(taken.attachments);
        }
      } catch (error) {
        // A send that threw after its message was saved has nothing to give back: the message is in the chat.
        if (saved) drafts.release(taken.attachments);
        else putBack();
        toast.error(saved ? '응답을 받는 중 오류가 생겼어요. 보낸 메시지는 그대로 남아 있어요.' : '보내는 중 오류가 생겼어요. 입력창에 내용을 돌려놓았어요.', { report: true });
        throw error;
      }
    } finally {
      sending.current = false;
    }
  }

  async function press(button: BotButton | null) {
    const unanswered = () => toast.show('아무 동작도 연결되지 않은 버튼이에요.');
    if (!scripted) return unanswered();
    if (button === null || !(await saved())) return;
    const { waits, answered } = session.scriptCommands.press(chatId, button);
    if (waits) toast.show('앞선 작업이 끝나면 이 버튼이 동작해요.');
    if (!(await answered)) unanswered();
  }

  function ask(target: Target, skip: Skip = {}) {
    if (id && !busy) void asked(id, target, skip);
  }

  async function asked(chat: string, target: Target, skip: Skip = {}) {
    asking();
    const failure = await takeTurn(session, chat, target, null, skip);
    report(failure, target, skip);
    return failure;
  }

  // Read the live turn, not this render's busy value; '' requests 응답 받기 as a typed send does.
  async function sendForTool(chat: string, text: string) {
    if (talk.snapshot(chat)) return 'busy';
    const failure = text ? await turn({ kind: 'send', text, by: 'plugin' }) : await asked(chat, { kind: 'answer', by: 'plugin' });
    return failure?.kind === 'busy' ? 'busy' : failure ? 'failed' : null;
  }
  const toolRows = useMemo(() => displayedRows(view, bot), [view, bot]);
  // The row as drawn, on the version shown and not under an edit.
  // A tool that watches the screen asks for every row at each redraw.
  const messageAt = useMemo(() => new Map(messages.map((each, index) => [each.id, index])), [messages]);
  function renderedForTool(at: ScreenAt): Hazelle.Rendered | null {
    const index = at === null ? (greetingOf(messages) ? 0 : -1) : messageAt.get(at.id) ?? -1;
    if (index < 0 || (at !== null && shown(messages[index]!).id !== at.version)) return null;
    return toolRows(index);
  }
  function placeForTool(row?: string | null, node?: Hazelle.LayerNode): Hazelle.LayerBox | null {
    const scroller = scroll.scrollRef.current;
    const message = row === null ? (greetingOf(messages) ? messages[0]!.id : null) : row;
    return scroller && message !== null ? storyPlace(scroller, message, node && { selector: nodeSelector(node), nth: node.nth, of: node.of }) : null;
  }
  const composerForTool = () => { const scroller = scroll.scrollRef.current; return scroller && footPlace(scroller); };
  const toolScreen = useRef({ send: sendForTool, rendered: renderedForTool, place: placeForTool, composer: composerForTool });
  toolScreen.current = { send: sendForTool, rendered: renderedForTool, place: placeForTool, composer: composerForTool };
  useEffect(() => id === null ? undefined : session.scriptPages.screen(id, { send: (text) => toolScreen.current.send(id, text), rendered: (at) => toolScreen.current.rendered(at), place: (row, node) => toolScreen.current.place(row, node), composer: () => toolScreen.current.composer() }), [id]);
  useEffect(() => { if (id !== null) session.scriptPages.redrawn(id); }, [id, toolRows, messages]);

  // A send's text went back to the draft, or was kept when its message was saved; either way the composer sends again.
  // So does 응답 받기, whose taken-up threads went back.
  const sendSkipping = ({ target, skip }: { target: Target; skip: Skip }) => (target.kind === 'send' || target.kind === 'answer' ? void send(skip) : ask(target, skip));

  function select(message: Shown, index: number) {
    if (!id) return;
    toast.settled(pickVersion(session, id, message, index));
  }

  // The versions go round: ← on the first lands on the last (user, 2026-10-04). → past a reply's last asks for a new one;
  // a greeting has none to ask for, so it goes round too.
  function swipe(message: Shown, step: -1 | 1) {
    if (busy) return;
    const count = message.versions.length;
    const next = message.selected + step;
    if (message === opening) pickGreeting((next + count) % count);
    else if (next >= count && shown(message).greeting === undefined) ask({ kind: 'regenerate', message: message.id });
    else select(message, (next + count) % count);
  }

  function pick(message: Shown, index: number) {
    if (busy) return;
    if (message === opening) pickGreeting(index);
    else select(message, index);
  }

  async function branch(message: Shown) {
    if (!item || branching) return;
    setBranching(true);
    await edits.branch(item.id, message.id);
    setBranching(false);
  }

  function drop() {
    if (item) edits.drop([{ id: item.id, title: item.title, character: chat.character }]);
  }

  function duplicate() {
    if (item) void edits.duplicate(item);
  }

  function star() {
    if (item) edits.star(item);
  }

  // Scripts/tools require a saved chat, including actions on an unsaved greeting.
  async function saved() {
    const unstarted = id === null && await starting().saved;
    if (unstarted) toast.failed(unstarted);
    return !unstarted;
  }

  function runTool(module: string, run: (chat: string) => Promise<unknown>) {
    void saved().then((ok) => ok && run(chatId)).catch((error: unknown) => session.scriptJournal.report(chatId, error, { kind: 'module', id: module }));
  }

  function rename(name: string) {
    if (!id) return;
    edits.rename(id, name);
    panelActions.closeDialog();
  }

  return joinParts(status, translation, illustration, speech, remark, attaching, panels, {
    displayPending, displayError, retryDisplay, stuck,
    id,
    // The id a new chat will be saved under.
    chatId,
    item,
    shelf,
    card,
    route,
    prompt,
    persona,
    names,
    place: chat,
    note: chat.note,
    illustrateNote: chat.illustrateNote,
    cast: chat.cast ?? [],
    toggles,
    toggleOwner: chat.character,
    notUsed: card && describeUnused(unused(card)),
    promptOut,
    personaNote: personaNote(promptOut, prompt, persona),
    messages,
    texts,
    view,
    decor,
    backdrop,
    backdropPicture,
    features,
    agents,
    translate,
    polishing,
    badges,
    messageTools,
    rooms,
    composerTools,
    toolInput: toolInput.running,
    placed,
    opening,
    last,
    busy,
    // An automatic continuation belongs to the same reply. A resumed turn already started elsewhere.
    newReply: replying?.by && replying.by !== 'app' ? replying.id : null,
    sendNotes,
    found,
    search,
    problem,
    skippable,
    editing,
    focusRequests,
    timePin: timePin.value,
    branching,
    tools,
    bookmarked,
    usageShown,
    inked,
    onboarding,
    modelMenu,
    castMenu,
    draftKey: draft,
    // The open threads the next send asks its reply to take up (다음 응답에서 다루기), and the way to let one go.
    takenUp: { threads: (memory?.threads ?? []).filter(({ id }) => aimed.threads.includes(id)), take: aimed.take },
    states,
    stateShown,
    scroll,
    keys: story.keys,
    stops: story.stops,
    actions: joinParts(story.actions, searchActions, statusActions, editActions, translationActions, illustrationActions, speechActions, remarkActions, stateActions, bookmarkActions, settingActions, attachActions, panelActions, toggleActions, {
      send: () => void send(),
      sendSkipping: () => skippable && sendSkipping(skippable),
      say: (text: string) => turn({ kind: 'send', text, by: 'autopilot' }),
      retryRegex,
      stop: () => talk.stop(chatId),
      // A choice of the state's goes into the composer, after what is already written there.
      choose: (text: string) => {
        const written = drafts.text(draft);
        drafts.set(draft, written.trim() ? `${written}\n${text}` : text);
      },
      regenerate: (message: Shown) => ask({ kind: 'regenerate', message: message.id }),
      regenerateFresh: (message: Shown) => ask({ kind: 'regenerate', message: message.id }, { notes: true }),
      polishAgain: (message: Shown) => void (id && polishAgain(session, id, message.id, shown(message).id)),
      retry: (message: Shown) => ask({ kind: 'retry', message: message.id, version: shown(message).id }),
      continue: (message: Shown) => ask({ kind: 'continue', message: message.id, version: shown(message).id }),
      restoreRaw: (message: Shown) => void (id && toast.settled(unpolish(session, id, message))),
      swipe,
      pick,
      copy,
      press: (button: BotButton | null) => void press(button),
      branch,
      follow,
      tool: (module: string) => void saved().then((ok) => ok && flipTool(module)),
      // From a place that names the plugin, which only ever opens it: a second press must not shut the page it asked for.
      openTool: (module: string) => void saved().then((ok) => ok && panelActions.side({ kind: 'tool', module })),
      toolMenu: (module: string, item: string) => runTool(module, (chat) => session.scriptCommands.menu(chat, module, item)),
      toolAction: (module: string, item: string, message: string) => runTool(module, (chat) => session.scriptCommands.action(chat, module, item, message)),
      toolInput: (module: string, item: string) => void toolInput.run(module, item),
      stopToolInput: toolInput.stop,
      rename,
      star,
      drop,
      duplicate,
    }),
  });
}

// A missing prompt or persona stops the turn on its own; a request that keeps the prompt out leaves the persona out too.
function personaNote(promptOut: boolean, prompt: PromptChoice, persona: PersonaChoice): string | null {
  if (promptOut || prompt.kind !== 'prompt' || persona.kind !== 'persona') return null;
  if (!holdsPersona(prompt.prompt.value.blocks)) return NO_PERSONA_SLOT;
  return persona.persona.value.description.trim() ? null : '페르소나 설명이 비어 있어요.';
}
