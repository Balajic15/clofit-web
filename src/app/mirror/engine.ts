import { environment } from '../../environments/environment';
import { BodyBackend } from './body-backend';
import { Body3dBackend, canDraw3d } from './body3d-backend';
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

/**
 * The flat mirror instead of 3D: on a phone that can't draw 3D, or when asked with ?flat=1
 * in the address (remembered on this phone; ?flat=0 goes back to 3D).
 */
export function wantsFlat(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('flat');
    if (q === '1' || q === '0') localStorage.setItem('clofit.flatMirror', q);
    return localStorage.getItem('clofit.flatMirror') === '1';
  } catch {
    return false;
  }
}

/** Snap when it is set up; otherwise the 3D mirror, or the flat one. */
export function createMirrorBackend(): MirrorBackend {
  if (USES_SNAP) return new SnapBackend();
  return !wantsFlat() && canDraw3d() ? new Body3dBackend() : new BodyBackend();
}
