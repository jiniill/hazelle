import { useState, type ReactNode } from 'react';
import { entryName } from '../../connectors/types';
import type { IllustrateSwitches, Rung } from '../../model/illustration';
import type { ToolUnit } from '../../model/tool';
import type { IllustrateSetup } from '../../runtime/library/characters';
import type { IllustrateOption } from '../../tool-api/manifest';
import { drawingModels, imageRoute, type ImageRoute, type sceneWriterOf } from '../../runtime/tasks/illustrate';
import { useConnections, useStore } from '../session';
import { navigate } from '../shell/router';
import { Button, ChipButton, Menu, MenuHeading, MenuItem, NumberInput, Row, Section, SettingGroup, SettingRow, Switch, Text } from '../ui';
import { ACTS, addOf, newOf } from './acts';
import { DetailFold } from './DetailFold';
import { EntryList } from './EntryList';
import { ModelChoices } from './ModelChoices';
import { describeIllustrateFailure } from './failure';
import { readTyped } from './typedNumber';
import { appliesTo, TaskModelRow, TaskPromptMenu, type PromptDoor } from './TaskPrompt';
import { taskRuns } from './taskRuns';
import { ToolFields } from './ToolSetting';
import { EVERY_CHAT, follows, heldBy, NO_IMAGE_MODEL, NOT_STARRED, TASK_MODELS, IMAGE_MODEL } from './words';

type Props = {
  illustrate: IllustrateSetup;
  // held: 장면 작성 모델 is not shown.
  sceneWriter: ReturnType<typeof sceneWriterOf>;
  hide?: readonly IllustrateOption[];
  card: { name: string } | null;
  opens: 'up' | 'down';
  onChange: (change: Partial<IllustrateSwitches>) => void;
  onEditPrompt: (door: PromptDoor) => void;
  // Rows that belong with the switch, such as the chat's 캐릭터별 설정.
  children?: ReactNode;
};

// The plugin that holds a chat's 삽화, over the rows it leaves shown: the fields it marked for 삽화 (illustrate: true),
// which its own page writes too, or else the line that says it holds it. action: what opens the plugin from here.
export function IllustrateHolder({ holder, action }: { holder: ToolUnit; action: ReactNode }) {
  const { manifest, settings } = holder.tool;
  const fields = manifest.settings.filter((field) => field.illustrate);
  return fields.length ? (
    <Section level={3} title={manifest.displayName} help={EVERY_CHAT} tag={{ label: '삽화 담당' }} action={action}>
      <SettingGroup label={manifest.displayName}>
        <ToolFields module={holder.module} fields={fields} settings={settings} />
      </SettingGroup>
    </Section>
  ) : (
    <Row kind="spread">
      <Text variant="note">{`${heldBy('illustrate', manifest.displayName)}.`}</Text>
      {action}
    </Row>
  );
}

// Share these rows between chat dialog and global settings; details count only explicitly set values.
export function IllustrateRows({ illustrate, sceneWriter, hide = [], card, opens, onChange, onEditPrompt, children }: Props) {
  const routes = drawingModels(useConnections());
  const ladder = !hide.includes('ladder');
  const pov = !hide.includes('pov');
  const comic = !hide.includes('comic');
  const set = [ladder && illustrate.ladder.length > 0, pov && illustrate.pov, comic && illustrate.comic, illustrate.spend, illustrate.model !== undefined, illustrate.prompt !== undefined].filter(Boolean).length;
  const group = (
    <SettingGroup label="삽화">
      <SettingRow
        label="자동 삽화"
        help={{ text: '응답을 받을 때마다 삽화를 만들어요. 만들 때마다 연결된 이미지 모델의 사용량이 차감돼요.', demo: { name: 'autoIllustrate' } }}
        control={<Switch label="자동 삽화" checked={illustrate.auto} onChange={(auto) => onChange({ auto })} />}
      />
      <SettingRow
        label={IMAGE_MODEL}
        error={routes.length ? undefined : NO_IMAGE_MODEL}
        control={
          routes.length ? (
            <ImageModelMenu routes={routes} illustrate={illustrate} card={card} opens={opens} onPick={onChange} />
          ) : (
            <Button variant="ghost" size="sm" onClick={() => navigate({ kind: 'add-connection' })}>
              {newOf('연결')}
            </Button>
          )
        }
      />
      {!('held' in sceneWriter) && (
        <TaskModelRow
          label={TASK_MODELS.illustrate}
          own={illustrate.sceneModel}
          runs={taskRuns(sceneWriter, describeIllustrateFailure)}
          onPick={(ref) => onChange({ sceneModel: ref ?? undefined })}
        />
      )}
      {children}
    </SettingGroup>
  );
  return (
    <DetailFold set={set} above={group}>
      {ladder && <PictureLadder ladder={illustrate.ladder} onChange={(ladder) => onChange({ ladder: ladder.length ? ladder : undefined })} />}
      {pov && <SettingRow
        label="페르소나 시점"
        help={{ text: '페르소나의 눈으로 보는 장면을 그려요. 페르소나는 삽화에 나오지 않아요.', demo: { name: 'pov', ways: { on: illustrate.pov } } }}
        control={<Switch label="페르소나 시점" checked={illustrate.pov} onChange={(pov) => onChange({ pov })} />}
      />}
      {comic && <SettingRow
        label="만화 형식"
        help={{ text: '한 장을 여러 컷으로 나뉜 만화 페이지로 그려요. 말풍선 속 글자는 이미지 모델이 임의로 그려서 읽을 수 없어요.', demo: { name: 'comic', ways: { on: illustrate.comic } } }}
        control={<Switch label="만화 형식" checked={illustrate.comic} onChange={(comic) => onChange({ comic })} />}
      />}
      <SettingRow
        label="유료 생성 시 확인 생략"
        help="요금이 나갈 때도 물어보지 않고 만들어요."
        control={<Switch label="유료 생성 시 확인 생략" checked={illustrate.spend} onChange={(spend) => onChange({ spend })} />}
      />
      <SettingRow
        label="삽화 프롬프트"
        control={<TaskPromptMenu task="illustrate" chosen={illustrate.prompt} heading={appliesTo(card, illustrate.own)} opens={opens} onPick={(prompt) => onChange({ prompt })} onEdit={onEditPrompt} />}
      />
    </DetailFold>
  );
}

