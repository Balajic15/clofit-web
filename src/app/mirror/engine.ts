import { environment } from '../../environments/environment';
import { BodyBackend } from './body-backend';
import type { MirrorBackend } from './mirror-backend';
import { SnapBackend } from './snap-backend';

type SnapSettings = typeof environment.snap;

/**
 * Snap's 3D Lenses take over only when everything for them is set: the token, the Lens group
 * and a Lens for each of the four shapes. Until then the mirror uses MediaPipe body tracking.
 */
export function snapReady(snap: SnapSettings = environment.snap): boolean {
  return !!(snap.apiToken && snap.lensGroupId && Object.values(snap.lensIds).every(Boolean));
}

/** True when this build's mirror runs on Snap Camera Kit (its terms and credit then apply). */
export const USES_SNAP = snapReady();

export function createMirrorBackend(): MirrorBackend {
  return USES_SNAP ? new SnapBackend() : new BodyBackend();
}
