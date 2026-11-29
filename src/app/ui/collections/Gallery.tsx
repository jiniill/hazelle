import { useState } from 'react';
import styles from './Gallery.module.css';

export type GalleryPicture = { key: string; url: string; label: string };

// A few pictures of one thing, one shown large and the rest as thumbs that pick it, such as a plugin's screenshots.
export function Gallery({ label, pictures }: { label: string; pictures: readonly GalleryPicture[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const shown = pictures.find(({ key }) => key === picked) ?? pictures[0];
  if (!shown) return null;
  return (
    <div className={styles.gallery} role="group" aria-label={label}>
      <img className={styles.large} src={shown.url} alt={shown.label} />
      {pictures.length > 1 && (
        <div className={styles.thumbs}>
          {pictures.map(({ key, url, label: name }) => (
            <button key={key} type="button" className={styles.thumb} aria-label={name} aria-pressed={key === shown.key} onClick={() => setPicked(key)}>
              <img className={styles.small} src={url} alt="" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
