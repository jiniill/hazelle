import type { ReactNode } from 'react';
import { Item } from './Item';
import { LitWords, type Marked } from './LitWords';
import styles from './FoundRow.module.css';

type Props = {
  face: ReactNode;
  // Where it stands, from the outside in, such as a chat's character and its title.
  path: readonly Marked[];
  snippet: Marked | null;
  note?: string;
  onClick: () => void;
};

// A search result that opens where it was found.
export function FoundRow({ face, path, snippet, note, onClick }: Props) {
  return (
    <Item
      density="tall"
      scheme="list"
      leading={face}
      title={path.map((part, index) => (
        <span key={index}>
          {index > 0 && <span className={styles.step}> › </span>}
          <LitWords words={part} />
        </span>
      ))}
      meta={note}
      preview={snippet === null ? undefined : <LitWords words={snippet} />}
      onClick={onClick}
    />
  );
}
