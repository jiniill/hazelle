// The part of a picture a cut keeps, in fractions of its width and height.
export type Crop = { x: number; y: number; w: number; h: number };
export const WHOLE: Crop = { x: 0, y: 0, w: 1, h: 1 };

// Which sides a pull moves: -1 the left or top one, 1 the right or bottom one. Neither, both ways: the frame carried whole.
export type Grip = { h: -1 | 0 | 1; v: -1 | 0 | 1 };

const within = (value: number, least: number, most: number) => Math.min(Math.max(value, least), most);

// ratio: the frame's width over its height counted in those fractions (the shape asked for over the picture's own), which
// a corner's pull keeps; null for a frame of any shape. least: its shortest side.
export function pulled(from: Crop, { h, v }: Grip, dx: number, dy: number, ratio: number | null, least: number): Crop {
  if (h === 0 && v === 0) return { ...from, x: within(from.x + dx, 0, 1 - from.w), y: within(from.y + dy, 0, 1 - from.h) };
  if (ratio === null) {
    const left = h < 0 ? within(from.x + dx, 0, from.x + from.w - least) : from.x;
    const right = h > 0 ? within(from.x + from.w + dx, from.x + least, 1) : from.x + from.w;
    const top = v < 0 ? within(from.y + dy, 0, from.y + from.h - least) : from.y;
    const bottom = v > 0 ? within(from.y + from.h + dy, from.y + least, 1) : from.y + from.h;
    return { x: left, y: top, w: right - left, h: bottom - top };
  }
  // The corner across stays where it is, and the longer of the two pulls leads.
  const ax = h > 0 ? from.x : from.x + from.w;
  const ay = v > 0 ? from.y : from.y + from.h;
  const room = Math.min(h > 0 ? 1 - ax : ax, (v > 0 ? 1 - ay : ay) * ratio);
  const asked = Math.abs(dx) >= Math.abs(dy * ratio) ? from.w + h * dx : (from.h + v * dy) * ratio;
  const w = within(asked, Math.min(least * Math.max(1, ratio), room), room);
  return { x: h > 0 ? ax : ax - w, y: v > 0 ? ay : ay - w / ratio, w, h: w / ratio };
}

// The largest frame of a shape inside another, about its middle: what a frame becomes when a shape is asked of it.
export function shaped(from: Crop, ratio: number): Crop {
  const w = Math.min(from.w, from.h * ratio);
  return { x: from.x + (from.w - w) / 2, y: from.y + (from.h - w / ratio) / 2, w, h: w / ratio };
}
