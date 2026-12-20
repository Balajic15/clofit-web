import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import { environment } from '../../environments/environment';

let landmarker: Promise<PoseLandmarker> | null = null;

/** MediaPipe's body finder, for still photos. Runs on the phone. */
function loadPose(): Promise<PoseLandmarker> {
  landmarker ??= (async () => {
    const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(environment.mediapipe.wasmPath);
    return PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: environment.mediapipe.poseModel, delegate: 'GPU' },
      runningMode: 'IMAGE',
      numPoses: 1,
    });
  })().catch((e) => {
    landmarker = null;
    throw e;
  });
  return landmarker;
}

/** Starts loading the body finder in the background, so the first check is quick. */
export function warmPose(): void {
  void loadPose().catch(() => undefined);
}

/** A body point from MediaPipe: x and y run 0–1 across the photo. */
export interface Point {
  x: number;
  y: number;
  visibility?: number;
}

export const PHOTO_PROBLEMS = {
  none: 'We couldn’t see a person in that photo. Stand 2–3 steps back, facing the camera, and try again.',
  selfie:
    'This looks like a selfie. Ask someone to take the photo, or prop your phone up and use its timer, standing with your arms by your sides.',
  head: 'Your head needs to be in the photo. Hold the phone a little higher, or step back.',
  feet: 'We need your whole body, from head to feet. Step back until your feet are in the photo too.',
  body: 'Your shoulders, hips and knees need to be in the photo. Step back so your whole body fits.',
} as const;

// MediaPipe pose points: nose 0, ears 7/8, shoulders 11/12, wrists 15/16, hips 23/24, knees 25/26, ankles 27/28.
const NOSE = 0, L_EAR = 7, R_EAR = 8, L_SH = 11, R_SH = 12, L_WR = 15, R_WR = 16;

/**
 * Decides whether a photo shows one whole person, head to feet, the way the try-on needs: not a
 * selfie (a hand held up by the face, as when holding the phone, or a mirror selfie). Returns what
 * to fix, or null.
 */
export function judgePose(p: Point[] | undefined): string | null {
  if (!p || p.length < 29) return PHOTO_PROBLEMS.none;
  const seen = (i: number) => (p[i]?.visibility ?? 1) > 0.5 && p[i]!.x > 0 && p[i]!.x < 1 && p[i]!.y > 0 && p[i]!.y < 1;
  if (![11, 12, 23, 24].every(seen)) return PHOTO_PROBLEMS.body;
  if (![NOSE, L_EAR, R_EAR].some(seen)) return PHOTO_PROBLEMS.head;
  if (![25, 26].every(seen)) return PHOTO_PROBLEMS.body;
  if (![27, 28].every(seen)) return PHOTO_PROBLEMS.feet;
  // A selfie: a wrist up at the face (holding the phone), above the shoulders and close to the head.
  const shoulderW = Math.hypot(p[L_SH]!.x - p[R_SH]!.x, p[L_SH]!.y - p[R_SH]!.y) || 0.1;
  const shoulderY = Math.min(p[L_SH]!.y, p[R_SH]!.y);
  const head = p[NOSE]!;
  for (const w of [L_WR, R_WR]) {
    const wr = p[w];
    if (!wr || (wr.visibility ?? 1) < 0.4) continue;
    const nearFace = Math.hypot(wr.x - head.x, wr.y - head.y) < 1.3 * shoulderW;
    if (nearFace && wr.y < shoulderY + 0.25 * shoulderW) return PHOTO_PROBLEMS.selfie;
  }
  return null;
}

/**
 * Checks the photo on the phone before any AI is used: one whole person, head to feet, not a
 * selfie. Returns what to fix, or null. If the body finder can't load on this phone, lets the
 * photo through (the server still asks the AI to keep the whole body as it is).
 */
export async function checkPerson(photo: Blob): Promise<string | null> {
  let lm: PoseLandmarker;
  try {
    lm = await loadPose();
  } catch {
    return null;
  }
  const bmp = await createImageBitmap(photo);
  try {
    return judgePose(lm.detect(bmp).landmarks[0]);
  } finally {
    bmp.close();
  }
}
