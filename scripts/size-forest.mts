// Run after paint-forest.mts and cut-art.mts. Scale the finished layers together to keep every tree in place.
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const art = 'src/app/ui/landing/art';
const out = join(art, 'phone');
const browser = await chromium.launch();
try {
  await mkdir(out, { recursive: true });
  const page = await browser.newPage();
  const size = async (name: string, ratio: number, quality: number) => {
    const file = name + '.webp';
    const source = await readFile(join(art, file));
    const data = await page.evaluate(async ({ src, ratio, quality }) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * ratio);
      canvas.height = Math.round(image.height * ratio);
      const context = canvas.getContext('2d')!;
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/webp', quality);
    }, { src: 'data:image/webp;base64,' + source.toString('base64'), ratio, quality });
    const encoded = Buffer.from(data.split(',')[1]!, 'base64');
    await writeFile(join(out, file), encoded);
    console.log(name, source.length, encoded.length);
  };
  // The forest is painted at up to 1.5x (paintedScene). The cabin zooms to fill the screen at the door, so stays full.
  for (const part of ['sky', 'ridge', 'rowA', 'rowB', 'rowC', 'rowD', 'bough', 'hill', 'room']) {
    await size(part + '-tall', 0.8, 0.73);
    await size(part + '-wide', 0.72, 0.73);
  }
  await size('arin', 0.56, 0.84);
} finally {
  await browser.close();
}
