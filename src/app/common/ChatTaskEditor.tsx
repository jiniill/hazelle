import type { Feature } from '../../model/features';
import { setCharacterTask, setIllustrate, setSpeech, setTranslate, setVoices, speechSwitches, translateSwitches, illustrateSwitches } from '../../runtime/library/characters';
import { sceneWriterOf } from '../../runtime/tasks/illustrate';
import type { Overview } from '../../runtime/tasks/overview';
import { translatorOf } from '../../runtime/tasks/translate';
import { useCaptured, useStore } from '../session';
import { navigate } from '../shell/router';
import { useToast } from '../toast';
import { Button, Callout, Row, seekRow, Stack, Text } from '../ui';
import { AgentSwitches } from './AgentSwitches';
import { FeatureSwitches } from './FeatureSwitches';
import { IllustrateHolder, IllustrateRows } from './IllustrateRows';
import { useMemoryEditor } from './MemoryFields';
import type { ChatTarget } from './ReplySettings';
import { SpeechRows } from './SpeechRows';
import type { PromptDoor } from './TaskPrompt';
import { TranslateRows } from './TranslateRows';
import { taskState } from './taskState';
import { characterChats, FEATURE_NAMES, SCOPE, SETTINGS, TALK_PROMPT, TOOL, heldBy, opens, resetTo } from './words';

type Props = { current: ChatTarget; overview: Overview; feature: Feature; quick?: boolean };
type CharacterFeature = 'translate' | 'illustrate' | 'speech';

const target = (name: string) => `변경 대상 · ${name}`;

export function MemoryPromptNotice({ overview }: { overview: Overview }) {
  const { issue } = taskState(overview, 'memory');
  if (issue?.kind !== 'memory-block') return null;
  const { prompt } = overview.talk;
  const open = () => navigate(prompt.kind === 'prompt' ? { kind: 'prompt', id: prompt.prompt.id, pane: null } : { kind: 'prompts', place: null, sort: 'conversation' });
  return <Callout tone="warn" action={{ label: opens(TALK_PROMPT), onClick: open }}>{issue.why}</Callout>;
}

export function ChatTaskEditor({ current, overview, feature, quick = false }: Props) {
  const { chat, actions } = current;
  const task = overview.tasks.find((each) => each.feature === feature);
  const active = overview.allowed[feature];
  const { issue } = taskState(overview, feature);
  const holder = task && 'held' in task.runs ? task.runs.held : null;
  const owner = { kind: 'chat', chat } as const;
  function shared() {
    navigate({ kind: 'feature', feature });
    if (issue?.row) seekRow(issue.row);
  }
  const perCharacter = feature === 'translate' || feature === 'illustrate' || feature === 'speech';
  return (
    <Stack gap="related">
      {(!quick || !active || chat.features?.[feature] !== undefined) && !(holder && feature === 'memory') && (
        <FeatureSwitches only={feature} owner={owner} own={chat.features} onChange={actions.setFeature} />
      )}
      {holder && feature === 'memory' && (
        <Callout tone="tip" action={{ label: opens(TOOL), onClick: () => navigate({ kind: 'plugin', id: holder.module }) }}>
          {`${heldBy(feature, holder.tool.manifest.displayName)}.`}
        </Callout>
      )}
      {holder && active && feature === 'illustrate' && (
        <IllustrateHolder holder={holder} action={<Button variant="secondary" size="sm" onClick={() => navigate({ kind: 'plugin', id: holder.module })}>{opens(TOOL)}</Button>} />
      )}
      {active && !(holder && feature === 'memory') && (
        <>
          {issue?.kind === 'memory-block' ? <MemoryPromptNotice overview={overview} /> :
            issue && (quick || !perCharacter) && <Callout tone="warn">{issue.why}</Callout>}
          {feature === 'memory' ? <MemoryEditor current={current} /> :
            perCharacter ? <CharacterEditor current={current} feature={feature} quick={quick} /> :
            feature === 'agents' ? <AgentSwitches owner={owner} own={chat.agents ?? []} onChange={actions.setAgent} /> : null}
        </>
      )}
      {!quick && (
        <Row kind="actions">
          <Button variant="link" size="sm" onClick={shared}>{opens(`${SCOPE.default} ${FEATURE_NAMES[feature]} ${SETTINGS}`)}</Button>
        </Row>
      )}
    </Stack>
  );
}

function MemoryEditor({ current }: { current: ChatTarget }) {
  const { fields, reset, words } = useMemoryEditor(current.id, current.chat);
  return (
    <>
      <Text variant="note">{[target(SCOPE.chat), words].filter(Boolean).join(' · ')}</Text>
      {fields}
      {reset && <Row kind="actions">{reset}</Row>}
    </>
  );
}

// The first edit in this scope belongs to the indicated character even while it still follows 공용.
function CharacterEditor({ current, feature, quick }: { current: ChatTarget; feature: CharacterFeature; quick: boolean }) {
  const { chat, name } = current;
  const id = chat.character;
  const card = id ? { name } : null;
  const store = useStore();
  const toast = useToast();
  const task = useCaptured((store) => {
    switch (feature) {
      case 'translate': return { feature, value: translateSwitches(store, id), translation: translatorOf(store, chat) };
      case 'illustrate': return { feature, value: illustrateSwitches(store, id), sceneWriter: sceneWriterOf(store, chat) };
      case 'speech': return { feature, value: speechSwitches(store, id) };
    }
  }, [chat, feature]);
  const editPrompt = (door: PromptDoor) => navigate(door ? { kind: 'prompt', ...door } : { kind: 'prompts', place: null, sort: feature === 'illustrate' ? 'illustrate' : 'translate' });
  return (
    <>
      <Text variant="note">{target(card ? characterChats(name) : SCOPE.default)}</Text>
      {task.feature === 'translate' ? (
        <TranslateRows
          quick={quick}
          translate={{ ...task.value, own: !!id }}
          translation={task.translation}
          card={card}
          opens="down"
          onChange={(change) => toast.settled(id ? setCharacterTask(store, id, 'translate', change) : setTranslate(store, null, change))}
          onEditPrompt={editPrompt}
        />
      ) : task.feature === 'illustrate' ? (
        <IllustrateRows
          illustrate={{ ...task.value, own: !!id }}
          sceneWriter={task.sceneWriter}
          hide={'held' in task.sceneWriter ? task.sceneWriter.held.tool.manifest.illustrate?.hide : undefined}
          card={card}
          opens="down"
          onChange={(change) => toast.settled(id ? setCharacterTask(store, id, 'illustrate', change) : setIllustrate(store, null, change))}
          onEditPrompt={editPrompt}
        />
      ) : (
        <SpeechRows
          speech={{ ...task.value, own: !!id }}
          card={card}
          opens="down"
          onChange={(change) => toast.settled(id ? setCharacterTask(store, id, 'speech', change) : setSpeech(store, null, change))}
          onVoices={(change) => toast.settled(setVoices(store, id, change))}
        />
      )}
      {id && task.value.own && (
        <Row kind="actions">
          <Button variant="link" size="sm" onClick={() => toast.settled(setCharacterTask(store, id, feature, null))}>{resetTo(SCOPE.default)}</Button>
        </Row>
      )}
    </>
  );
}
