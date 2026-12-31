import { ScopeTag } from './ScopeTag';
import { useDisplay } from '../display';
import { ChoiceGroup, FontPicker, SettingRow, Stepper, Switch } from '../ui';
import { choices, GLIDE, PACE, REPLY, SIZE, SPACING, WIDTH, type Preset } from './reading';

export const presetChoices = (presets: Preset[]) => presets.map(({ id, name }) => ({ value: id, label: name }));

type Place = { dialog?: boolean };
const device = <ScopeTag scope="device" />;

// fontHeld: a character's preset sets the 글꼴 here, so its row is left out.
export function ReadingRows({ fontHeld = false, dialog }: Place & { fontHeld?: boolean }) {
  const { reading, changeReading } = useDisplay();
  return (
    <>
      {!fontHeld && (
        <SettingRow
          action={dialog && device}
          label="글꼴"
          control={<FontPicker label="글꼴" value={reading.font} onChange={(font) => changeReading({ font })} />}
        />
      )}
      <SettingRow
        action={dialog && device}
        label="글자 크기"
        control={<Stepper label="글자 크기" less="글자 작게" more="글자 크게" value={reading.size} min={SIZE.min} max={SIZE.max} onChange={(size) => changeReading({ size })} />}
      />
      <SettingRow
        action={dialog && device}
        label="줄 간격"
        control={<ChoiceGroup layout="segmented" label="줄 간격" options={choices(SPACING)} value={reading.leading} onChange={(leading) => changeReading({ leading })} />}
      />
      <SettingRow
        action={dialog && device}
        label="읽기 폭"
        control={<ChoiceGroup layout="segmented" label="읽기 폭" options={choices(WIDTH)} value={reading.width} onChange={(width) => changeReading({ width })} />}
      />
    </>
  );
}

export function ReplyRow({ dialog }: Place) {
  const { reading, changeReading } = useDisplay();
  return (
    <SettingRow
      action={dialog && device}
      label="응답 수신 시"
      help={{ text: '응답이 길어져 화면 아래로 넘어갈 때 새 줄을 따라 내려갈지, 읽던 위치를 유지할지 정해요.', demo: { name: 'replyScroll', ways: { labels: [REPLY.follow, REPLY.stay], now: reading.reply === 'follow' ? 0 : 1 } } }}
      control={<ChoiceGroup layout="segmented" label="응답 수신 시" options={choices(REPLY)} value={reading.reply} onChange={(reply) => changeReading({ reply })} />}
    />
  );
}

export function GlideRows({ dialog }: Place) {
  const { display, changeDisplay } = useDisplay();
  return (
    <>
      <SettingRow
        action={dialog && device}
        label={GLIDE.label}
        help={{ text: '화면이 천천히 내려가고, 누르고 있거나 스크롤하면 잠시 멈춰요.' }}
        control={<Switch label={GLIDE.label} checked={display.glide} onChange={(glide) => changeDisplay({ glide })} />}
      />
      {display.glide && (
        <SettingRow
          action={dialog && device}
          label={GLIDE.pace}
          control={<ChoiceGroup layout="segmented" label={GLIDE.pace} options={choices(PACE)} value={display.glidePace} onChange={(glidePace) => changeDisplay({ glidePace })} />}
        />
      )}
    </>
  );
}

export function HidePicturesRow({ dialog }: Place) {
  const { display, changeDisplay } = useDisplay();
  return (
    <SettingRow
      action={dialog && device}
      label="이미지 가리기"
      help={{ text: '채팅에 있는 이미지는 눌러서 하나씩 크게 볼 수 있어요.', demo: { name: 'hidePictures', ways: { on: display.hidePictures } } }}
      control={<Switch label="이미지 가리기" checked={display.hidePictures} onChange={(hidePictures) => changeDisplay({ hidePictures })} />}
    />
  );
}
