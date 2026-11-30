import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { ChoiceGroup } from './ChoiceGroup';
import { pulled, shaped, type Crop, type Grip } from './crop';
import styles from './Cropper.module.css';

const MOVE: Grip = { h: 0, v: 0 };
const CORNERS: readonly Grip[] = [{ h: -1, v: -1 }, { h: 1, v: -1 }, { h: -1, v: 1 }, { h: 1, v: 1 }];
const SIDES: readonly Grip[] = [{ h: 0, v: -1 }, { h: -1, v: 0 }, { h: 1, v: 0 }, { h: 0, v: 1 }];
const LEAST = 0.05;
const STEP = 0.01;
const ARROWS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

// aspect: the frame's width over its height in the picture's pixels; null for any shape.
export type CropShape = { label: string; aspect: number | null };

// A picture with a frame over the part of it to keep: carried by its middle, resized by its corners and, while no shape
// holds it, its sides; the arrow keys carry it and, with Shift, move its lower right corner. shapes: the shapes it may
// take, the first to begin with and a strip to pick among several; without them, any shape.
export function Cropper({ src, label, value, shapes = [], onChange }: { src: string; label: string; value: Crop; shapes?: readonly CropShape[]; onChange: (value: Crop) => void }) {
  const fit = useRef<HTMLDivElement>(null);
  const held = useRef<{ grip: Grip; from: Crop; x: number; y: number } | null>(null);
  // The picture's own width over its height, once it is read.
  const [own, setOwn] = useState<number | null>(null);
  const [picked, setPicked] = useState(0);
  const ratioOf = (shape: CropShape | undefined, picture: number) => (shape?.aspect ? shape.aspect / picture : null);
  const ratio = own === null ? null : ratioOf(shapes[picked], own);

  const grab = (grip: Grip) => (event: PointerEvent) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    held.current = { grip, from: value, x: event.clientX, y: event.clientY };
  };
  const drag = (event: PointerEvent) => {
    const at = held.current;
    if (!at) return;
    const box = fit.current!.getBoundingClientRect();
    onChange(pulled(at.from, at.grip, (event.clientX - at.x) / box.width, (event.clientY - at.y) / box.height, ratio, LEAST));
  };
  const drop = () => {
    held.current = null;
  };
  const key = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    onChange(pulled(value, event.shiftKey ? { h: 1, v: 1 } : MOVE, arrow[0] * STEP, arrow[1] * STEP, ratio, LEAST));
  };
  const take = (index: number, picture: number) => {
    setPicked(index);
    const asked = ratioOf(shapes[index], picture);
    if (asked !== null) onChange(shaped(value, asked));
  };

  return (
    <div className={styles.cropper}>
      <div className={styles.stage}>
        <div ref={fit} className={styles.fit} style={own === null ? undefined : ({ '--shape': own, '--x': value.x, '--y': value.y, '--w': value.w, '--h': value.h } as CSSProperties)}>
          <img
            className={styles.picture}
            src={src}
            alt={label}
            draggable={false}
            onLoad={({ currentTarget }) => {
              const picture = currentTarget.naturalWidth / currentTarget.naturalHeight;
              setOwn(picture);
              take(0, picture);
            }}
          />
          {own !== null && (
            <span className={styles.shade}>
              <span className={styles.part} />
            </span>
          )}
          {own !== null && (
            <div
              className={`${styles.part} ${styles.frame}`}
              role="group"
              tabIndex={0}
              aria-label="자를 부분"
              onPointerDown={grab(MOVE)}
              onPointerMove={drag}
              onPointerUp={drop}
              onPointerCancel={drop}
              onKeyDown={key}
            >
              {(ratio === null ? [...CORNERS, ...SIDES] : CORNERS).map((grip) => (
                <span key={`${grip.h} ${grip.v}`} className={styles.grip} data-h={grip.h} data-v={grip.v} onPointerDown={grab(grip)} />
              ))}
            </div>
          )}
        </div>
      </div>
      {own !== null && shapes.length > 1 && (
        <ChoiceGroup layout="segmented" label="비율" options={shapes.map((shape) => ({ value: shape.label, label: shape.label }))} value={shapes[picked]!.label} onChange={(to) => take(shapes.findIndex((shape) => shape.label === to), own)} />
      )}
    </div>
  );
}
