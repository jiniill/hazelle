type RGB = readonly number[];

const linear = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const luminance = (rgb: RGB) => 0.2126 * linear(rgb[0]! / 255) + 0.7152 * linear(rgb[1]! / 255) + 0.0722 * linear(rgb[2]! / 255);

// CSS mixes the veil and ground in sRGB. Compute contrast in linear light after both layers.
export function groundOpacity(picture: RGB, veil: number, paper: RGB, ink: RGB) {
  const text = luminance(ink);
  const passes = (opacity: number) => {
    const share = (1 - veil) * (1 - opacity);
    const behind = luminance(paper.map((channel, i) => Math.round(channel + (picture[i]! - channel) * share)));
    return (Math.max(behind, text) + 0.05) / (Math.min(behind, text) + 0.05) >= 4.5;
  };
  if (passes(0)) return 0;
  let low = 0;
  let high = 100;
  while (high - low > 1) {
    const mid = Math.floor((high + low) / 2);
    if (passes(mid / 100)) high = mid;
    else low = mid;
  }
  return high / 100;
}

const SIZE = 16;

export function samplePicture(image: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(image, 0, 0, SIZE, SIZE);
    const pixels = ctx.getImageData(0, 0, SIZE, SIZE).data;
    const sum = [0, 0, 0];
    let alpha = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const weight = pixels[i + 3]! / 255;
      alpha += weight;
      for (let c = 0; c < 3; c++) sum[c] = sum[c]! + pixels[i + c]! * weight;
    }
    const colour = (css: string) => {
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
    };
    return (style: CSSStyleDeclaration) => {
      const paper = colour(style.getPropertyValue('--color-bg'));
      const picture = paper.map((channel, c) => channel + (sum[c]! - alpha * channel) / (SIZE * SIZE));
      const veil = parseFloat(style.getPropertyValue('--backdrop-veil')) / 100;
      return groundOpacity(picture, veil, paper, colour(style.getPropertyValue('--color-prose-narration')));
    };
  } catch {
    // A cross-origin picture can be displayed even when the canvas cannot be read.
    return null;
  }
}
