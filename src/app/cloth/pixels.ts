/** Pure pixel work for the cut-out and the cloth maker. No canvas, so it runs in tests. */

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, 4 bytes a pixel. */
  data: Uint8ClampedArray;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Categories of MediaPipe's selfie_multiclass model. */
export const LABEL = { background: 0, hair: 1, bodySkin: 2, faceSkin: 3, clothes: 4, others: 5 } as const;

export function blank(width: number, height: number): Pixels {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function inBox(x: number, y: number, box?: Box): boolean {
  return !box || (x >= box.x && y >= box.y && x < box.x + box.width && y < box.y + box.height);
}

/**
 * Keeps only pixels labelled clothes (inside the box, if one is given).
 * Face, skin, hair and background become fully transparent, colour cleared too.
 */
export function keepClothes(src: Pixels, labels: Uint8Array, box?: Box): Pixels {
  const out = blank(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const i = y * src.width + x;
      if (labels[i] !== LABEL.clothes || !inBox(x, y, box)) continue;
      out.data.set(src.data.subarray(i * 4, i * 4 + 4), i * 4);
      out.data[i * 4 + 3] = 255;
    }
  }
  return out;
}

/**
 * For clothing nobody is wearing: keeps the box, minus the colour around its edge
 * (a flat-lay on a bed or table).
 */
export function keepBoxedItem(src: Pixels, box: Box, tolerance = 38): Pixels {
  const out = blank(src.width, src.height);
  const edge: number[][] = [];
  for (let x = box.x; x < box.x + box.width; x++) edge.push(rgbAt(src, x, box.y), rgbAt(src, x, box.y + box.height - 1));
  for (let y = box.y; y < box.y + box.height; y++) edge.push(rgbAt(src, box.x, y), rgbAt(src, box.x + box.width - 1, y));
  const bg = [0, 1, 2].map((c) => median(edge.map((p) => p[c]!)));
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      const p = rgbAt(src, x, y);
      if (Math.hypot(p[0]! - bg[0]!, p[1]! - bg[1]!, p[2]! - bg[2]!) < tolerance) continue;
      const i = (y * src.width + x) * 4;
      out.data.set([p[0]!, p[1]!, p[2]!, 255], i);
    }
  }
  return out;
}

export function clampBox(box: Box, width: number, height: number): Box {
  const x = Math.max(0, Math.min(width - 1, Math.round(box.x)));
  const y = Math.max(0, Math.min(height - 1, Math.round(box.y)));
  return { x, y, width: Math.max(1, Math.min(width - x, Math.round(box.width))), height: Math.max(1, Math.min(height - y, Math.round(box.height))) };
}

function rgbAt(p: Pixels, x: number, y: number): number[] {
  const i = (Math.min(p.height - 1, Math.max(0, y)) * p.width + Math.min(p.width - 1, Math.max(0, x))) * 4;
  return [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!];
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
}

/** The smallest box holding every visible pixel, or null when there is none. */
export function opaqueBox(p: Pixels): Box | null {
  let x0 = p.width, y0 = p.height, x1 = -1, y1 = -1;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      if (p.data[(y * p.width + x) * 4 + 3]! > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** Share of the image that is visible, 0 to 1. */
export function coverage(p: Pixels): number {
  let n = 0;
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i]! > 0) n++;
  return n / (p.width * p.height);
}

export function crop(p: Pixels, b: Box): Pixels {
  const out = blank(b.width, b.height);
  for (let y = 0; y < b.height; y++) {
    const from = ((b.y + y) * p.width + b.x) * 4;
    out.data.set(p.data.subarray(from, from + b.width * 4), y * b.width * 4);
  }
  return out;
}

const luma = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;

