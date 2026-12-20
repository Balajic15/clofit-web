import type { Pixels } from '../cloth/pixels';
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
