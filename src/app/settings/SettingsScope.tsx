import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Feature } from '../../model/features';
import { live } from '../../model/library';
import { SHARED_CHAT, availableFeatures } from '../../runtime/tasks/features';
import { overviewOf } from '../../runtime/tasks/overview';
import { useFreshChat } from '../common/NewChat';
import { QUICK_FEATURES, taskState } from '../common/taskState';
import { useChatSettings } from '../common/useChatSettings';
import { aliased } from '../common/alias';
import { chatValue, NO_CHARACTER, SCOPE } from '../common/words';
import { useCaptured, useChatSummary, useSettings, useStored } from '../session';
import { navigate, useAddress } from '../shell/router';
import type { Route } from '../shell/routes';
import { ChoiceGroup } from '../ui';

const Scope = createContext<ReturnType<typeof useScope> | null>(null);

function useScope() {
  const { route, under } = useAddress();
  const stored = useStored('chat', under?.kind === 'chat' ? under.id : null);
  const summary = useChatSummary(stored?.id ?? null);
  const fresh = useFreshChat();
  const shown = live(stored);
  const character = shown ? shown.value.character : fresh?.character ?? null;
  const card = live(useStored('character', character))?.value;
  const { labs } = useSettings();
  const available = useMemo(() => {
    const enabled = availableFeatures({ labs });
    return [...QUICK_FEATURES, ...enabled.filter((feature) => !QUICK_FEATURES.some((each) => each === feature))];
  }, [labs]);
  const present = Boolean((shown || fresh) && (character === null || card));
  const [selected, select] = useState('here' in route && route.here === true);
  // A chat editor can open its shared counterpart without changing the window's selection.
  const here = present && selected && (route.kind !== 'feature' || route.here);
  const editing = useChatSettings(shown?.id ?? null, shown?.value ?? (fresh ? null : SHARED_CHAT), character);
  const chat = here ? editing.chat : null;
  const name = card ? aliased(card.card.name, card.alias) : NO_CHARACTER;
  const overview = useCaptured((store) => overviewOf(store, chat), [chat]);
  const current = chat ? { chat, id: shown?.id ?? null, actions: editing.actions, name } : null;
  const behind = useCaptured((store) => present && !here ? overviewOf(store, editing.chat) : null, [present, here, editing.chat]);
  function override(feature: Feature) {
    if (!behind) return;
    const { source, label } = taskState(behind, feature);
    if (source === 'chat' || source === 'character' || (source === 'prompt' && behind.talk.prompt.own)) return chatValue(label);
  }
  const scope = selected && present ? { here: true as const } : {};
  const label = here ? [name, summary?.title ?? chat?.title].filter(Boolean).join(' · ') : undefined;
  return { current, available, overview, present, scope, label, select, behind, override };
}

export function SettingsScope({ children }: { children: ReactNode }) {
  const value = useScope();
  return <Scope value={value}>{children}</Scope>;
}

export const useSettingsScope = () => useContext(Scope)!;

export function ScopePicker({ route }: { route: Extract<Route, { kind: 'setup' | 'features' }> }) {
  const { current, present, select } = useSettingsScope();
  if (!present) return null;
  return (
    <ChoiceGroup
      label="범위"
      layout="segmented"
      options={[{ value: 'shared', label: SCOPE.default }, { value: 'chat', label: SCOPE.chat }]}
      value={current ? 'chat' : 'shared'}
      onChange={(value) => {
        select(value === 'chat');
        navigate({ kind: route.kind, ...(value === 'chat' && { here: true }) }, { replace: true });
      }}
    />
  );
}