/** The main colour of the visible pixels, as a hex value. */
export function mainColor(p: Pixels): string {
  const r: number[] = [], g: number[] = [], b: number[] = [];
  // Every few pixels is plenty and keeps this quick on phones.
  const step = Math.max(1, Math.floor((p.width * p.height) / 20000));
  for (let i = 0; i < p.width * p.height; i += step) {
    if (p.data[i * 4 + 3]! === 0) continue;
    r.push(p.data[i * 4]!);
    g.push(p.data[i * 4 + 1]!);
    b.push(p.data[i * 4 + 2]!);
  }
  if (!r.length) return '#808080';
  return '#' + [median(r), median(g), median(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

/**
 * How unevenly lit a square is: the spread of mean brightness across its four
 * quarters (0 to 255). Shadows and folds raise it; a repeating print barely does.
 */
export function unevenness(p: Pixels, b: Box): number {
  const hw = Math.floor(b.width / 2), hh = Math.floor(b.height / 2);
  const means: number[] = [];
  for (const [qx, qy] of [[0, 0], [hw, 0], [0, hh], [hw, hh]] as const) {
    let sum = 0, n = 0;
    for (let y = b.y + qy; y < b.y + qy + hh; y++) {
      for (let x = b.x + qx; x < b.x + qx + hw; x++) {
        sum += luma(p.data, (y * p.width + x) * 4);
        n++;
      }
    }
    means.push(sum / Math.max(1, n));
  }
  return Math.max(...means) - Math.min(...means);
}

function fullyVisible(p: Pixels, b: Box): boolean {
  for (let y = b.y; y < b.y + b.height; y += 2) {
    for (let x = b.x; x < b.x + b.width; x += 2) if (p.data[(y * p.width + x) * 4 + 3]! === 0) return false;
  }
  return true;
}

/** The flattest, evenly lit square of the given size that lies wholly on the garment. */
export function findFlatPatch(p: Pixels, size: number): { box: Box; unevenness: number } | null {
  const step = Math.max(4, Math.floor(size / 4));
  let best: { box: Box; unevenness: number } | null = null;
  for (let y = 0; y + size <= p.height; y += step) {
    for (let x = 0; x + size <= p.width; x += step) {
      const box = { x, y, width: size, height: size };
      if (!fullyVisible(p, box)) continue;
      const u = unevenness(p, box);
      if (!best || u < best.unevenness) best = { box, unevenness: u };
    }
  }
  return best;
}

/**
 * Makes a square repeat without visible edges: the patch is blended with a copy
 * of itself shifted by half, weighted so the copy shows at the borders. The
 * copy's borders are neighbouring pixels of the original, so the tile wraps cleanly.
 */
export function makeSeamless(src: Pixels): Pixels {
  const { width: w, height: h } = src;
  const out = blank(w, h);
  const weight = (t: number, n: number) => 1 - Math.abs((2 * t) / (n - 1) - 1); // 0 at the edges, 1 in the middle
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = Math.min(weight(x, w), weight(y, h));
      const k = a * a * (3 - 2 * a); // smoothstep
      const i = (y * w + x) * 4;
      const j = (((y + (h >> 1)) % h) * w + ((x + (w >> 1)) % w)) * 4;
      for (let c = 0; c < 3; c++) out.data[i + c] = k * src.data[i + c]! + (1 - k) * src.data[j + c]!;
      out.data[i + 3] = 255;
    }
  }
  return out;
}

/** A flat square of one colour, for plain cloth: the Lens adds the weave. */
export function solid(hex: string, size: number): Pixels {
  const out = blank(size, size);
  const n = parseInt(hex.slice(1), 16);
  for (let i = 0; i < size * size; i++) out.data.set([(n >> 16) & 255, (n >> 8) & 255, n & 255, 255], i * 4);
  return out;
}

/** True when the labels show a person (face, skin or hair), not a garment on a hanger or a bed. */
export function showsPerson(labels: Uint8Array, minShare = 0.005): boolean {
  let n = 0;
  for (const l of labels) if (l === LABEL.faceSkin || l === LABEL.bodySkin || l === LABEL.hair) n++;
  return n >= labels.length * minShare;
}

/** Labels each visible pixel with its connected piece (4-neighbours). Returns the labels and each piece's size. */
function pieces(p: Pixels): { id: Int32Array; sizes: number[] } {
  const { width: w, height: h } = p;
  const id = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (id[s] !== -1 || p.data[s * 4 + 3] === 0) continue;
    const k = sizes.length;
    let size = 0;
    id[s] = k;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % w, y = (i - x) / w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && id[j] === -1 && p.data[j * 4 + 3] !== 0) {
          id[j] = k;
          stack.push(j);
        }
      }
    }
    sizes.push(size);
  }
  return { id, sizes };
}

/** Keeps only the biggest connected piece: drops a second item, the hanger's hook and specks. */
export function keepBiggestPiece(p: Pixels): Pixels {
  const { id, sizes } = pieces(p);
  if (sizes.length <= 1) return p;
  const best = sizes.indexOf(Math.max(...sizes));
  const out = blank(p.width, p.height);
  for (let i = 0; i < id.length; i++) if (id[i] === best) out.data.set(p.data.subarray(i * 4, i * 4 + 4), i * 4);
  return out;
}

/** Fills clear holes inside the item (spots that matched the background colour) from the photo. */
export function fillHoles(cut: Pixels, src: Pixels): Pixels {
  const { width: w, height: h } = cut;
  const outside = new Uint8Array(w * h);
  const stack: number[] = [];
  const clear = (i: number) => cut.data[i * 4 + 3] === 0;
  for (let x = 0; x < w; x++) for (const i of [x, (h - 1) * w + x]) if (clear(i) && !outside[i]) { outside[i] = 1; stack.push(i); }
  for (let y = 0; y < h; y++) for (const i of [y * w, y * w + w - 1]) if (clear(i) && !outside[i]) { outside[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i - x) / w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j >= 0 && !outside[j] && clear(j)) {
        outside[j] = 1;
        stack.push(j);
      }
    }
  }
  const out = blank(w, h);
  out.data.set(cut.data);
  for (let i = 0; i < w * h; i++) {
    if (clear(i) && !outside[i]) {
      out.data.set(src.data.subarray(i * 4, i * 4 + 3), i * 4);
      out.data[i * 4 + 3] = 255;
    }
  }
  return out;
}

