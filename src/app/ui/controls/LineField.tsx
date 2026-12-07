import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { classNames } from '../foundation/classNames';
import { isComposing } from '../foundation/keys';
import { NO_AUTOFILL } from '../foundation/noAutofill';
import { Tag } from '../foundation/Tag';
import styles from './LineField.module.css';
import { useAutosize } from './useAutosize';

type Props = {
  label: string;
  // false: named to a reader only, and the value takes the whole line with its words on the line of what stands round
  // it, as a line of a list or a passage does.
  showLabel?: boolean;
  value: string;
  // Absent, the value is only read.
  onChange?: (value: string) => void;
  placeholder?: string;
  // A passage: its line breaks are kept and Enter writes one.
  breaks?: boolean;
  // Under the value: a word on it as it stands, and quiet words.
  tag?: { words: string; tone: 'accent' | 'faint' };
  hint?: string;
  error?: string;
  // At the line's end, shown while the line is under the pointer or holds the focus.
  action?: ReactNode;
};

// Without breaks the value is one line of meaning however it wraps: Enter leaves the field, and a pasted line break is
// a space.
export function LineField({ label, showLabel = true, value, onChange, placeholder, breaks = false, tag, hint, error, action }: Props) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  const area = useRef<HTMLTextAreaElement>(null);
  // Its text wraps anew as its room changes; measured a frame later, since the new height is itself a resize.
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = area.current!;
    const watching = new ResizeObserver(() => requestAnimationFrame(() => setWidth(element.clientWidth)));
    watching.observe(element);
    return () => watching.disconnect();
  }, []);
  useAutosize(area, value, String(width));
  return (
    <div className={classNames(styles.line, !showLabel && styles.bare)}>
      {showLabel && (
        <label className={styles.name} htmlFor={id}>
          {label}
        </label>
      )}
      <textarea
        ref={area}
        id={id}
        className={styles.value}
        rows={1}
        value={value}
        placeholder={placeholder}
        readOnly={!onChange}
        aria-label={showLabel ? undefined : label}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        {...NO_AUTOFILL}
        onChange={(event) => onChange?.(breaks ? event.target.value : event.target.value.replace(/\n+/g, ' '))}
        onKeyDown={(event) => {
          if (breaks || event.key !== 'Enter' || isComposing(event.nativeEvent)) return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
      />
      {action && <span className={styles.action}>{action}</span>}
      {(tag || note) && (
        <div className={styles.under}>
          {tag && <Tag tone={tag.tone}>{tag.words}</Tag>}
          {note && (
            <span id={noteId} className={error ? styles.error : styles.hint}>
              {note}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
