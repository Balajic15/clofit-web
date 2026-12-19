// Garment outlines drawn over a body, from MediaPipe pose landmarks.
// Pure functions: points in, polygons out, so the shapes can be tested without a camera.
import type { Shape } from '../shared/garment-spec';
import type { BodyStatus } from './mirror-backend';

export interface Pt {
  x: number;
  y: number;
}

export interface Landmark extends Pt {
  visibility?: number;
}

/** What the garment looks like, from the launch data (lens/contract.md). */
export interface GarmentLook {
  shape: Shape;
  sleeve: string;
  length: string;
  leg: string;
}

export interface GarmentParts {
  /** Closed outlines, drawn in order (body first, then sleeves or legs on top). */
  polygons: Pt[][];
  /** Shirt front opening, from the neck to the hem; null for other shapes. */
  placket: [Pt, Pt] | null;
  /** Where a chest print goes: centre, width in pixels, and the body's tilt in radians. */
  chest: { centre: Pt; width: number; angle: number };
  /** Pixels per centimetre at the body, for printing a pattern at its real size. */
  pxPerCm: number;
  /** Tilt of the shoulders in radians, so the cloth pattern turns with the body. */
  angle: number;
  /** Where the pattern starts: the middle of the shoulders. */
  origin: Pt;
}

// MediaPipe BlazePose landmark indexes.
export const LM = {
  nose: 0,
  lShoulder: 11,
  rShoulder: 12,
  lElbow: 13,
  rElbow: 14,
  lWrist: 15,
  rWrist: 16,
  lHip: 23,
  rHip: 24,
  lKnee: 25,
  rKnee: 26,
  lAnkle: 27,
  rAnkle: 28,
} as const;

/** Average distance between the two shoulder landmarks on an adult, in centimetres. */
export const SHOULDER_CM = 36;

const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
const len = (a: Pt): number => Math.hypot(a.x, a.y);
const dist = (a: Pt, b: Pt): number => len(sub(a, b));
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const mid = (a: Pt, b: Pt): Pt => lerp(a, b, 0.5);
const unit = (a: Pt): Pt => {
  const l = len(a);
  return l > 1e-6 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 1 };
};

/** Landmarks needed to draw a garment properly, by shape and options. */
export function neededLandmarks(look: GarmentLook | null): number[] {
  const need: number[] = [LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip];
  if (!look) return need;
  if (look.shape !== 'trousers') {
    if (look.sleeve === 'short' || look.sleeve === 'elbow') need.push(LM.lElbow, LM.rElbow);
    if (look.sleeve === 'full') need.push(LM.lElbow, LM.rElbow, LM.lWrist, LM.rWrist);
  }
  if (look.shape === 'trousers' || look.length === 'knee' || look.length === 'ankle') need.push(LM.lKnee, LM.rKnee);
  if (look.shape === 'trousers' || look.length === 'ankle') need.push(LM.lAnkle, LM.rAnkle);
  return need;
}

/**
 * none: no person found. full: every landmark this garment needs is visible and inside the picture.
 * partial: a person, but part of what the garment covers is cut off or hidden.
 */
export function bodyStatus(pose: Landmark[] | null | undefined, look: GarmentLook | null): BodyStatus {
  if (!pose || pose.length < 33) return 'none';
  const seen = (i: number) => {
    const p = pose[i];
    return !!p && (p.visibility ?? 1) >= 0.5 && p.x >= -0.02 && p.x <= 1.02 && p.y >= -0.02 && p.y <= 1.02;
  };
  const need = neededLandmarks(look);
  if (!need.slice(0, 4).some(seen)) return 'none';
  return need.every(seen) ? 'full' : 'partial';
}

