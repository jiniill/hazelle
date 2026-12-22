import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { setInk, setUsageShown } from '../../runtime/chat/chat-context';
import { STARTER_PRESETS, presetsOf } from '../../model/settings';
import { addStarters, savedLooks } from '../../runtime/library/looks';
import { CacheNoteRow } from '../common/CacheNoteRow';
import { ACTS } from '../common/acts';
import { readPicturePercent } from '../common/picturePercent';
import { HidePicturesRow, presetChoices, ReadingRows } from '../common/ReadingRows';
import { LOOK_SAMPLE } from '../common/lookSample';
import { choices, SIDE, lookOf, presetOf, type Preset } from '../common/reading';
import { usePresetActs } from '../common/usePresetActs';
import { useTypedNumber } from '../common/typed';
import { reader } from '../common/typedNumber';
import { MOVE_FAILED, CHAT_LOOK, DETAIL, detailLabel, DEVICE, DEVICE_ONLY, scopeTag, PICTURE_PLACE, PRESET, PRESET_GONE, PRESET_GONE_CHIP, READING_RAIL, REPLY_INK, SAVE_FAILED } from '../common/words';
import { useDisplay } from '../display';
import { useSettings, useStore } from '../session';
import { DeviceSettings } from './DeviceSettings';
import type { Back } from '../shell/routes';
import { useToast } from '../toast';
import { ACCENT, BG, Button, DIALOGUE, QUOTE_SHAPE, ChoiceGroup, ColorDot, Disclosure, INK, MenuItem, NumberInput, Section, SettingGroup, SettingRow, Swatches, Switch, MODE, type Mode } from '../ui';

const SLOTS: Record<Mode, string> = { light: '밝은 모드일 때', dark: '어두운 모드일 때' };
const SLOT_KEYS = Object.keys(SLOTS) as Mode[];

const colorChoices = <T extends string>(pick: 'bg' | 'ink' | 'accent' | 'dialogue', labels: Record<T, string>) =>
  choices(labels).map((option) => ({ ...option, mark: <ColorDot pick={pick} value={option.value} /> }));

