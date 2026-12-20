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

  it('a hanger shot keeps the one item, solid, without its hanger, the wall or a second item', async () => {
    const w = 60, h = 60;
    const img = blank(w, h);
    const paint = (x0: number, y0: number, x1: number, y1: number, rgb: number[]) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img.data.set([...rgb, 255], (y * w + x) * 4);
    };
    paint(0, 0, w, h, [120, 80, 50]); // wood
    paint(30, 0, 31, h, [60, 40, 25]); // a dark gap between boards, top to bottom
    paint(8, 10, 28, 50, [245, 245, 245]); // kurta
    paint(15, 25, 19, 29, [120, 80, 50]); // see-through bit
    paint(28, 12, 36, 13, [235, 235, 235]); // hanger bar touching the second item
    paint(36, 12, 52, 40, [245, 245, 245]); // second item, smaller
    // The person model finds scattered "clothes" bits and no person.
    const labels = new Uint8Array(w * h);
    for (const [x, y] of [[9, 11], [20, 45], [40, 20]]) labels[y * w + x] = LABEL.clothes;
    for (const box of [undefined, { x: 2, y: 2, width: 56, height: 56 }]) {
      const cut = await cutOutPixels(img, box, async () => labels);
      expect(cut.boxed).toBe(true);
      expect(cut.box).toEqual({ x: 8, y: 10, width: 20, height: 40 });
      expect(cut.pixels.data[(27 * w + 17) * 4 + 3]).toBe(255); // the hole is filled
    }
  });

  it('keeps all of a see-through (lace) garment, not just the solid cloth lying over it', async () => {
    const w = 200, h = 200;
    const img = blank(w, h);
    const paint = (x0: number, y0: number, x1: number, y1: number, rgb: number[]) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img.data.set([...rgb, 255], (y * w + x) * 4);
    };
    paint(0, 0, w, h, [120, 80, 50]); // wood
    paint(40, 30, 150, 170, [240, 240, 240]); // lace kurta...
    for (let y = 31; y < 169; y += 4) for (let x = 41; x < 149; x += 4) paint(x, y, x + 2, y + 2, [120, 80, 50]); // ...with the wall showing through
    paint(40, 30, 60, 170, [248, 248, 248]); // a solid dupatta over one side
    paint(170, 40, 190, 120, [240, 240, 240]); // another item, apart
    const cut = await cutOutPixels(img, undefined, async () => new Uint8Array(w * h));
    expect(cut.box.x).toBe(40);
    expect(cut.box.x + cut.box.width).toBeGreaterThanOrEqual(148); // the whole kurta
    expect(cut.box.x + cut.box.width).toBeLessThan(170); // not the other item
  });

  it('says so when there is no clothing', async () => {
    const img = blank(10, 10);
    await expect(cutOutPixels(img, undefined, async () => new Uint8Array(100))).rejects.toThrow(/Draw a box/);
  });
});
