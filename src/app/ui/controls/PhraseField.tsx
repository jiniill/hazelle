import { X } from 'lucide-react';
import { useEffectEvent, useId, useLayoutEffect, useRef } from 'react';
import { Icon } from '../foundation/Icon';
import { enterActs } from '../foundation/keys';
import { NO_AUTOFILL } from '../foundation/noAutofill';
import styles from './PhraseField.module.css';

type Props = { label: string; showLabel?: boolean; exact?: boolean; placeholder?: string; phrases: string[]; onChange: (phrases: string[]) => void };

// A phrase is kept exactly as typed: a stop phrase's spaces are part of it.
export function PhraseField({ label, showLabel = false, exact = false, placeholder = '입력 후 Enter', phrases, onChange }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const commit = () => {
    const field = input.current!;
    const draft = field.value;
    if (!draft.trim() || phrases.includes(draft)) return;
    field.value = '';
    onChange([...phrases, draft]);
  };
  // Run before the owning editor flushes its save queue in passive cleanup, even when removal skips blur.
  const onExit = useEffectEvent(commit);
  useLayoutEffect(() => () => onExit(), []);
  const field = (
    <div className={exact ? `${styles.field} ${styles.exact}` : styles.field} role="group" aria-label={label}>
      {phrases.map((phrase) => (
        <span key={phrase} className={styles.chip}>
          <span className={styles.text}>{phrase}</span>
          <button type="button" className={styles.remove} aria-label={`'${phrase}' 빼기`} onClick={() => onChange(phrases.filter((kept) => kept !== phrase))}>
            <Icon icon={X} size="sm" />
          </button>
        </span>
      ))}
      <input
        id={showLabel ? id : undefined}
        className={styles.input}
        type="text"
        {...NO_AUTOFILL}
        aria-label={`${label} 추가`}
        placeholder={placeholder}
        ref={input}
        onBlur={commit}
        {...enterActs(commit)}
      />
    </div>
  );
  return showLabel ? (
    <div className={styles.labelled}>
      <label className={styles.label} htmlFor={id}>{label}</label>
      {field}
    </div>
  ) : field;
}