/** Twice the signed area of an outline: positive when its points run clockwise on screen. */
export function signedArea(poly: Pt[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a;
}

/**
 * Turns every outline the same way round. All pieces are filled as one path, and where two pieces
 * that run opposite ways overlap, the fill rule would cancel them out and leave a hole.
 */
export function sameWinding(polys: Pt[][]): Pt[][] {
  return polys.map((p) => (signedArea(p) < 0 ? [...p].reverse() : p));
}

/** Rounds the corners of a closed outline (one pass of Chaikin's corner cutting). */
export function soften(poly: Pt[], cut = 0.22): Pt[] {
  if (poly.length < 3) return poly;
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    out.push(lerp(a, b, cut), lerp(a, b, 1 - cut));
  }
  return out;
}

/** A tube along a line of points: an arm, a sleeve or a trouser leg. `widths` are full widths. */
export function tube(points: Pt[], widths: number[]): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)]!;
    const next = points[Math.min(points.length - 1, i + 1)]!;
    const dir = unit(sub(next, prev));
    const normal = { x: -dir.y, y: dir.x };
    const half = (widths[i] ?? widths[widths.length - 1]!) / 2;
    left.push(add(points[i]!, mul(normal, half)));
    right.push(sub(points[i]!, mul(normal, half)));
  }
  return [...left, ...right.reverse()];
}

/**
 * The garment's outline over a body. `pose` is in 0–1 picture coordinates (already mirrored
 * for a selfie camera); the result is in pixels of a width × height picture.
 */
