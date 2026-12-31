import { MessageSquare } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { Role } from '../../connectors/assignment';
import { setDefaultModel } from '../../runtime/models/assignment';
import { setIllustrate, setTranslate } from '../../runtime/library/characters';
import { conversationName } from '../common/ChatPromptPicker';
import { replyOverrides } from '../common/ReplySettings';
import { TaskItem } from './TaskItem';
import { ScopePicker, useSettingsScope } from './SettingsScope';
import type { TaskRun } from '../../runtime/tasks/overview';
import { findStarred, ROLE_ROWS, RolePicker } from '../common/RolePicker';
import { AccountTaskModel, TaskModelRow } from '../common/TaskPrompt';
import { CHAT_HOME, TALK_PROMPT, DEFAULT_MODELS_FAILED, FINDINGS, inFeature, inSettings, MODEL_ROLES, NOT_STARRED, opens, PAGES, TASK_MODELS, PROMPT_MODELS } from '../common/words';
import { useConnections, useSettings, useStore } from '../session';
import { backBar, navigate } from '../shell/router';
import type { Back, Route } from '../shell/routes';
import { useToast } from '../toast';
import { Button, Callout, Disclosure, FlowMap, Icon, List, ListItem, NavBar, Row, Screen, Section, seekRow, SettingGroup } from '../ui';
import { saidOf } from '../common/taskState';
import { findingsOf, LEGEND, mapOf, usesByModel, type Finding, type Target } from './setup';

export function SetupScreen({ back }: { back: Back | null }) {
  const connections = useConnections();
  const { current, available, overview, behind, label, scope } = useSettingsScope();
  const overrides = replyOverrides(behind);
  const [picked, setPicked] = useState<string | null>(null);
  const { findings, groups, map } = useMemo(() => {
    const findings = findingsOf(overview, available);
    return { findings, groups: usesByModel(overview, available), map: mapOf(overview, connections, available, findings) };
  }, [overview, connections, available]);
  function fix({ edit, seek }: Finding) {
    if (edit === 'aux') navigate({ kind: 'models' });
    else if (edit === 'talk' || edit === 'main') navigate({ kind: 'features', ...scope });
    else navigate({ kind: 'feature', feature: edit, ...scope });
    if (edit === 'talk') seekRow(TALK_PROMPT);
    else if (seek) seekRow(seek);
  }
  const target = picked === null ? undefined : map.targets.get(picked);
  const title = map.columns.flatMap(({ nodes }) => nodes).find(({ id }) => id === picked);

  return (
    <Screen width="page" top={<NavBar title={PAGES.setup} {...backBar(back)} description={label} actions={<ScopePicker route={{ kind: 'setup' }} />} />}>
      {findings.length > 0 && (
        <Section title={FINDINGS} note={`${findings.length}개`}>
          <List label={FINDINGS} box>
            {findings.map((finding) => (
              <ListItem key={finding.node} title={finding.title} description={finding.why} onClick={() => fix(finding)} />
            ))}
          </List>
        </Section>
      )}
      {groups.map(({ key, title, note, entries }) => (
        <Section key={key} title={title} note={note}>
          <List label={title} box places>
            {entries.map((feature) => feature === 'talk' ? (
              <ListItem
                key={feature}
                leading={<Icon icon={MessageSquare} size="sm" />}
                title={PAGES.chat}
                description={[overrides.model, overrides.prompt].filter(Boolean).join(' / ') || undefined}
                note={conversationName(overview.talk.prompt, overview.talk.out)}
                onClick={() => navigate({ kind: 'features', ...scope })}
              />
            ) : <TaskItem key={feature} feature={feature} />)}
          </List>
        </Section>
      ))}
      <Disclosure label="모델 연결 보기">
        <FlowMap
          label={PAGES.setup}
          columns={map.columns}
          edges={map.edges}
          picked={target ? picked : null}
          onPick={setPicked}
          legend={LEGEND}
          detail={
            target &&
            title && (
              <Section title={title.lead ?? title.title} level={3}>
                {findings
                  .filter(({ node }) => node === picked)
                  .map(({ why }) => (
                    <Callout key={why} tone="warn">
                      {why}
                    </Callout>
                  ))}
                <Detail target={target} shared={!current} />
              </Section>
            )
          }
        />
      </Disclosure>
    </Screen>
  );
}

