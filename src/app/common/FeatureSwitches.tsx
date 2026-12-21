import type { Feature, FeatureSwitches as Switches } from '../../model/features';
import type { ApiFailure } from '../../runtime/api';
import { availableFeatures, above, featureSources, inherited, type FeatureLayer } from '../../runtime/tasks/features';
import type { ObjectStore } from '../../runtime/store/store';
import { accountSettings } from '../../runtime/account-settings';
import { useLibrary, usePrompts, useSettings, useStore } from '../session';
import { useToast } from '../toast';
import { ChoiceGroup, Section, SettingGroup, SettingRow } from '../ui';
import { FEATURE_NAMES, FEATURES_TITLE, follows, HERE, LAYERS, onOff, SAVE_FAILED, scopeTag, ONLY_THIS_CHAT } from './words';

type Choice = 'default' | 'on' | 'off';

const WORKS: Record<FeatureLayer['kind'], string> = {
  prompt: '이 프롬프트를 쓰는 채팅에 적용돼요.',
  character: '이 캐릭터의 모든 채팅에 적용돼요.',
  chat: ONLY_THIS_CHAT,
};

// Not 공용 for every layer: a character's follows the prompt, a chat's its character.
const followsAbove = (owner: FeatureLayer) => follows(LAYERS[above(owner)]);

// A layer's line in a list of parts: what it follows while it sets nothing shown, else what it sets, 번역 끔 · 삽화 켬.
export const featureHolds = (store: ObjectStore, owner: FeatureLayer, own: Switches | undefined) =>
  availableFeatures(accountSettings(store)).flatMap((feature) => (own?.[feature] === undefined ? [] : [`${FEATURE_NAMES[feature]} ${onOff(own[feature])}`])).join(' · ') || followsAbove(owner);

const USE_HERE = `${HERE}에서 쓰기`;
const choiceOf = (value: boolean | undefined): Choice => (value === undefined ? 'default' : value ? 'on' : 'off');

// own: the owner's features as stored; onChange writes one, null following the layer above again. 공용's own switches
// are the head switch on each feature's 설정 page (settings/FeatureScreen), which follows nothing.
export function FeatureSwitches({ owner, own, onChange, only }: { only?: Feature; owner: FeatureLayer; own: Switches | undefined; onChange: (feature: Feature, value: boolean | null) => Promise<{ ok: true } | ApiFailure> }) {
  const store = useStore();
  const toast = useToast();
  // Subscribed for inherited, which reads the farther layers from the store.
  const settings = useSettings();
  usePrompts();
  useLibrary();
  const from = inherited(store, owner);
  const source = only && owner.kind === 'chat' ? featureSources(store, { ...owner.chat, features: undefined })[only] : undefined;
  const fallback = source && source !== 'chat' ? follows(LAYERS[source]) : followsAbove(owner);

  async function change(feature: Feature, choice: Choice) {
    const saved = await onChange(feature, choice === 'default' ? null : choice === 'on');
    if (!saved.ok) toast.failed(saved, SAVE_FAILED);
  }

  const rows = (
    <SettingGroup label={FEATURES_TITLE}>
      {(only ? [only] : availableFeatures(settings)).map((feature) => (
        <SettingRow
          key={feature}
          label={only ? USE_HERE : FEATURE_NAMES[feature]}
          control={
            <ChoiceGroup
              layout="fit"
              label={only ? USE_HERE : FEATURE_NAMES[feature]}
              options={[
                { value: 'default', label: `${fallback} (${from[feature] ? '켜짐' : '꺼짐'})` },
                { value: 'on', label: '켜기' },
                { value: 'off', label: '끄기' },
              ]}
              value={choiceOf(own?.[feature])}
              onChange={(choice) => void change(feature, choice)}
            />
          }
        />
      ))}
    </SettingGroup>
  );
  if (only) return rows;
  return (
    <Section level={owner.kind === 'chat' ? 3 : undefined} title={FEATURES_TITLE} help={WORKS[owner.kind]} tag={owner.kind === 'prompt' || !own ? undefined : scopeTag(owner.kind)}>
      {rows}
    </Section>
  );
}
