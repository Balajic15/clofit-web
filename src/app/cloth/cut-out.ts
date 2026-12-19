import { environment } from '../../environments/environment';
import { clampBox, coverage, crop, fillHoles, keepBoxedItem, keepClothes, keepMainItem, opaqueBox, showsPerson, type Box, type Pixels } from './pixels';

export type { Box } from './pixels';

export interface CutOut {
  /** The clothing alone; everything else is transparent. Full photo size. */
  pixels: Pixels;
  /** Where the clothing is. */
  box: Box;
  /** True when the user drew the box (nobody was wearing the item). */
  boxed: boolean;
}

export class CutOutError extends Error {
  constructor(
    readonly code: 'no_clothes' | 'bad_photo',
    message: string,
  ) {
    super(message);
  }
}

/** Labels each pixel of a photo; MediaPipe in the app, a stub in tests. */
export type Segmenter = (photo: Pixels) => Promise<Uint8Array>;

/** Longest side the phone works on. Bigger photos are shrunk first. */
const WORK_SIDE = 1024;
/** Below this share of the photo, we say no clothing was found. */
const MIN_COVERAGE = 0.01;
/** With no box, a photo of clothing nobody wears is cut from inside this margin. */
const MARGIN = 0.05;

/**
 * Cuts the clothing out of a photo, on the phone. Face, skin, hair and background
 * are removed before anything is sent anywhere.
 * With a box (drawn by the user when nobody wears the item) only the box is kept.
 */
export async function cutOut(photo: Blob, box?: Box, segment: Segmenter = mediapipeSegmenter): Promise<CutOut> {
  return cutOutPixels(await decode(photo), box, segment);
}

export async function cutOutPixels(img: Pixels, box: Box | undefined, segment: Segmenter): Promise<CutOut> {
  const b = box ? clampBox(box, img.width, img.height) : undefined;
  const labels = await segment(img);
  let pixels: Pixels;
  let boxed = false;
  if (!showsPerson(labels)) {
    // On a hanger, a bed or a table: the person model only finds scattered bits of it, with holes.
    // Remove the background instead and keep the main item, solid.
    const area = b ?? clampBox({ x: img.width * MARGIN, y: img.height * MARGIN, width: img.width * (1 - 2 * MARGIN), height: img.height * (1 - 2 * MARGIN) }, img.width, img.height);
    pixels = fillHoles(keepMainItem(keepBoxedItem(img, area)), img);
    boxed = true;
  } else {
    pixels = keepClothes(img, labels, b);
    // Someone in the photo but the model missed the clothing: keep what the user boxed.
    if (b && coverage(pixels) < MIN_COVERAGE) {
      pixels = fillHoles(keepMainItem(keepBoxedItem(img, b)), img);
      boxed = true;
    }
  }
  const found = opaqueBox(pixels);
  if (!found || coverage(pixels) < MIN_COVERAGE) {
    throw new CutOutError('no_clothes', box ? 'We could not find the clothing in that box. Try a photo on a plain background.' : 'We could not find clothing on a person. Draw a box around the item instead.');
  }
  return { pixels, box: found, boxed };
}

/** The cut-out, cropped and shrunk, as a PNG for the agent. Never stored on the server. */
export async function cutOutPng(cut: CutOut, maxSide = 768): Promise<Blob> {
  const part = crop(cut.pixels, cut.box);
  return encode(part, 'image/png', maxSide);
}

// ---- Browser-only helpers ----

export async function decode(photo: Blob, maxSide = WORK_SIDE): Promise<Pixels> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(photo, { imageOrientation: 'from-image' });
  } catch {
    throw new CutOutError('bad_photo', 'This photo could not be opened. Try a JPEG or PNG.');
  }
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const ctx = new OffscreenCanvas(w, h).getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const d = ctx.getImageData(0, 0, w, h);
  return { width: w, height: h, data: d.data };
}

export async function encode(p: Pixels, type: string, maxSide: number, quality?: number): Promise<Blob> {
  const src = new OffscreenCanvas(p.width, p.height);
  src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  const scale = Math.min(1, maxSide / Math.max(p.width, p.height));
  const w = Math.max(1, Math.round(p.width * scale));
  const h = Math.max(1, Math.round(p.height * scale));
  const out = new OffscreenCanvas(w, h);
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  return out.convertToBlob({ type, quality });
}

/** iPhones use the CPU: the GPU setting has an open bug that mixes up clothes and face. */
export function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

let segmenterPromise: Promise<import('@mediapipe/tasks-vision').ImageSegmenter> | null = null;

async function loadSegmenter() {
  const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(environment.mediapipe.wasmPath);
  return ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: environment.mediapipe.segmenterModel, delegate: isIos() ? 'CPU' : 'GPU' },
    runningMode: 'IMAGE',
    outputCategoryMask: true,
    outputConfidenceMasks: false,
  });
}

export const mediapipeSegmenter: Segmenter = async (img) => {
  segmenterPromise ??= loadSegmenter().catch((e) => {
    segmenterPromise = null;
    throw e;
  });
  const seg = await segmenterPromise;
  const res = seg.segment(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height));
  try {
    const mask = res.categoryMask;
    if (!mask) throw new CutOutError('bad_photo', 'The photo could not be read. Try another one.');
    return new Uint8Array(mask.getAsUint8Array());
  } finally {
    res.close();
  }
};