export function garmentParts(pose: Landmark[], width: number, height: number, look: GarmentLook): GarmentParts {
  const P = (i: number): Pt => ({ x: pose[i]!.x * width, y: pose[i]!.y * height });
  const ls = P(LM.lShoulder), rs = P(LM.rShoulder);
  const lh = P(LM.lHip), rh = P(LM.rHip);
  const ms = mid(ls, rs), mh = mid(lh, rh);

  const sw = Math.max(dist(ls, rs), 1);
  const torso = Math.max(dist(ms, mh), sw * 0.8);
  const down = unit(sub(mh, ms));
  // "Out" points away from the body's middle on each side.
  const lOut = unit(sub(ls, rs)), rOut = mul(lOut, -1);
  const hipSide = unit(sub(lh, rh));
  const hw = Math.max(dist(lh, rh), sw * 0.5);
  // Tilt of the shoulder line, measured from whichever shoulder is on the left of the picture.
  const [leftmost, rightmost] = ls.x <= rs.x ? [ls, rs] : [rs, ls];
  const angle = Math.atan2(rightmost.y - leftmost.y, rightmost.x - leftmost.x);

  const polygons: Pt[][] = [];
  let placket: [Pt, Pt] | null = null;

  if (look.shape === 'trousers') {
    const waistC = sub(mh, mul(down, 0.12 * torso));
    const halfWaist = Math.max(0.85 * hw, 0.42 * sw);
    // The waist piece reaches well down the thighs so it blends into the legs without a gap.
    const crotch = add(mh, mul(down, 0.3 * torso));
    const lOuter = add(add(lh, mul(hipSide, 0.42 * hw)), mul(down, 0.3 * torso));
    const rOuter = add(sub(rh, mul(hipSide, 0.42 * hw)), mul(down, 0.3 * torso));
    const waistPiece = soften([add(waistC, mul(hipSide, halfWaist)), lOuter, crotch, rOuter, sub(waistC, mul(hipSide, halfWaist))], 0.12);

    const wide = look.leg === 'wide';
    const leg = (hip: Pt, knee: Pt, ankle: Pt, out: Pt) => {
      const top = add(hip, mul(out, 0.08 * hw));
      const foot = add(ankle, mul(unit(sub(ankle, knee)), 0.04 * torso));
      return tube([top, knee, foot], [0.6 * sw, wide ? 0.48 * sw : 0.36 * sw, wide ? 0.62 * sw : 0.3 * sw]);
    };
    polygons.push(leg(lh, P(LM.lKnee), P(LM.lAnkle), hipSide), leg(rh, P(LM.rKnee), P(LM.rAnkle), mul(hipSide, -1)), waistPiece);
  } else {
    const sleeveless = look.sleeve === 'none';
    const up = mul(down, -1);
    const lNeck = add(lerp(ls, rs, 0.3), mul(up, 0.06 * torso));
    const rNeck = add(lerp(ls, rs, 0.7), mul(up, 0.06 * torso));
    const neckDip = add(ms, mul(down, (look.shape === 'dress' ? 0.14 : 0.1) * torso));
    const lShoulder = sleeveless ? lerp(ls, rs, 0.1) : add(add(ls, mul(lOut, 0.1 * sw)), mul(up, 0.02 * torso));
    const rShoulder = sleeveless ? lerp(ls, rs, 0.9) : add(add(rs, mul(rOut, 0.1 * sw)), mul(up, 0.02 * torso));
    const lArm = add(add(ls, mul(down, (sleeveless ? 0.34 : 0.3) * torso)), mul(lOut, (sleeveless ? -0.04 : 0.02) * sw));
    const rArm = add(add(rs, mul(down, (sleeveless ? 0.34 : 0.3) * torso)), mul(rOut, (sleeveless ? -0.04 : 0.02) * sw));
    const halfHip = Math.max(0.9 * hw, 0.46 * sw);
    const lHipEdge = add(mh, mul(hipSide, halfHip));
    const rHipEdge = sub(mh, mul(hipSide, halfHip));

    let hemC: Pt;
    let halfHem: number;
    let throughHip = true;
    if (look.length === 'waist') {
      hemC = lerp(ms, mh, 0.85);
      halfHem = (0.5 * sw + halfHip) / 2 + 0.05 * sw;
      throughHip = false;
    } else if (look.length === 'knee') {
      const lk = P(LM.lKnee), rk = P(LM.rKnee);
      hemC = add(mid(lk, rk), mul(down, 0.05 * torso));
      halfHem = Math.max(halfHip * 1.15, dist(lk, rk) / 2 + 0.35 * sw);
    } else if (look.length === 'ankle') {
      const la = P(LM.lAnkle), ra = P(LM.rAnkle);
      hemC = add(mid(la, ra), mul(down, 0.02 * torso));
      halfHem = Math.max(halfHip * 1.35, dist(la, ra) / 2 + 0.4 * sw);
    } else {
      hemC = add(mh, mul(down, 0.15 * torso));
      halfHem = halfHip * 1.03;
    }
    const lHem = add(hemC, mul(hipSide, halfHem));
    const rHem = sub(hemC, mul(hipSide, halfHem));
    // A slight curve at the hem, lowest in the middle.
    const hemMid = add(hemC, mul(down, 0.03 * torso));

    const body: Pt[] = [lNeck, neckDip, rNeck, rShoulder, rArm];
    if (throughHip) body.push(rHipEdge);
    body.push(rHem, hemMid, lHem);
    if (throughHip) body.push(lHipEdge);
    body.push(lArm, lShoulder);
    polygons.push(soften(body, 0.18));

    if (!sleeveless) {
      const sleeve = (s: Pt, e: Pt, w: Pt, out: Pt) => {
        const start = add(s, mul(out, 0.06 * sw));
        if (look.sleeve === 'short') return tube([start, lerp(s, e, 0.45)], [0.36 * sw, 0.3 * sw]);
        if (look.sleeve === 'elbow') return tube([start, lerp(s, e, 1.05)], [0.36 * sw, 0.25 * sw]);
        return tube([start, e, lerp(e, w, 0.95)], [0.36 * sw, 0.25 * sw, 0.19 * sw]);
      };
      polygons.push(sleeve(ls, P(LM.lElbow), P(LM.lWrist), lOut), sleeve(rs, P(LM.rElbow), P(LM.rWrist), rOut));
    }
    if (look.shape === 'shirt') placket = [neckDip, hemC];
  }

  return {
    polygons: sameWinding(polygons),
    placket,
    chest: { centre: lerp(ms, mh, 0.38), width: 0.55 * sw, angle },
    pxPerCm: sw / SHOULDER_CM,
    angle,
    origin: ms,
  };
}
