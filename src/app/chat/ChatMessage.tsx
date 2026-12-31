import { Bookmark, Bot, Info, Languages, Pin, PinOff, Square, SquarePen } from 'lucide-react';
import { memo, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { resolveConnection } from '../../connectors/registry';
import { resolveAssets, type PictureUrl } from '../../engine/assets';
import { storyHtml } from '../../engine/story-html';
import { firstLine, handEdited, shown, translationOutdated, type Message } from '../../model/chat';
import { placeMark, translatedMarks, withoutMarks } from '../../model/illustration';
import type { Stored } from '../../model/kinds';
import { runs } from '../../runtime/tasks/illustrate';
import { ACTS, newOf } from '../common/acts';
import { MASCOT_PICTURES } from '../common/mascots';
import { BOOKMARK, TURN_FAILED, REPLY_INFO, RETRANSLATE, ROOM_FOLD, ROOM_SHOWN, SIGN_IN_AGAIN, STOP, TRANSLATE_FAILED } from '../common/words';
import { credentialFailure, describeFailedReply, describeTranslateFailure } from '../common/failure';
import { languageLabel } from '../common/languages';
import { withParticle } from '../common/particles';
import { toolLine, usageFacts, usageLine, writtenSoFar } from '../common/receipt';
import { useTokens } from '../common/useTokens';
import { useStored, useTranslatingVersion } from '../session';
import { navigate } from '../shell/router';
import { useFocusReturn } from '../ui';
import { timeOfDay } from '../common/time';
import { agentsWaiting, DISCOUNT_STOPPING, DISCOUNT_WAITING, polishingNow, PRE_READ_RETRYING, HELD_DRAWING, PRE_READ_WAITING, RETRYING, toolFinishing, toolWaiting } from '../common/words';
import type { Reading } from '../../runtime/chat/talk';
import type { Preparing } from '../../runtime/chat/turn-steps';
import { SHORTCUTS } from '../shortcuts';
import { MASCOTS } from '../../model/mascot';
import { Avatar, Button, Divider, EditBox, Failure, IconButton, Marker, MascotRemark, Menu, MenuHeading, MessageRoom, MenuItem, MoreMenu, pressed, SelectionButton, Story, StoryMessage, Switcher, Text, titled, Usage, useMenuOpener, useWide, Waiting, type MenuHandle } from '../ui';
import { useNow } from './ChatCache';
import { ChatPicture } from './ChatPicture';
import { linesOf, markPart, PART_MARK, partOf } from './editPart';
import { picturePlaces } from './picturePlaces';
import { useStoryUrl } from './useStoryUrl';
import type { ChatActions } from './useChat';
import type { PartAt } from './useMessageEdit';
import type { MessageRow } from './messageRow';
import { rowEqual, sameParts } from './rowPart';
import { useReveal } from './useReveal';
import { useSelectedPart } from './useSelectedPart';
import { withOriginal } from './withOriginal';

const preparingNote = (preparing: Exclude<Preparing, { step: 'tools' }>) => (preparing.step === 'agents' ? agentsWaiting(preparing) : preparing.retrying ? PRE_READ_RETRYING : PRE_READ_WAITING);

type Props = { row: MessageRow; modelMenu: MenuHandle; actions: ChatActions };

// A card's blank greeting, which starts the chat with no first message.
const NO_GREETING = '첫 메시지 없이';

const NO_PERSONA = '페르소나 없음';

const WRITING = '쓰는 중';

const CUT = { length: '잘림', 'no-terminal': '끊김', stopped: '중단됨', refused: '차단됨', repeated: '반복돼서 멈춤' } as const;
const MARK = { length: 'length', 'no-terminal': 'length', stopped: 'stopped', refused: 'refused', repeated: 'length' } as const;

export const ChatMessage = memo(function ChatMessage(props: Props) {
  const { row, modelMenu, actions } = props;
  const { message, text: original, decor: decoration, opening, last, busy, branching, usageShown, inked } = row.story.value;
  const { canTranslate, translatable, awaited, flipped, showOriginal, translated } = row.translation.value;
  const { placed, pictures, drawing, canIllustrate, pictureSizes, holder } = row.illustration.value;
  const { remark, fresh } = row.mascot.value;
  const { canSpeak, reading, kept } = row.speech.value;
  const { badges, toolActions, rooms } = row.tools.value;
  const { hosted, offered } = row.status.value;
  const { polishing, agents } = row.agents.value;
  const { character, me, modelName } = row.speakers.value;
  const { editing, replyNext } = row.edit.value;
  const { bookmarked } = row.bookmark.value;  const { found, marked, term } = row.search.value;
  const otherModel = useMenuOpener(modelMenu, () => {
    actions.focusAfter(message);
    actions.retry(message);
  });
  const wide = useWide();
  const version = shown(message);
  const { text: translatingText, failed: untranslated, awaited: queued } = useTranslatingVersion(version.id);
  const receipt = version.receipt;
  const mine = message.role === 'user';
  const live = message.live === version.id;
  const translation = version.translation ?? null;
  // A message sent translated keeps what the user typed as its translation; another translation offers a new one.
  const sentTranslated = translation?.sentIn !== undefined;
  // 다듬기 전 답 보기 of a reply its post agents rewrote: the text as the model wrote it, as it is stored.
  const hasRaw = version.raw !== undefined && version.raw !== version.text;
  const [rawShown, setRawShown] = useState(false);
  const raw = hasRaw && rawShown;
  const text = flipped || translated === null ? original : translated;
  // Until the display shows what a translation being written has come to, the message waits on it as before its first word.
  const pending = (!translatingText || translated === null) && (awaited || queued || translatingText !== null);
  const reveal = useReveal(version.id, text, live && !message.whole);
  const places = picturePlaces(drawing, pictures, version.text);
  const paragraphs = new Set(places.flatMap(({ paragraph }) => (paragraph === null ? [] : [paragraph])));
  // The display marks only the text, so a translation takes its marks here, by the text's displayed paragraphs.
  const originalShown = text === original;
  const translatedText = !paragraphs.size ? reveal.text : originalShown ? withoutMarks(placed ?? original, paragraphs) : translatedMarks(text, placed ?? original, paragraphs);
  // A message sent translated keeps 보낸 메시지 보기 only. Not left off while editing a part: findPart's lines are this text's.
  const both = showOriginal && translation !== null && !sentTranslated && translatingText === null && !originalShown;
  const storyText = useMemo(() => (both ? withOriginal(translatedText, original) : translatedText), [both, translatedText, original]);
  const part = editing?.part ?? null;
  const drawnText = part ? markPart(storyText, part.shown) : storyText;
  const url = useStoryUrl([row, drawnText, raw]);
  const decor = useMemo(() => ({ ...decoration, url }), [decoration, url]);
  // The parse apart from its pictures' addresses, which are looked up again whenever the row changes, as with every
  // chunk of a reply being written.
  const parsed = useMemo(() => storyHtml(drawnText, decor.bot), [drawnText, decor.bot]);
  const html = useMemo(() => withPictures(parsed, decor), [parsed, decor.bot, decor.url]);
  const story = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  useFocusReturn(editing !== null, () => editButton.current);
  const running = drawing !== null && runs(drawing);
  const illustrations = places.map((place) => ({
    mark: place.paragraph === null ? null : placeMark(place.paragraph),
    node: <ChatPicture key={place.paragraph ?? 'run'} place={place} message={message} running={running} draws={canIllustrate} holder={holder} sizes={pictureSizes} onDraw={actions.draw} onDismiss={actions.dismissIllustration} onReshape={actions.reshape} onDrop={actions.dropPicture} />,
  }));
  const failed = receipt?.state === 'failed';
  const connection = useStored('connection', failed && credentialFailure(receipt.error) ? receipt.connection : null);
  const empty = original === '';
  // An edited reply is the user's text now; its cut no longer applies.
  const cut = !live && !handEdited(version) && receipt?.state === 'cut' ? receipt.cut : null;

  const editKeys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (pressed(event, SHORTCUTS.closeEdit.keys)) {
      event.preventDefault();
      actions.closeEdit();
    } else if (pressed(event, SHORTCUTS.saveEdit.keys)) {
      event.preventDefault();
      actions.saveEdit(message, false);
    }
  };

  const findPart = (pieces: string[]) => {
    const side: PartAt['side'] = translation && !flipped ? 'translation' : 'text';
    const source = side === 'text' ? version.text : translation!.text;
    const found = partOf(source, pieces);
    const drawn = found && partOf(storyText, linesOf(source, found).split('\n'));
    return found && drawn ? { ...found, side, shown: drawn } : null;
  };
  const selected = useSelectedPart(story, findPart, editing === null && !live && !message.unstored && !opening && !failed && !empty, {
    edit: (part, typed) => actions.edit(message, part, typed),
    remove: (part) => actions.removePart(message, part),
  });

  let body = null;
  if (editing !== null && !part) {
    body = (
      <EditBox
        value={editing.text}
        onChange={(text) => actions.changeEdit({ text })}
        second={
          editing.translation === null
            ? undefined
            : sentTranslated
              ? { firstLabel: '보낸 메시지', label: '원문', value: editing.translation, onChange: (translation) => actions.changeEdit({ translation }) }
              : { firstLabel: '원문', label: '번역', value: editing.translation, onChange: (translation) => actions.changeEdit({ translation }) }
        }
        onKeyDown={editKeys}
      />
    );
  } else if (live && empty) {
    const { preparing } = message;
    const waiting = message.stopping ? DISCOUNT_STOPPING : message.batch ? DISCOUNT_WAITING[message.batch] : message.retrying ? RETRYING : preparing && preparing.step !== 'tools' ? preparingNote(preparing) : null;
    const note = version.reasoning ? '추론 중' : message.batch === 'streaming' ? '응답 생성 중' : '기다리는 중';
    body = waiting ? <Waiting note={waiting} /> : preparing?.step === 'tools' ? <Elapsed note={toolWaiting(preparing.running, preparing.note)} since={preparing.since} /> : message.reading ? <Elapsed note={note} since={message.reading.at} /> : <Waiting note={note} />;
  } else if (failed) {
    body = (
      <>
        {/* Text that came before the failure (a connection lost midway, a continuation that failed) is saved, and stays shown. */}
        {!empty && <Story html={shownHtml(original, decor)} css={decor.css} buttons={decor.buttons} onPress={actions.press} />}
        <Failure
          title={TURN_FAILED}
          actions={
            <>
              {connection && (
                <Button size="sm" place onClick={() => navigate({ kind: 'connection', id: connection.id, credentials: true })}>
                  {resolveConnection(connection.value)?.type?.signIn ? SIGN_IN_AGAIN : '키 바꾸기'}
                </Button>
              )}
              <Button variant={connection ? 'secondary' : 'primary'} size="sm" disabled={busy} onClick={() => actions.retry(message)}>
                {ACTS.retry.label}
              </Button>
              {!empty && !receipt.continues && (
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => actions.continue(message)}>
                  이어 쓰기
                </Button>
              )}
              <Button variant="secondary" size="sm" disabled={busy} {...otherModel}>
                다른 모델로
              </Button>
            </>
          }
        >
          {describeFailedReply(receipt.error)}
        </Failure>
      </>
    );
  } else if (opening && !version.text.trim()) {
    body = <Text variant="note">{`${NO_GREETING} 시작해요.`}</Text>;
  } else if (!empty || text !== '' || hosted.length > 0) {
    const box = ({ id, html }: MessageRow['status']['value']['hosted'][number]) => <Story key={id} html={shownHtml(html, decor)} css={decor.css} buttons={decor.buttons} onPress={actions.press} ref={actions.watch(id)} />;
    body = (
      <>
        {hosted.filter(({ at }) => at === 'top').map(box)}
        {/* A message may be all box: a status window's script took every word of what is read of it. */}
        {raw ? (
          <Story html={shownHtml(version.raw!, decor)} css={decor.css} buttons="inert" />
        ) : text !== '' && (
          <Story
            html={html}
            css={decor.css}
            buttons={decor.buttons}
            onPress={actions.press}
            term={term}
            tone={pending ? 'faded' : 'plain'}
            cursor={live || reveal.revealing || (translatingText !== null && !flipped)}
            inked={inked}
            illustrations={illustrations}
            inlays={part ? [{ mark: PART_MARK, node: <EditBox value={part.value} caret={part.caret} onChange={actions.changePart} onKeyDown={editKeys} /> }] : undefined}
            ref={story}
          />
        )}
        {hosted.filter(({ at }) => at === 'bottom').map(box)}
      </>
    );
  }

  // What the message translates is shown as it comes, so a flip to the original ends.
  const translateHere = () => {
    if (flipped) actions.flipTranslation(message);
    void actions.translate(message);
  };
  const again = { label: RETRANSLATE, disabled: translatingText !== null, onClick: translateHere };
  const translationMark =
    pending ? (
      <Marker reason="translation" label="번역 기다리는 중" />
    ) : untranslated ? (
      <Marker reason="translation" label={`${TRANSLATE_FAILED} ${describeTranslateFailure(untranslated)}`} action={canTranslate ? again : undefined} />
    ) : translatingText === null && !flipped && translation?.receipt?.state === 'cut' ? (
      <Marker reason="translation" label="번역 잘림" action={canTranslate ? again : undefined} />
    ) : translatingText === null && !sentTranslated && translationOutdated(version) ? (
      <Marker reason="translation" label="원문 수정됨" action={canTranslate ? again : undefined} />
    ) : null;
  const translateTool = translation ? (
    !both && <IconButton icon={Languages} size="sm" label={sentTranslated ? '보낸 메시지 보기' : '원문 보기'} pressed={flipped} onClick={() => actions.flipTranslation(message)} />
  ) : (
    canTranslate && translatable && !failed && <IconButton icon={Languages} size="sm" label="번역" disabled={translatingText !== null} onClick={translateHere} />
  );
  const translateAgain = canTranslate && translation && !sentTranslated && <MenuItem label={RETRANSLATE} disabled={translatingText !== null} onClick={translateHere} />;
  const listening = reading !== null && reading.failure === null;
  const speaks = canSpeak && !mine && !empty && !failed;
  const listenTool = speaks && (listening ? (
    <IconButton icon={Square} size="sm" label={`${ACTS.listen.label} ${STOP}`} busy={!reading.playing} pressed={reading.playing} onClick={actions.stopListening} />
  ) : (
    <IconButton icon={ACTS.listen.icon} size="sm" label={ACTS.listen.label} onClick={() => actions.listen(message.id, version.id, flipped)} />
  ));
  const listenAgain = speaks && kept && <MenuItem label="음성 다시 만들기" disabled={listening} onClick={() => actions.listen(message.id, version.id, flipped, true)} />;
  // The language it went out in, not the setting now.
  const mark = !translation || editing !== null ? undefined : sentTranslated ? `${withParticle(languageLabel(translation.sentIn!), '으로/로')} 보냄` : flipped ? '원문' : '번역';

  const count = message.versions.length;
  const remove = { disabled: busy && count > 1, onClick: () => actions.remove(message) };
  // No call writes a greeting: its versions go round.
  const greeting = opening || version.greeting !== undefined;
  // Only then would 다시 생성 use notes again (runtime/tasks/agents preAgents).
  const noted = !mine && !greeting && message.versions.some(({ receipt }) => receipt?.agents?.some(({ stage }) => stage === 'pre'));
  // → past the last version asks for a new one, as ⟳ does; a name of its own keeps the two apart.
  const nextLabel = message.selected === count - 1 && !greeting ? newOf('버전') : '다음';
  const [back, forward] = SHORTCUTS.swipe.keys;
  const switcher = !mine && count > 1 && editing === null && (
    <Switcher
      count={`${message.selected + 1} / ${count}`}
      prev={{ label: '이전', title: titled('이전', [back]), disabled: busy, onClick: () => actions.swipe(message, -1) }}
      next={{ label: nextLabel, title: titled(nextLabel, [forward]), disabled: busy, onClick: () => actions.swipe(message, 1) }}
      pick={{ versions: message.versions.map((each) => firstLine(each.translation?.text ?? each.text) || NO_GREETING), selected: message.selected, disabled: busy, onPick: (index) => actions.pick(message, index) }}
    />
  );
  const after = (
    <>
      {selected && <SelectionButton at={selected.end} acts={[{ icon: SquarePen, label: '수정', onPress: selected.edit }, { ...ACTS.remove, onPress: selected.remove }]} />}
      {editing === null && translationMark}
      {editing === null && receipt?.toolsRefused && <Marker reason="tool" label="이 모델은 모델 도구를 지원하지 않아서 도구 없이 응답했어요." />}
      {editing === null && receipt && toolLine(receipt) && <Marker reason="tool" label={toolLine(receipt)!} />}
      {live && !empty && message.preparing?.step === 'tools' && <Marker reason="tool" label={toolFinishing(message.preparing.running, message.preparing.note)} />}
      {drawing?.writing && <Marker reason="illustration" label={drawing.by ? toolFinishing(drawing.by.name, drawing.by.note ?? HELD_DRAWING) : '장면 구성 중'} />}
      {polishing && <Marker reason="agent" label={polishingNow(polishing)} />}
      {raw && <Marker reason="agent" label="다듬기 전 응답" action={{ label: '다듬기 전으로 복원', disabled: busy, onClick: () => actions.restoreRaw(message) }} />}
      {cut && (
        <Marker
          reason={MARK[cut]}
          label={cut === 'stopped' && empty ? '응답 전 중단됨' : CUT[cut]}
          action={
            // Continuing a loop only runs it on.
            !empty && cut !== 'repeated'
              ? { label: '이어 쓰기', disabled: busy, onClick: () => actions.continue(message) }
              : cut === 'stopped' || cut === 'repeated'
                ? { label: ACTS.retry.label, disabled: busy, onClick: () => actions.retry(message) }
                : undefined
          }
        />
      )}
      {!wide && switcher}
    </>
  );

  const [only] = offered;
  const statusTool =
    offered.length === 1 ? (
      <IconButton
        icon={only!.marked ? PinOff : Pin}
        size="sm"
        label={`${only!.marked ? '상태창 지정 해제' : '상태창으로 지정'} · ${only!.name}`}
        onClick={() => actions.markStatus(only!, !only!.marked)}
      />
    ) : offered.length > 1 ? (
      <Menu place="below-end" label="상태창으로 지정" trigger={(opener) => <IconButton icon={Pin} size="sm" label="상태창으로 지정" {...opener} />}>
        <MenuHeading>상태창으로 지정할 블록</MenuHeading>
        {offered.map((script) => (
          <MenuItem key={script.id} label={script.name} checked={script.marked} onClick={() => actions.markStatus(script, !script.marked)} />
        ))}
      </Menu>
    ) : null;

  // A part edit offers no 저장하고 다시 생성: its ruling (design.md Part edit, 2026-10-16) is 취소 · 저장.
  const tools = live || message.unstored ? undefined : editing !== null ? (
    <>
      <Button variant="ghost" size="sm" onClick={actions.cancelEdit}>
        취소
      </Button>
      {replyNext && !part && (
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => actions.saveEdit(message, true)}>
          저장하고 다시 생성
        </Button>
      )}
      <Button size="sm" onClick={() => actions.saveEdit(message, false)}>
        저장
      </Button>
    </>
  ) : opening ? (
    <>
      {wide && switcher}
      {translateTool}
      {listenTool}
      {!empty && <IconButton icon={ACTS.copy.icon} size="sm" label={ACTS.copy.label} onClick={() => actions.copy(text)} />}
      {statusTool}
      {(translateAgain || listenAgain) && (
        <MoreMenu of="메시지" place="end">
          {translateAgain}
          {listenAgain}
        </MoreMenu>
      )}
    </>
  ) : (
    <>
      {remark && <Remark remark={remark} fresh={fresh} onSeen={() => actions.seeRemark(remark.id)} />}
      {/* Keep desktop switcher with floating tools; phones lack room. Place it after the transient remark so version changes cannot move it under the pointer (user, 2026-10-23). */}
      {wide && switcher}
      {!mine && !greeting && !failed && !busy && <IconButton icon={ACTS.regenerate.icon} size="sm" label={ACTS.regenerate.label} onClick={() => actions.regenerate(message)} />}
      {translateTool}
      {listenTool}
      {!failed && <IconButton ref={editButton} icon={SquarePen} size="sm" label="수정" onClick={() => actions.edit(message, selected?.part ?? null)} />}
      {!empty && <IconButton icon={ACTS.copy.icon} size="sm" label={ACTS.copy.label} onClick={() => actions.copy(text)} />}
      {bookmarked && <IconButton icon={Bookmark} size="sm" label={BOOKMARK} pressed onClick={() => actions.bookmark(message.id)} />}
      {!failed ? (
        <MoreMenu of="메시지" place="end">
          {translateAgain}
          {listenAgain}
          {canIllustrate && !mine && !empty && (
            <MenuItem label="삽화" disabled={running} onClick={() => actions.draw(message.id, version.id)} />
          )}
          <MenuItem label={BOOKMARK} checked={bookmarked} multiple onClick={() => actions.bookmark(message.id)} />
          <MenuItem label="여기서 분기" disabled={branching} onClick={() => void actions.branch(message)} />
          {hasRaw && <MenuItem label="다듬기 전 응답 보기" checked={rawShown} multiple onClick={() => setRawShown(!rawShown)} />}
          {agents.post && !mine && !greeting && !empty && !polishing && !version.retouched && <MenuItem label="다시 다듬기" disabled={busy} onClick={() => actions.polishAgain(message)} />}
          {agents.pre && noted && <MenuItem label="노트부터 다시 생성" disabled={busy} onClick={() => actions.regenerateFresh(message)} />}
          {!mine && <MenuItem label={REPLY_INFO} onClick={() => actions.info(message.id)} />}
          {offered.length > 0 && <MenuHeading>상태창으로 지정</MenuHeading>}
          {offered.map((script) => (
            <MenuItem key={script.id} label={script.name} checked={script.marked} multiple onClick={() => actions.markStatus(script, !script.marked)} />
          ))}
          {toolActions.map((tool) => {
            const room = rooms.find((each) => each.module === tool.module);
            if (!tool.items.length && !room) return null;
            return [
              <MenuHeading key={tool.module}>{tool.name}</MenuHeading>,
              ...tool.items.map((item) => <MenuItem key={`${tool.module}:${item.id}`} label={item.label} onClick={() => actions.toolAction(tool.module, item.id, message.id)} />),
              room && (room.shown === 'hidden'
                ? <MenuItem key={`${tool.module}:room`} label={ROOM_SHOWN.show} onClick={() => actions.showRoom(tool.module, null)} />
                : <MenuItem key={`${tool.module}:room`} label={ROOM_SHOWN.hide} onClick={() => actions.showRoom(tool.module, 'hidden')} />),
            ];
          })}
        </MoreMenu>
      ) : (
        !mine && <IconButton icon={Info} size="sm" label={REPLY_INFO} onClick={() => actions.info(message.id)} />
      )}
      <Divider variant="tools" />
      {last ? (
        <IconButton icon={ACTS.remove.icon} size="sm" label={ACTS.remove.label} {...remove} />
      ) : (
        <Menu place="end" label="메시지 삭제" trigger={(opener) => <IconButton icon={ACTS.remove.icon} size="sm" label={ACTS.remove.label} {...opener} />}>
          <MenuItem label={count > 1 ? '이 버전만 삭제' : '이 메시지만 삭제'} tone="warn" {...remove} />
          <MenuItem label="여기부터 끝까지 삭제" tone="warn" onClick={() => actions.removeFrom(message)} />
        </Menu>
      )}
    </>
  );

  return (
    <StoryMessage
      avatar={<Avatar size="story" {...(mine ? { face: me?.name ?? '?', image: me?.image, tone: 'you' } : characterFace(character))} />}
      name={speaker(message, character, me, modelName)}
      time={timeOfDay(version.at)}
      mine={mine && editing === null}
      mark={mark}
      badges={badges}
      after={after}
      tools={tools}
      stay={editing !== null || Boolean(wide && switcher) || (!opening && Boolean(remark)) || listening}
      plain={editing !== null}
      id={message.id}
      found={found}
      marked={marked}
      writing={live || reveal.revealing}
      sound={listening && reading.playing ? { still: reading.paused, note: reading.paused ? ACTS.pause.label : undefined } : undefined}
      rooms={rooms.map((room) => room.shown !== 'hidden' && (
        <MessageRoom key={room.module} name={room.name} owner={room.module} height={room.height} folded={room.shown === 'folded'} labels={ROOM_FOLD} onFold={(folded) => actions.showRoom(room.module, folded ? 'folded' : null)} />
      ))}
    >
      {body}
      {/* The wait's line goes on under the text as it comes, the same clock, and 사용량 표시's capsule takes its place once the receipt lands. */}
      {live && !empty && message.reading && (usageShown ? <Writing reading={message.reading} text={version.text} reasoning={version.reasoning ?? ''} /> : <Elapsed note={WRITING} since={message.reading.at} />)}
      {usageShown && receipt && !live && !failed && editing === null && (
        <Usage {...usageLine(receipt)} facts={usageFacts(receipt)} more={{ label: '자세히', onClick: () => actions.info(message.id) }} />
      )}
    </StoryMessage>
  );
}, rowEqual<Props>({ actions: Object.is, modelMenu: Object.is, row: sameParts }));

