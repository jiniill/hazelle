import styles from './LitWords.module.css';

// Words with what was looked for in them, from and to its place.
export type Marked = string | { text: string; from: number; to: number };

export function LitWords({ words }: { words: Marked }) {
  if (typeof words === 'string') return words;
  const { text, from, to } = words;
  return (
    <>
      {text.slice(0, from)}
      <mark className={styles.lit}>{text.slice(from, to)}</mark>
      {text.slice(to)}
    </>
  );
}
