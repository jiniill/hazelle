import type { Answers, Grant } from '../../runtime/library/pack';
import { Section, SettingGroup, SettingRow, Switch } from '../ui';
import { grantRow } from './words';

// What an install asks, a switch each: the press that installs saves them as they stand, so the chat asks nothing after.
export function GrantSwitches({ label, asks, hosts, answers, onChange }: { label: string; asks: readonly Grant[]; hosts: string[]; answers: Answers; onChange: (answers: Answers) => void }) {
  return (
    <Section level={3} title={label}>
      <SettingGroup label={label}>
        {asks.map((grant) => {
          const { label: name, says, help } = grantRow(grant, hosts);
          return <SettingRow key={grant} label={name} description={says} help={help} control={<Switch label={name} checked={answers[grant] === true} onChange={(on) => onChange({ ...answers, [grant]: on })} />} />;
        })}
      </SettingGroup>
    </Section>
  );
}
