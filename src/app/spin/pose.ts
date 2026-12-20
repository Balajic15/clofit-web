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

/**
 * Looks for a whole person facing the camera before using any AI allowance.
 * Returns what to fix, or null. If the body finder can't load, lets the photo through.
 */
export async function checkPerson(photo: Blob, length: string): Promise<string | null> {
  try {
    const lm = await loadPose();
    const bmp = await createImageBitmap(photo);
    const p = lm.detect(bmp).landmarks[0];
    bmp.close();
    if (!p) return 'We couldn’t see you in that photo. Stand 2–3 steps back, facing the camera, and try again.';
    const seen = (i: number) => (p[i]?.visibility ?? 1) > 0.5 && p[i]!.y > 0 && p[i]!.y < 1;
    if (![11, 12, 23, 24].every(seen)) return 'Your shoulders and hips need to be in the photo. Step back a little and try again.';
    if ((length === 'knee' || length === 'ankle') && ![25, 26].some(seen)) return 'This garment is long: step back so your legs are in the photo too.';
    return null;
  } catch {
    return null;
  }
}
