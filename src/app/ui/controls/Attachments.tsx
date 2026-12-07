import { FileText, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Icon } from '../foundation/Icon';
import { PictureView } from '../overlays/PictureView';
import styles from './Attachments.module.css';

// Saving/failed pictures cannot send; text attachments are ready immediately. label names both remove action and alt text.
// note: something the message carries that is no file, such as what its reply is asked, under the icon given.
export type Attached = { key: string; label: string; state: 'saving' | 'saved' | 'failed' } & ({ kind: 'picture'; url: string } | { kind: 'file'; detail: string } | { kind: 'note'; detail: string; icon: LucideIcon });

// opens: a picture pressed shows large. No onRemove: what is attached stays. act: one more thing done to a saved picture,
// at its foot.
export function Attachments({ items, onRemove, opens = false, act }: { items: readonly Attached[]; onRemove?: (key: string) => void; opens?: boolean; act?: { label: string; icon: LucideIcon; onPress: (key: string) => void } }) {
  const [open, setOpen] = useState<{ url: string; label: string } | null>(null);
  if (!items.length) return null;
  return (
    <>
    <ul className={styles.list} aria-label="첨부">
      {items.map((item) => (
        <li key={item.key} className={`${item.kind === 'picture' ? styles.item : styles.file} ${item.state === 'failed' ? styles.failed : ''}`}>
          {item.kind === 'picture' ? (
            opens ? (
              <button
                type="button"
                className={styles.open}
                aria-label={`${item.label} 크게 보기`}
                onClick={() => setOpen({ url: item.url, label: item.label })}
              >
                <img className={styles.picture} src={item.url} alt={item.label} />
              </button>
            ) : (
              <img className={styles.picture} src={item.url} alt={item.label} />
            )
          ) : (
            <>
              <Icon icon={item.kind === 'note' ? item.icon : FileText} size="sm" />
              <span className={styles.words}>
                <span className={styles.name}>{item.label}</span>
                <span className={styles.detail}>{item.detail}</span>
              </span>
            </>
          )}
          {item.state === 'saving' && (
            <span className={styles.cover} role="status" aria-label="올리는 중">
              <span className={styles.spinner} />
            </span>
          )}
          {item.state === 'failed' && (
            <span className={`${styles.cover} ${styles.mark}`} role="status" aria-label="올리지 못했어요">
              <Icon icon={TriangleAlert} size="sm" />
            </span>
          )}
          {act && item.kind === 'picture' && item.state === 'saved' && (
            <button type="button" className={`${styles.remove} ${styles.act}`} aria-label={`${item.label} ${act.label}`} title={act.label} onClick={() => act.onPress(item.key)}>
              <Icon icon={act.icon} size="sm" />
            </button>
          )}
          {onRemove && (
            <button type="button" className={styles.remove} aria-label={`${item.label} 빼기`} title="빼기" onClick={() => onRemove(item.key)}>
              <Icon icon={X} size="sm" />
            </button>
          )}
        </li>
      ))}
    </ul>
    {open && <PictureView src={open.url} label={open.label} onClose={() => setOpen(null)} />}
    </>
  );
}
