import { Menu, Search, SlidersHorizontal, X } from 'lucide-react';
import { TaskItem } from './TaskItem';
import { ReplySettings } from '../common/ReplySettings';
import { CHAT_DETAIL, CHAT_DETAILS, CHAT_FEATURES, CHAT_HOME, CLOSE_SETTINGS, SETTINGS, searchOf } from '../common/words';
import { closeLayer, navigate } from '../shell/router';
import { Button, IconButton, List, NavBar, Row, Screen, Section, useWide } from '../ui';
import { ScopePicker, useSettingsScope } from './SettingsScope';

export function SettingsHome() {
  const wide = useWide();
  const { current, overview, behind, available, scope, label } = useSettingsScope();
  const pick = <ScopePicker route={{ kind: 'features' }} />;
  const actions = wide ? pick : (
    <Row kind="toolbar">
      <IconButton icon={Menu} label="설정 목록" onClick={() => navigate({ kind: 'settings', ...scope })} />
      <IconButton icon={Search} label={searchOf(SETTINGS)} onClick={() => navigate({ kind: 'settings', ...scope, search: true })} />
      <IconButton icon={X} label={CLOSE_SETTINGS} onClick={closeLayer} />
    </Row>
  );
  return (
    <Screen width="page" top={<NavBar title={CHAT_HOME} description={label} actions={actions} />}>
      {!wide && pick}
      <Section title={CHAT_DETAIL.reply}>
        <ReplySettings behind={behind} overview={overview} current={current} />
      </Section>
      <Section title={CHAT_FEATURES}>
        <List places box label={CHAT_FEATURES}>
          {available.map((feature) => <TaskItem key={feature} feature={feature} />)}
        </List>
      </Section>
      <Row kind="toolbar">
        <Button variant="link" icon={SlidersHorizontal} onClick={() => navigate({ kind: 'chat-settings', ...scope })}>{CHAT_DETAILS}</Button>
      </Row>
    </Screen>
  );
}