export function DisplayScreen({ back }: { back: Back | null }) {
  const { reading, display, presets, unread, changeDisplay, pick, followSystem, assign } = useDisplay();
  const store = useStore();
  const toast = useToast();
  const looks = savedLooks(store);
  const saved = presetsOf(useSettings());
  const current = presetOf(presets, reading, display);
  const missing = (mode: Mode) => display.follow !== null && !presets.some((preset) => preset.id === display.follow![mode]);
  // Folded, a slot whose preset is gone would say so to no one.
  const [detailOpen, setDetailOpen] = useState(() => SLOT_KEYS.some(missing));

  const move = (from: number, to: number) => toast.settled(looks.move(presets[from]!.id, presets[to]!.id), MOVE_FAILED);
  const acts = usePresetActs({
    count: presets.length,
    current,
    keep: { add: (name) => looks.add({ id: crypto.randomUUID(), name, look: lookOf(reading, display) }), over: ({ id }) => looks.edit(id, { look: lookOf(reading, display) }) },
    rename: ({ id }: Preset, name) => looks.edit(id, { name }),
    remove: ({ id }) => looks.remove(id),
    restore: looks.restore,
  });

  const swatch = (preset: Preset) => ({ name: preset.name, ...preset.look, pressed: preset === current, onPick: () => pick(preset) });
  const menu = (preset: Preset, index: number) =>
    acts.items(
      preset,
      <>
        {index > 0 && <MenuItem icon={ArrowLeft} label="앞으로 옮기기" onClick={() => move(index, index - 1)} />}
        {index < presets.length - 1 && <MenuItem icon={ArrowRight} label="뒤로 옮기기" onClick={() => move(index, index + 1)} />}
      </>,
    );
  return (
    <DeviceSettings page="display" back={back}>
      <Section
        title={PRESET.noun}
        note={unread > 0 ? `읽지 못한 ${PRESET.noun} ${unread}개` : undefined}
        action={
          !current && (
            <Button variant="ghost" onClick={acts.save!}>
              현재 설정 저장
            </Button>
          )
        }
      >
        <Swatches label={PRESET.noun} sample={LOOK_SAMPLE} items={presets.map((preset, index) => ({ ...swatch(preset), menu: menu(preset, index) }))} onMove={move} />
        {STARTER_PRESETS.some(({ id }) => !saved.some((look) => look.id === id)) && (
          <Button variant="link" onClick={() => toast.settled(addStarters(store), SAVE_FAILED)}>
            {`기본 ${PRESET.noun} ${ACTS.restore.label}`}
          </Button>
        )}
        <Disclosure label={detailLabel(display.follow ? 1 : 0)} open={detailOpen} onOpen={setDetailOpen}>
          <SettingGroup label={DETAIL}>
            <SettingRow
              label="시스템 설정 연동"
              description={DEVICE}
              help={{ text: '기기의 밝은·어두운 모드에 맞춰 프리셋을 자동으로 전환해요. 직접 변경한 값은 모드가 바뀔 때 프리셋 설정으로 돌아가요.', demo: { name: 'followSystem' } }}
              control={<Switch label="시스템 설정 연동" checked={display.follow !== null} disabled={display.follow === null && presets.length === 0} onChange={followSystem} />}
            />
            {display.follow &&
              SLOT_KEYS.map((mode) => (
                <SettingRow
                  key={mode}
                  label={SLOTS[mode]}
                  error={missing(mode) ? PRESET_GONE : undefined}
                  control={<ChoiceGroup layout="fit" label={SLOTS[mode]} options={presetChoices(presets)} value={missing(mode) ? null : display.follow![mode]} empty={PRESET_GONE_CHIP} onChange={(picked) => assign(mode, presets.find((preset) => preset.id === picked)!)} />}
                />
              ))}
          </SettingGroup>
        </Disclosure>
      </Section>
      {acts.dialog}
      <Section title="색" tag={{ label: DEVICE_ONLY }}>
        <SettingGroup label="색">
          <SettingRow label="모드" control={<ChoiceGroup layout="fit" label="모드" options={choices(MODE)} value={display.mode} onChange={(mode) => changeDisplay({ mode })} />} />
          <SettingRow
            label="배경"
            help="봇이 직접 꾸민 부분은 기본 배경에 맞춰져 있어서, 다른 배경에선 어색할 수 있어요."
            control={<ChoiceGroup label="배경" options={colorChoices('bg', BG)} value={display.bg} onChange={(bg) => changeDisplay({ bg })} />}
          />
          <SettingRow label="글자" control={<ChoiceGroup label="글자" options={colorChoices('ink', INK)} value={display.ink} onChange={(ink) => changeDisplay({ ink })} />} />
          <SettingRow label="대사" control={<ChoiceGroup label="대사" options={colorChoices('dialogue', DIALOGUE)} value={display.dialogue} onChange={(dialogue) => changeDisplay({ dialogue })} />} />
          <SettingRow label="강조" control={<ChoiceGroup label="강조" options={colorChoices('accent', ACCENT)} value={display.accent} onChange={(accent) => changeDisplay({ accent })} />} />
        </SettingGroup>
      </Section>
      <Section title="이미지" tag={{ label: DEVICE_ONLY }}>
        <SettingGroup label="이미지">
          <HidePicturesRow />
          <PictureWidestRow />
          <SettingRow
            label="가로 이미지는 꽉 채우기"
            help={{ text: '가로가 세로보다 긴 이미지는 최대 폭과 상관없이 읽기 폭을 꽉 채워요.', demo: { name: 'wideFill', ways: { on: display.wideFill } } }}
            control={<Switch label="가로 이미지는 꽉 채우기" checked={display.wideFill} onChange={(wideFill) => changeDisplay({ wideFill })} />}
          />
          <SettingRow
            label="삽화를 본문에 넣기"
            help={{ text: '넓은 화면에서도 삽화를 옆에 띄우지 않고 그 문단 바로 뒤에 넣어요.', demo: { name: 'inlineIllustrations', ways: { on: display.inlineIllustrations } } }}
            control={<Switch label="삽화를 본문에 넣기" checked={display.inlineIllustrations} onChange={(inlineIllustrations) => changeDisplay({ inlineIllustrations })} />}
          />
          <SettingRow
            label={PICTURE_PLACE}
            help={{ text: '넓은 화면에서 삽화와 캐릭터 이미지를 채팅 어느 쪽에 둘지 정해요.', demo: { name: 'pictureSide', ways: { labels: [SIDE.right, SIDE.left], now: display.pictureSide === 'right' ? 0 : 1 } } }}
            control={<ChoiceGroup layout="fit" label={PICTURE_PLACE} options={choices(SIDE)} value={display.pictureSide} onChange={(pictureSide) => changeDisplay({ pictureSide })} />}
          />
          <SettingRow
            label="캐릭터 이미지 크게 보기"
            help={{ text: '넓은 화면에서 채팅 옆에 캐릭터 이미지를 크게 띄워요.', demo: { name: 'portrait' } }}
            control={<Switch label="캐릭터 이미지 크게 보기" checked={display.portrait} onChange={(portrait) => changeDisplay({ portrait })} />}
          />
        </SettingGroup>
      </Section>
      <Section title="텍스트" tag={{ label: DEVICE_ONLY }}>
        <SettingGroup label="텍스트">
          <ReadingRows />
          <SettingRow label="대사 따옴표" control={<ChoiceGroup layout="fit" label="대사 따옴표" options={choices(QUOTE_SHAPE)} value={display.quotes} onChange={(quotes) => changeDisplay({ quotes })} />} />
          <SettingRow
            label={READING_RAIL}
            help="화면보다 훨씬 긴 메시지를 읽는 동안, 어디까지 읽었는지 메시지 왼쪽에 선으로 보여 줘요."
            control={<Switch label={READING_RAIL} checked={display.readingRail} onChange={(readingRail) => changeDisplay({ readingRail })} />}
          />
        </SettingGroup>
      </Section>
      <Section title={CHAT_LOOK} tag={scopeTag('default')}>
        <SettingGroup label={CHAT_LOOK}>
          <InkRow />
          <UsageShownRow />
          <CacheNoteRow />
        </SettingGroup>
      </Section>
    </DeviceSettings>
  );
}

