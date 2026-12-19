import { describe, expect, it } from 'vitest';
import { cutOutPixels } from './cut-out';
import { LABEL, blank, type Pixels } from './pixels';

/** A 40 × 60 "photo": hair on top, face, then a shirt, skin arms, background around. */
function person(): { img: Pixels; labels: Uint8Array } {
  const w = 40, h = 60;
  const img = blank(w, h);
  const labels = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let l: number = LABEL.background;
      if (x >= 12 && x < 28) {
        if (y < 6) l = LABEL.hair;
        else if (y < 16) l = LABEL.faceSkin;
        else if (y < 45) l = LABEL.clothes;
      } else if ((x >= 6 && x < 12) || (x >= 28 && x < 34)) {
        if (y >= 18 && y < 40) l = LABEL.bodySkin;
      }
      labels[i] = l;
      // Every pixel has a colour, so a leak would show.
      img.data.set([200, 150 + (l * 10), 120, 255], i * 4);
    }
  }
  return { img, labels };
}

describe('cutOut', () => {
  it('a photo with a face returns no pixel labelled face, skin or hair', async () => {
    const { img, labels } = person();
    const cut = await cutOutPixels(img, undefined, async () => labels);
    for (let i = 0; i < labels.length; i++) {
      const a = cut.pixels.data[i * 4 + 3];
      if (labels[i] === LABEL.clothes) expect(a).toBe(255);
      else {
        // Nothing of the person survives, not even the colour under a clear pixel.
        expect([a, cut.pixels.data[i * 4], cut.pixels.data[i * 4 + 1], cut.pixels.data[i * 4 + 2]]).toEqual([0, 0, 0, 0]);
      }
    }
    expect(cut.box).toEqual({ x: 12, y: 16, width: 16, height: 29 });
  });

  it('keeps a boxed item nobody is wearing, without its background', async () => {
    const w = 30, h = 30;
    const img = blank(w, h);
    for (let i = 0; i < w * h; i++) img.data.set([240, 240, 240, 255], i * 4);
    for (let y = 10; y < 20; y++) for (let x = 8; x < 22; x++) img.data.set([30, 60, 140, 255], (y * w + x) * 4);
    const cut = await cutOutPixels(img, { x: 4, y: 4, width: 22, height: 22 }, async () => new Uint8Array(w * h));
    expect(cut.boxed).toBe(true);
    expect(cut.box).toEqual({ x: 8, y: 10, width: 14, height: 10 });
  });

  it('a hanger shot keeps the one item, solid, and drops a second item and the model\'s scattered bits', async () => {
    const w = 40, h = 40;
    const img = blank(w, h);
    for (let i = 0; i < w * h; i++) img.data.set([120, 80, 50], i * 4), (img.data[i * 4 + 3] = 255); // wood
    for (let y = 5; y < 35; y++) for (let x = 5; x < 20; x++) img.data.set([245, 245, 245], (y * w + x) * 4); // kurta
    for (let y = 18; y < 22; y++) for (let x = 10; x < 14; x++) img.data.set([120, 80, 50], (y * w + x) * 4); // see-through bit
    for (let y = 10; y < 25; y++) for (let x = 26; x < 36; x++) img.data.set([245, 245, 245], (y * w + x) * 4); // second item
    // The person model only finds scattered "clothes" bits, and no person.
    const labels = new Uint8Array(w * h);
    for (const [x, y] of [[6, 6], [15, 30], [30, 12]]) labels[y * w + x] = LABEL.clothes;
    await expect(cutOutPixels(img, undefined, async () => labels)).rejects.toThrow(/Draw a box/);
    const cut = await cutOutPixels(img, { x: 2, y: 2, width: 36, height: 36 }, async () => labels);
    expect(cut.boxed).toBe(true);
    expect(cut.box).toEqual({ x: 5, y: 5, width: 15, height: 30 });
    expect(cut.pixels.data[(20 * w + 12) * 4 + 3]).toBe(255); // the hole is filled
  });

  it('says so when there is no clothing', async () => {
    const img = blank(10, 10);
    await expect(cutOutPixels(img, undefined, async () => new Uint8Array(100))).rejects.toThrow(/Draw a box/);
  });
});