/** Counts the visible pixels (or the pixels of a mask) in any square, quickly. */
function summedArea(w: number, h: number, on: (i: number) => boolean): (x0: number, y0: number, x1: number, y1: number) => number {
  const s = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += on(y * w + x) ? 1 : 0;
      s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1]! + row;
    }
  }
  return (x0, y0, x1, y1) => {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w - 1, x1); y1 = Math.min(h - 1, y1);
    if (x0 > x1 || y0 > y1) return 0;
    return s[(y1 + 1) * (w + 1) + x1 + 1]! - s[y0 * (w + 1) + x1 + 1]! - s[(y1 + 1) * (w + 1) + x0]! + s[y0 * (w + 1) + x0]!;
  };
}

/**
 * Keeps the main item only. Thin links (a hanger's bar, a gap between wall boards, a second item's
 * hook touching the first) are cut first, then the biggest piece is kept at its full outline.
 */
export function keepMainItem(p: Pixels): Pixels {
  const { width: w, height: h } = p;
  const r = Math.max(1, Math.round(Math.max(w, h) * 0.012));
  const visible = (i: number) => p.data[i * 4 + 3] !== 0;
  const first = biggestSolidPiece(p, visible, r);
  if (!first) return keepBiggestPiece(p); // all thin: nothing to cut
  // See-through cloth (lace, net) breaks into crumbs where the background shows through its holes,
  // so the first pass can find only a solid part of it, such as a dupatta lying over a lace kurta.
  // Second pass: only pixels of the item's own colour, with holes up to r wide closed, so the
  // threads join up but a patterned background (wood grain, tiles) stays out. Tuned on a white
  // chikankari kurta with a dupatta, on a wooden wall (2026-12-20).
  const ref = medianColour(p, first);
  const like = (i: number) => visible(i) && Math.hypot(p.data[i * 4]! - ref[0]!, p.data[i * 4 + 1]! - ref[1]!, p.data[i * 4 + 2]! - ref[2]!) < SAME_COLOUR;
  const c = Math.floor(r / 1.4);
  const second = c > 0 ? biggestSolidPiece(p, closeHoles(w, h, like, c), r) : null;
  const main = second && count(second) > count(first) ? second : first;
  const kept = summedArea(w, h, (i) => main[i] === 1);
  // Grown back: the item's own pixels near the kept piece.
  const out = blank(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (visible(i) && kept(x - r, y - r, x + r, y + r) > 0) out.data.set(p.data.subarray(i * 4, i * 4 + 4), i * 4);
    }
  }
  return keepBiggestPiece(out);
}

/** How far (RGB distance) a pixel may be from the item's colour and still count as the item. */
const SAME_COLOUR = 100;

/** The biggest piece left after thinning by r (only pixels whose whole square is on), as a 0/1 mask; null if none. */
function biggestSolidPiece(p: Pixels, on: (i: number) => boolean, r: number): Uint8Array | null {
  const { width: w, height: h } = p;
  const full = (2 * r + 1) ** 2;
  const area = summedArea(w, h, on);
  const thin = blank(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (area(x - r, y - r, x + r, y + r) === full) thin.data[(y * w + x) * 4 + 3] = 255;
  const piece = keepBiggestPiece(thin);
  const mask = new Uint8Array(w * h);
  let any = false;
  for (let i = 0; i < w * h; i++) if (piece.data[i * 4 + 3] !== 0) (mask[i] = 1), (any = true);
  return any ? mask : null;
}

/** `on`, with holes and gaps up to 2c wide filled (dilate by c, then erode by c). */
function closeHoles(w: number, h: number, on: (i: number) => boolean, c: number): (i: number) => boolean {
  const full = (2 * c + 1) ** 2;
  const base = summedArea(w, h, on);
  const grown = summedArea(w, h, (i) => {
    const x = i % w, y = (i - x) / w;
    return base(x - c, y - c, x + c, y + c) > 0;
  });
  return (i) => {
    const x = i % w, y = (i - x) / w;
    return grown(x - c, y - c, x + c, y + c) === full;
  };
}

function count(mask: Uint8Array): number {
  let n = 0;
  for (const v of mask) n += v;
  return n;
}

function medianColour(p: Pixels, mask: Uint8Array): number[] {
  const ch: number[][] = [[], [], []];
  for (let i = 0; i < mask.length; i++) if (mask[i]) for (let k = 0; k < 3; k++) ch[k]!.push(p.data[i * 4 + k]!);
  return ch.map((v) => median(v));
}