// Unlike a character's, this one is never empty: it is what an empty one follows.
const readWidest = reader((draft) => readPicturePercent(draft) ?? null, readPicturePercent.error);

function PictureWidestRow() {
  const { display, changeDisplay } = useDisplay();
  const widest = useTypedNumber(readWidest, display.pictureWidest, { onChange: (pictureWidest) => changeDisplay({ pictureWidest }) });
  return (
    <SettingRow
      label="이미지 최대 폭"
      help="읽기 폭 대비 비율이에요."
      error={widest.error}
      control={<NumberInput label="이미지 최대 폭" value={widest.text} unit="%" invalid={widest.error !== undefined} onChange={widest.change} />}
    />
  );
}

// An account's setting, not this device's: the usage line is part of the reply wherever it is read.
function InkRow() {
  const store = useStore();
  const toast = useToast();
  const { ink } = useSettings();
  return <SettingRow label={REPLY_INK.label} help={{ text: REPLY_INK.help, demo: { name: 'ink', ways: { on: ink !== undefined } } }} changed={ink !== undefined} control={<Switch label={REPLY_INK.label} checked={ink !== undefined} onChange={(on) => toast.settled(setInk(store, on))} />} />;
}

function UsageShownRow() {
  const store = useStore();
  const toast = useToast();
  const { usageShown } = useSettings();
  return (
    <SettingRow
      label="사용량 표시"
      help={{ text: '응답 아래에 비용과 토큰을 한 줄로 보여 줘요. 누르면 자세한 내용이 펼쳐져요.', demo: { name: 'usage' } }}
      changed={usageShown !== undefined}
      control={<Switch label="사용량 표시" checked={usageShown !== undefined} onChange={(on) => toast.settled(setUsageShown(store, on))} />}
    />
  );
}
