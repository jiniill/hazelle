import { FEATURE_LABS, type Feature } from '../../model/features';
import { FEATURE_ICONS } from '../common/featureIcons';
import { taskState } from '../common/taskState';
import { characterChats, FEATURE_NAMES, LAB, LAYERS, SCOPE, TOOL } from '../common/words';
import { navigate } from '../shell/router';
import { Icon, ListItem, seekRow } from '../ui';
import { useSettingsScope } from './SettingsScope';

export function TaskItem({ feature }: { feature: Feature }) {
  const { current, overview, scope } = useSettingsScope();
  const state = taskState(overview, feature);
  const source = state.source === 'character' && current ? characterChats(current.name)
    : state.source === 'chat' ? SCOPE.chat
    : state.source === 'prompt' ? LAYERS.prompt
    : state.source === 'plugin' ? TOOL : undefined;
  function open() {
    navigate({ kind: 'feature', feature, ...scope });
    if (state.issue?.row) seekRow(state.issue.row);
  }
  return (
    <ListItem
      leading={<Icon icon={FEATURE_ICONS[feature]} size="sm" />}
      title={FEATURE_NAMES[feature]}
      description={source}
      badge={FEATURE_LABS[feature] ? LAB : undefined}
      note={state.label}
      error={state.issue?.why}
      onClick={open}
    />
  );
}