function Remark({ remark, fresh, onSeen }: { remark: Stored<'remark'>; fresh: boolean; onSeen: () => void }) {
  const { mascot, expression, line } = remark.value;
  const pictures = MASCOT_PICTURES[mascot];
  return <MascotRemark face={pictures.face} picture={pictures.expressions[expression]} name={MASCOTS[mascot].name} line={line} fresh={fresh} onSeen={onSeen} />;
}

// since: when the wait began, which a page left and come back to still counts from. written: what the reply wrote so far.
function Elapsed({ note, since, written }: { note: string; since: number; written?: string | null }) {
  const now = useNow(Infinity);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return <Waiting note={`${note} · ${written ? `${written} · ` : ''}${seconds}초`} />;
}

// 사용량 표시 on, the line also says what this call wrote so far.
function Writing({ reading, text, reasoning }: { reading: Reading; text: string; reasoning: string }) {
  const written = useTokens([text.slice(reading.text), reasoning.slice(reading.reasoning)]);
  return <Elapsed note={WRITING} since={reading.at} written={writtenSoFar(written)} />;
}

// The character's face, the app's own where the chat has no character.
export const characterFace = (character: { name: string; image: string | null } | null) => (character ? { face: character.name, image: character.image } : { face: Bot });

export const speaker = (message: Message, character: { name: string } | null, me: { name: string } | null, modelName: string | null) =>
  message.role === 'user' ? (me?.name ?? NO_PERSONA) : (character?.name ?? shown(message).receipt?.modelName ?? modelName ?? '모델');

// Without the bot's style, only the chat's own pictures show: its inlays, whose markup alone the plain display keeps.
const withPictures = (html: string, { bot, url }: { bot: boolean; url: PictureUrl }) => resolveAssets(html, bot ? url : (kind, id) => (kind === 'inlay' ? url(kind, id) : undefined));
export const shownHtml = (text: string, decor: { bot: boolean; url: PictureUrl }) => withPictures(storyHtml(text, decor.bot), decor);