const RUNG = 3000;

type Draft = { from: string; count: string };
type Read = { ok: true; rung: Rung } | { ok: false; error: string };
type Readable = Extract<Read, { ok: true }>;

function readRung({ from, count }: Draft, before: Rung | null): Read {
  const least = { from: (before?.from ?? 0) + 1, count: (before?.count ?? 1) + 1 };
  const length = readTyped(from, true);
  if (!length.ok) return length;
  if (length.value < least.from) return { ok: false, error: `${least.from.toLocaleString('ko-KR')}자 이상으로 입력해 주세요.` };
  const pictures = readTyped(count, true);
  if (!pictures.ok) return pictures;
  if (pictures.value < least.count) return { ok: false, error: `${least.count}장 이상으로 입력해 주세요.` };
  return { ok: true, rung: { from: length.value, count: pictures.value } };
}

// Each read against the last rung that reads.
function readAll(drafts: Draft[]): Read[] {
  const read: Read[] = [];
  let before: Rung | null = null;
  for (const draft of drafts) {
    const rung = readRung(draft, before);
    if (rung.ok) before = rung.rung;
    read.push(rung);
  }
  return read;
}

const draftOf = ({ from, count }: Rung): Draft => ({ from: String(from), count: String(count) });

// 삽화 수 (model/illustration pictureCount): one picture, and each rung's count from its length on. The ladder is saved
// only while every rung reads.
function PictureLadder({ ladder, onChange }: { ladder: Rung[]; onChange: (ladder: Rung[]) => void }) {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const shown = drafts ?? ladder.map(draftOf);
  const read = readAll(shown);
  const change = (next: Draft[]) => {
    setDrafts(next);
    const rungs = readAll(next);
    if (rungs.every((rung) => rung.ok)) onChange(rungs.map((rung) => (rung as Readable).rung));
  };
  const last = read.findLast((rung): rung is Readable => rung.ok)?.rung;
  return (
    <EntryList
      entries={shown}
      onChange={change}
      name={(at) => `${at + 1}단계`}
      blank={draftOf({ from: (last?.from ?? 0) + RUNG, count: (last?.count ?? 1) + 1 })}
      addLabel={addOf('단계')}
      removed={(at) => `${at + 1}단계를 삭제했어요.`}
      head={(add) => (
        <SettingRow
          label="삽화 수"
          help="응답이 길면 삽화를 여러 장 생성해요. 글자 수는 태그를 제외하고 계산해요."
          description={ladder.length ? undefined : '응답마다 1장'}
          control={
            <Button variant="ghost" size="sm" icon={ACTS.create.icon} onClick={add.onClick}>
              {add.label}
            </Button>
          }
        />
      )}
    >
      {({ value: draft, index: at, name, set, remove }) => {
        const rung = read[at]!;
        return (
          <SettingRow
            label={name}
            sentence={
              <>
                <NumberInput label={`${name} 글자 수`} value={draft.from} unit="자" invalid={!rung.ok} onChange={(from) => set({ ...draft, from })} />
                {' 이상 '}
                <NumberInput label={`${name} 장 수`} value={draft.count} unit="장" invalid={!rung.ok} onChange={(count) => set({ ...draft, count })} />
              </>
            }
            error={rung.ok ? undefined : rung.error}
            control={remove}
          />
        );
      }}
    </EntryList>
  );
}

// One no longer added shows as missing, never as another model.
function ImageModelMenu({ routes, illustrate, card, opens, onPick }: Pick<Props, 'illustrate' | 'card' | 'opens'> & { routes: ImageRoute[]; onPick: Props['onChange'] }) {
  const own = illustrate.model;
  const choice = imageRoute(useStore(), own);
  return (
    <Menu
      place={opens === 'up' ? 'above-end' : 'below-end'}
      label={IMAGE_MODEL}
      trigger={(opener) => <ChipButton variant="field" opens={opens} label={'kind' in choice ? NOT_STARRED : entryName(choice.model)} title={IMAGE_MODEL} tone={'kind' in choice ? 'warn' : 'plain'} {...opener} />}
    >
      <MenuHeading>{appliesTo(card, illustrate.own)}</MenuHeading>
      <MenuItem label={follows(`첫 ${IMAGE_MODEL}`)} description={entryName(routes[0]!.model)} checked={!own} onClick={() => onPick({ model: undefined })} />
      <ModelChoices routes={routes} current={own ?? null} onPick={(model) => onPick({ model })} />
    </Menu>
  );
}
