import { useId, type ReactNode } from 'react';
import { Item } from '../collections/Item';
import { CheckMark } from '../foundation/Icon';
import { Menu, MenuItem } from '../overlays/Menu';
import { ChipButton } from './ChipButton';
import styles from './ChoiceGroup.module.css';

// fit uses chips only for a few short choices; long/many choices use a menu to avoid crushed labels.
// mark precedes the label, tag follows it (segmented and buttons); menu renders a quiet inline chooser.
const STRIP = { options: 4, letters: 14 };
const LOOK = { buttons: styles.button, segmented: styles.segment, list: styles.option, cards: styles.card };

type Props<T extends string> = {
  label: string;
  showLabel?: boolean;
  options: { value: T; label: string; description?: string; mark?: ReactNode; tag?: string }[];
  value: T | null;
  // fit and menu: the chip's words while value is none of the options.
  empty?: string;
  onChange: (value: T) => void;
  layout?: 'chips' | 'buttons' | 'segmented' | 'list' | 'menu' | 'fit' | 'cards';
  // fit and menu, near the bottom of the screen.
  opens?: 'up' | 'down';
};

// Any of several, each on or off: the segmented strip with a ✓ on every one picked, which tells it from one choice.
// The ✓ keeps its place while off, so no button moves under the pointer that pressed one. The last one picked stays.
export function ChoiceSet<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: readonly T[]; onChange: (value: T[]) => void }) {
  return (
    <div className={styles.segmented} role="group" aria-label={label}>
      {options.map((option) => {
        const on = value.includes(option.value);
        const held = on && value.length === 1;
        return (
          <button key={option.value} type="button" className={`${styles.choice} ${styles.segment}`} aria-pressed={on} aria-disabled={held || undefined} onClick={() => held || onChange(options.map((each) => each.value).filter((each) => (each === option.value) !== value.includes(each)))}>
            <span className={styles.picked} aria-hidden>
              <CheckMark />
            </span>
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function ChoiceGroup<T extends string>({ label, showLabel = false, options, value, empty, onChange, layout = 'chips', opens = 'down' }: Props<T>) {
  const id = useId();
  const strip = layout === 'fit' && options.length <= STRIP.options && options.map((option) => option.label).join('').length <= STRIP.letters;
  if (strip) return <ChoiceGroup label={label} showLabel={showLabel} options={options} value={value} onChange={onChange} layout="segmented" />;
  if (layout === 'fit' || layout === 'menu') {
    return (
      <Menu label={label} place={opens === 'up' ? 'above-end' : 'below-end'} trigger={(opener) => <ChipButton variant={layout === 'menu' ? 'value' : 'field'} label={options.find((option) => option.value === value)?.label ?? empty ?? value ?? ''} title={label} {...opener} />}>
        {options.map((option) => (
          <MenuItem key={option.value} label={option.label} description={option.description} checked={option.value === value} onClick={() => onChange(option.value)} />
        ))}
      </Menu>
    );
  }
  const group = (
    <div className={styles[layout]} role="group" aria-label={showLabel ? undefined : label} aria-labelledby={showLabel ? id : undefined}>
      {options.map((option) =>
        // A chip is the filter pill Tabs draws, so a pick of chips reads as a Tabs filter does.
        layout === 'chips' ? (
          <Item key={option.value} density="chip" scheme="tab" leading={option.mark} title={option.label} pressed={option.value === value} onClick={() => onChange(option.value)} />
        ) : (
          <button key={option.value} type="button" className={`${styles.choice} ${LOOK[layout]}`} aria-pressed={option.value === value}
            // A card is named by its label alone; its description describes it.
            {...(layout === 'cards' && { 'aria-labelledby': `${id}-${option.value}`, 'aria-describedby': option.description ? `${id}-${option.value}-sub` : undefined })}
            onClick={() => onChange(option.value)}
          >
            {layout === 'cards' ? (
              <>
                {option.mark && <span className={styles.cardMark}>{option.mark}</span>}
                <span id={`${id}-${option.value}`} className={styles.cardLabel}>
                  {option.label}
                </span>
                {option.description && (
                  <span id={`${id}-${option.value}-sub`} className={styles.sub}>
                    {option.description}
                  </span>
                )}
              </>
            ) : layout === 'list' ? (
              <>
                <span className={styles.dot} aria-hidden />
                <span className={styles.text}>
                  <span>{option.label}</span>
                  {option.description && <span className={styles.sub}>{option.description}</span>}
                </span>
              </>
            ) : (
              <>
                {option.mark}
                {option.label}
                {option.tag && <span className={styles.tag}>{option.tag}</span>}
              </>
            )}
          </button>
        ),
      )}
    </div>
  );
  if (!showLabel) return group;
  // Chips and cards stand as a field among fields, their label above as TextField's; the other layouts sit in a toolbar row.
  const field = layout === 'chips' || layout === 'cards';
  return (
    <div className={field ? styles.field : styles.labelled}>
      <span id={id} className={field ? styles.fieldLabel : styles.label}>
        {label}
      </span>
      {group}
    </div>
  );
}
