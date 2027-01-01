import type { LucideIcon } from 'lucide-react';
import { Icon } from '../foundation/Icon';
import { Tag } from '../foundation/Tag';
import a11y from '../foundation/a11y.module.css';
import styles from './Checkbox.module.css';

type Props = {
  label: string;
  icon?: LucideIcon;
  // Read aloud only, where the row beside it already names what it ticks.
  hideLabel?: boolean;
  note?: string;
  tag?: string;
  checked: boolean;
  // Over rows of its own (HeadCheckbox), only some of which are ticked.
  mixed?: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

export function Checkbox({ label, icon, hideLabel = false, note, tag, checked, mixed = false, disabled = false, onChange }: Props) {
  return (
    <label className={disabled ? `${styles.checkbox} ${styles.disabled}` : styles.checkbox}>
      <input
        className={styles.input}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        ref={(input) => {
          if (input) input.indeterminate = mixed;
        }}
        onChange={(event) => onChange(event.target.checked)}
      />
      {icon && <Icon icon={icon} size="sm" />}
      {hideLabel ? <span className={a11y.srOnly}>{label}</span> : label}
      {note && <span className={styles.note}>{note}</span>}
      {tag && <Tag tone="faint">{tag}</Tag>}
    </label>
  );
}

type HeadProps = Pick<Props, 'label' | 'hideLabel' | 'note' | 'tag' | 'onChange'> & { ticked: number; rows: number };

// Over rows of its own: checked while every one is ticked, mixed while only some are.
export function HeadCheckbox({ ticked, rows, ...props }: HeadProps) {
  return <Checkbox {...props} checked={rows > 0 && ticked === rows} mixed={ticked > 0 && ticked < rows} disabled={rows === 0} />;
}
