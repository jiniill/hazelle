import { useState } from 'react';
import { Checkbox } from '../controls/Checkbox';
import { FoldButton } from '../controls/FoldButton';
import styles from './CheckGroup.module.css';

export type CheckRow = { id: string; label: string; note?: string; tag?: string };

type Props = {
  label: string;
  // What holds of the whole group, after its name.
  tag?: string;
  rows: readonly CheckRow[];
  checked: ReadonlySet<string>;
  onCheck: (ids: readonly string[], checked: boolean) => void;
};

// Rows the user ticks under a head that ticks them all, mixed while only some are. Folded until its head opens it, so
// a long group costs one line.
export function CheckGroup({ label, tag, rows, checked, onCheck }: Props) {
  const [open, setOpen] = useState(false);
  const count = rows.filter(({ id }) => checked.has(id)).length;
  return (
    <div className={styles.group}>
      <div className={styles.head}>
        <Checkbox
          label={label}
          note={count === rows.length ? undefined : `${count}개 선택`}
          tag={tag}
          checked={count === rows.length}
          mixed={count > 0 && count < rows.length}
          onChange={(on) => onCheck(rows.map(({ id }) => id), on)}
        />
        <FoldButton open={open} onToggle={() => setOpen(!open)} noun={label} count={rows.length} brief />
      </div>
      {open && (
        <div className={styles.rows}>
          {rows.map((row) => (
            <Checkbox key={row.id} label={row.label} note={row.note} tag={row.tag} checked={checked.has(row.id)} onChange={(on) => onCheck([row.id], on)} />
          ))}
        </div>
      )}
    </div>
  );
}
