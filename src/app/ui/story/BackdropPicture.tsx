import { useLayoutEffect, useRef, useState } from 'react';
import { samplePicture } from './backdropContrast';
import styles from './BackdropPicture.module.css';

// A step of 배경 가림 or 배경 흐림.
export type Shade = 'none' | 'low' | 'mid' | 'high';
export const SHADE: Record<Shade, string> = { none: '없음', low: '약하게', mid: '보통', high: '강하게' };

const VEIL: Record<Shade, string> = { none: '', low: styles.veilLow, mid: styles.veilMid, high: styles.veilHigh };
const BLUR: Record<Shade, string> = { none: '', low: styles.blurLow, mid: styles.blurMid, high: styles.blurHigh };

// The character's background picture in ChatFrame's backdrop, under its StoryBackdrop: covering it, blurred, and veiled
// in the scheme's own background color, so a light look veils light.
export function BackdropPicture({ src, veil, blur }: { src: string; veil: Shade; blur: Shade }) {
  const picture = useRef<HTMLDivElement>(null);
  const [sample, setSample] = useState<{ src: string; read: ReturnType<typeof samplePicture> }>();
  useLayoutEffect(() => {
    if (sample?.src !== src || !sample.read) return;
    const read = sample.read;
    const element = picture.current!;
    const column = element.closest('main')!;
    const clear = () => column.style.removeProperty('--story-ground-share');
    const update = () => {
      const opacity = read(getComputedStyle(element));
      if (opacity) column.style.setProperty('--story-ground-share', `${opacity * 100}%`);
      else clear();
    };
    update();
    // The display can change on the document or on the character's own column.
    const changes = new MutationObserver(update);
    for (const scope of [column, document.documentElement]) changes.observe(scope, { attributeFilter: ['data-mode', 'data-bg', 'data-ink', 'data-theme', 'data-dialogue'] });
    return () => {
      changes.disconnect();
      clear();
    };
  }, [src, sample, veil]);
  return (
    <div ref={picture} className={`${styles.picture} ${VEIL[veil]}`} aria-hidden>
      <img key={src} className={`${styles.image} ${BLUR[blur]}`} src={src} alt="" onLoad={(event) => setSample({ src, read: samplePicture(event.currentTarget) })} />
    </div>
  );
}
