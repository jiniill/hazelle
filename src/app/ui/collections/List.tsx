import { ChevronRight } from 'lucide-react';
import { createContext, useContext, type ComponentProps, type ReactNode, type Ref } from 'react';
import { Checkbox, HeadCheckbox } from '../controls/Checkbox';
import { classNames } from '../foundation/classNames';
import { CheckMark, ErrorMark, Icon } from '../foundation/Icon';
import { useSeekRow } from '../foundation/seek';
import { Tag } from '../foundation/Tag';
import { FolderMark } from './FolderMark';
import { Item } from './Item';
import { LitWords, type Marked } from './LitWords';
import { RowControl } from './RowControl';
import { Viewport } from './Viewport';
import styles from './List.module.css';

// In the windowed form the Viewport's rows are the li, so an item renders none of its own.
const Windowed = createContext(false);
const Form = createContext<{ tree?: boolean; places?: boolean }>({});

// box: the rows in one box, as SettingGroup's are, for a list on a page or a short list a screen leads with. places:
// rows that open a page, the pane beside or a side panel, each with a ›, whatever they hold; rows that act where
// they stand take none.
export function List(props: ({ label: string; places?: boolean; children: ReactNode } & ({ tree: true; box?: never } | { tree?: false; box?: boolean })) | { label: string; keys: readonly string[]; box?: boolean; children: (index: number) => ReactNode }) {
  if ('keys' in props) {
    const rows = (
      <Windowed value>
        <Viewport keys={props.keys} variant="items" list={props.label}>
          {props.children}
        </Viewport>
      </Windowed>
    );
    return props.box ? <div className={styles.box}>{rows}</div> : rows;
  }
  return (
    <Form value={{ tree: props.tree, places: props.places }}>
      <ul className={classNames(styles.list, props.box && styles.box, props.tree && styles.tree)} aria-label={props.label}>
        {props.children}
      </ul>
    </Form>
  );
}

type ItemProps = {
  ref?: Ref<HTMLButtonElement>;
  leading?: ReactNode;
  // A folder among the things: its mark in leading's place, and a › at the end where it opens as a place; one that
  // folds in place (expanded) takes none.
  folder?: boolean;
  title: string;
  badge?: string;
  code?: string;
  description?: Marked;
  tags?: string[];
  // Quiet words at the row's end: where it is used (an unused thing says nothing), when, how much.
  note?: string;
  // Why the row's thing cannot run now: a mark before its note.
  error?: string;
  trailing?: ReactNode;
  // With onClick the whole row is one button, so trailing must not hold a control then.
  onClick?: () => void;
  detail?: ReactNode;
  children?: ReactNode;
  // selected: the one chosen of a set, marked ✓ after its trailing, or in a tree, where several are picked, by a checkbox
  // beside the row that does what the row's press does. current: the item open beside the list (ListDetail). expanded: the row opens
  // its detail in place.
  selected?: boolean;
  current?: boolean;
  expanded?: boolean;
  // muted: a row standing in for a thing gone, such as a deleted post kept over its comments.
  tone?: 'plain' | 'muted';
} & (
  | { control?: ReactNode; groupPick?: never }
  | { control?: never; groupPick: Pick<ComponentProps<typeof HeadCheckbox>, 'label' | 'ticked' | 'rows' | 'onChange'> }
);

export function ListItem({ ref, leading, folder = false, title, badge, code, description, tags = [], note, error, trailing, onClick, control, groupPick, detail, children, selected, current, expanded, tone }: ItemProps) {
  const windowed = useContext(Windowed);
  const { places, tree } = useContext(Form);
  const self = useSeekRow<HTMLLIElement>(title);
  const end = trailing ?? (selected === undefined && expanded === undefined && (places || folder) && onClick ? <Icon icon={ChevronRight} /> : undefined);
  const pick = groupPick ? <HeadCheckbox {...groupPick} hideLabel /> : tree && selected !== undefined && onClick ? <Checkbox label={title} checked={selected} onChange={onClick} hideLabel /> : undefined;
  const meta =
    code || tags.length > 0 ? (
      <>
        {code && <code className={styles.code}>{code}</code>}
        {tags.map((tag) => (
          <Tag key={tag}>{tag}</Tag>
        ))}
      </>
    ) : undefined;
  const row = (
    <Item
      ref={ref}
      density={tree ? 'tree' : 'tall'}
      scheme="list"
      leading={folder ? <FolderMark /> : leading}
      title={
        badge ? (
          <span className={styles.titled}>
            {title}
            <Tag tone="accent">{badge}</Tag>
          </span>
        ) : (
          title
        )
      }
      meta={meta}
      preview={description === undefined ? undefined : <LitWords words={description} />}
      trailing={
        (note || error || end || (selected && !pick)) && (
          <span className={styles.end}>
            {error && <ErrorMark why={error} />}
            {note && <span className={styles.note}>{note}</span>}
            {end}
            {selected && !pick && <CheckMark />}
          </span>
        )
      }
      trailingWraps={!tree && Boolean(note)}
      pressed={pick ? undefined : selected}
      current={current && 'page'}
      expanded={expanded}
      tone={tone}
      onClick={onClick}
    />
  );
  const content = (
    <>
      <RowControl control={pick ?? control} swap={tree && folder && !pick}>{row}</RowControl>
      {detail && <div className={leading ? `${styles.detail} ${styles.underTitle}` : styles.detail}>{detail}</div>}
      {children && <ul className={styles.nested}>{children}</ul>}
    </>
  );
  return windowed ? content : <li ref={self} className={tree ? undefined : styles.item}>{content}</li>;
}
