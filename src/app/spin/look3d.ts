import type { GarmentSpec } from '../shared/garment-spec';
import type { Pixels } from '../cloth/pixels';
import { HfSpace, type FileData } from './hf-space';

/** FASHN VTON 1.5 (Apache-2.0): dresses a photo of a person in a garment. */
export const TRY_ON_SPACE = 'https://fashn-ai-fashn-vton-1-5.hf.space';
/** Stable Fast 3D (Stability AI Community License): one picture in, a textured 3D model out. */
export const MODEL_SPACE = 'https://stabilityai-stable-fast-3d.hf.space';

/** FASHN's three garment kinds. A knee-length kurta is dressed as one piece so its length shows. */
export function fashnCategory(spec: Pick<GarmentSpec, 'shape' | 'length'>): 'tops' | 'bottoms' | 'one-pieces' {
  if (spec.shape === 'trousers') return 'bottoms';
  if (spec.shape === 'dress') return 'one-pieces';
  if (spec.shape === 'kurta' && (spec.length === 'knee' || spec.length === 'ankle')) return 'one-pieces';
  return 'tops';
}

/** The person's photo with the garment on, from FASHN's free demo. About 25 seconds. */
export async function dressPhoto(person: Blob, garment: Blob, spec: GarmentSpec, onQueue?: (place: number) => void): Promise<Blob> {
  const space = new HfSpace(TRY_ON_SPACE);
  await space.connect();
  const [p, g] = await Promise.all([space.upload(person, 'person.jpg'), space.upload(garment, 'garment.png')]);
  // Fewer steps than the demo's 50: nearly the same look for less of the free GPU time.
  const out = await space.run('try_on', [p, g, fashnCategory(spec), 'flat-lay', 30, 1.5, 42, true], onQueue);
  return space.download(out[0] as FileData);
}

/**
 * The 3D model (GLB) of a person picture whose background is already transparent,
 * from Stable Fast 3D's free demo. About 10 seconds, one GPU run.
 */
export async function makeModel(cutout: Blob, onQueue?: (place: number) => void): Promise<Blob> {
  const space = new HfSpace(MODEL_SPACE);
  await space.connect();
  const img = await space.upload(cutout, 'dressed.png');
  // The demo first looks at the picture: with a transparent background it skips its own removal.
  const check = await space.run('requires_bg_remove', [img, 0.85], onQueue);
  const button = (check[0] as { value?: string } | undefined)?.value ?? 'Run';
  if (button === 'Remove Background') await space.run('run_button', ['Remove Background', img, null, 0.85, 'None', -1, 1024], onQueue);
  const out = await space.run('run_button', ['Run', img, null, 0.85, 'None', -1, 1024], onQueue);
  return space.download(out[4] as FileData);
}

/**
 * The person alone on a transparent background, cropped to them with a small margin.
 * `labels` from the segmenter: 0 is background, anything else is the person.
 */
export function cutPerson(p: Pixels, labels: Uint8Array): Pixels {
  let x0 = p.width, y0 = p.height, x1 = -1, y1 = -1;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      if (labels[y * p.width + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return p;
  const m = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
  x0 = Math.max(0, x0 - m);
  y0 = Math.max(0, y0 - m);
  x1 = Math.min(p.width - 1, x1 + m);
  y1 = Math.min(p.height - 1, y1 + m);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y + y0) * p.width + (x + x0);
      const d = (y * w + x) * 4;
      data[d] = p.data[s * 4]!;
      data[d + 1] = p.data[s * 4 + 1]!;
      data[d + 2] = p.data[s * 4 + 2]!;
      data[d + 3] = labels[s] ? 255 : 0;
    }
  }
  return { width: w, height: h, data };
}