// 공용's pickers where the page shows 공용; a chat's own choices are made in the chat, so its detail only leads on.
function Detail({ target, shared }: { target: Target; shared: boolean }) {
  const { scope } = useSettingsScope();
  switch (target.kind) {
    case 'connection':
      return <Door label={opens(PAGES.connections)} to={{ kind: 'connection', id: target.connection.id }} />;
    case 'model':
      return <Door label={opens(target.name)} to={{ kind: 'model', ...target.ref }} />;
    case 'role':
      return (
        <>
          {shared && (
            <SettingGroup label={MODEL_ROLES[target.role]}>
              <DefaultModel role={target.role} />
            </SettingGroup>
          )}
          <Door label={opens(inSettings('models'))} to={{ kind: 'models' }} />
        </>
      );
    case 'talk':
      return (
        <>
          {shared && (
            <SettingGroup label={PAGES.chat}>
              <DefaultModel role="main" />
            </SettingGroup>
          )}
          {shared && <Pins pins={target.pins} />}
          <Door label={opens(CHAT_HOME)} to={{ kind: 'features', ...scope }} />
        </>
      );
    case 'task':
      return (
        <>
          {shared && (
            <SettingGroup label={TASK_MODELS[target.task.feature]}>
              <TaskModel task={target.task} />
            </SettingGroup>
          )}
          <Door label={opens(inFeature(target.task.feature))} to={{ kind: 'feature', feature: target.task.feature, ...scope }} />
        </>
      );
  }
}

function Door({ label, to }: { label: string; to: Route }): ReactNode {
  return (
    <Row kind="actions">
      <Button variant="secondary" size="sm" onClick={() => navigate(to)}>
        {label}
      </Button>
    </Row>
  );
}

function DefaultModel({ role }: { role: Role }) {
  const store = useStore();
  const toast = useToast();
  const own = useSettings().models[role];
  return (
    <RolePicker
      role={role}
      {...ROLE_ROWS[role]}
      own={own}
      connections={useConnections()}
      onPick={(ref) => toast.settled(setDefaultModel(store, role, ref), DEFAULT_MODELS_FAILED)}
    />
  );
}

// The conversation prompts that talk on a 대화 모델 of their own, each opening at its 모델 pane.
function Pins({ pins }: { pins: Extract<Target, { kind: 'talk' }>['pins'] }) {
  const connections = useConnections();
  return (
    pins.length > 0 && (
      <List label={PROMPT_MODELS} box places>
        {pins.map(({ prompt, ref }) => (
          <ListItem key={prompt.id} title={prompt.value.name} note={findStarred(ref, connections)?.name ?? NOT_STARRED} onClick={() => navigate({ kind: 'prompt', id: prompt.id, pane: 'model' })} />
        ))}
      </List>
    )
  );
}

function TaskModel({ task }: { task: TaskRun }) {
  const store = useStore();
  const toast = useToast();
  const runs = saidOf(task);
  if (!runs) return null;
  switch (task.feature) {
    case 'translate':
      return <TaskModelRow label={TASK_MODELS.translate} own={task.own} runs={runs} onPick={(ref) => toast.settled(setTranslate(store, null, { model: ref ?? undefined }))} />;
    case 'illustrate':
      return <TaskModelRow label={TASK_MODELS.illustrate} own={task.own} runs={runs} onPick={(ref) => toast.settled(setIllustrate(store, null, { sceneModel: ref ?? undefined }))} />;
    default:
      return <AccountTaskModel task={task.feature} runs={runs} />;
  }
}
