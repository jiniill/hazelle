import type { ReactNode } from 'react';
import styles from './Beside.module.css';

// side: a narrower column, under the body where both do not fit at their least widths.
// sideFirst: where the two stack, the column stands over the body, such as a page's own act. follow: beside a long
// body the column stays in view, such as a preview of what the body fills in.
export function Beside({ side, sideFirst = false, follow = false, children }: { side: ReactNode; sideFirst?: boolean; follow?: boolean; children: ReactNode }) {
  const column = <div className={follow ? `${styles.side} ${styles.follow}` : styles.side}>{side}</div>;
  return (
    <div className={sideFirst ? `${styles.beside} ${styles.sideFirst}` : styles.beside}>
      {sideFirst && column}
      <div className={styles.main}>{children}</div>
      {!sideFirst && column}
    </div>
  );
}
