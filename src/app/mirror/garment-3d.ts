// A 3D garment built around a 3D body every frame, from MediaPipe pose landmarks.
// Pure functions (no three.js, no camera), so the geometry can be tested.
//
// Space: picture pixels. x to the right, y down, z away from the camera (MediaPipe's
// landmark z is in the same scale as x, so z × picture width gives pixels too).
// The garment is a set of tubes: rings of points around the body, the torso and skirt
// following the spine and the legs, sleeves following the arms. As the person turns,
// the rings turn with their shoulders and hips, so the cloth wraps the front, sides and back.
import type { GarmentLook } from './garment-shape';

export interface V3 {
  x: number;
  y: number;
  z: number;
}

/** One landmark in pixels, with how sure the model is that it can see it. */
export interface Joint extends V3 {
  visibility: number;
}

export type PieceKind = 'cloth' | 'hidden';

/** A tube of rings × (segments + 1) points. `hidden` pieces only hide what is behind them (hands in front of the body). */
export interface Piece {
  name: string;
  kind: PieceKind;
  rings: number;
  segments: number;
  positions: Float32Array;
  uvs: Float32Array;
}

export interface GarmentMesh {
  pieces: Piece[];
  /** For a chest print: the torso's distance round at the chest and its length, in pixels. */
  torso: { around: number; length: number; chestV: number; chestWidth: number } | null;
  /** About one shoulder width in pixels, the garment's scale. */
  shoulderPx: number;
}

export interface MeshOptions {
  /** Pixels one tile of the cloth covers. */
  tilePx: number;
  /** Map the torso once round (0–1), for a chest print, instead of repeating the cloth. */
  unwrap: boolean;
}

/** What the garment remembers about the body between frames. */
export interface BodyMemory {
  /** Which way the chest faced last frame. */
  front: V3 | null;
  /** Full shoulder and hip-joint widths as shares of the torso length, learned when the person faces the camera. */
  shoulderRatio: number;
  hipRatio: number;
}

export function newMemory(): BodyMemory {
  return { front: null, shoulderRatio: 0.72, hipRatio: 0.42 };
}

/** Moving parts of the garment (the skirt's swing), kept from frame to frame. */
export interface SwingState {
  key: string;
  at: V3[];
  speed: V3[];
}

// MediaPipe BlazePose indexes.
const J = {
  nose: 0, lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lPinky: 17, rPinky: 18, lIndex: 19, rIndex: 20, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28,
} as const;

/** Points round each ring. */
export const SEGMENTS = 40;
/** Rings down the torso (and skirt), by length. Fixed per look, so the mesh keeps its size. */
const TORSO_RINGS: Record<string, number> = { waist: 14, hip: 20, knee: 34, ankle: 46 };
/** Rings along a sleeve, by sleeve length. */
const SLEEVE_RINGS: Record<string, number> = { short: 5, elbow: 9, full: 15 };

// ---- Small vector helpers ----
const v = (x: number, y: number, z: number): V3 => ({ x, y, z });
const add = (a: V3, b: V3): V3 => v(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a: V3, b: V3): V3 => v(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (a: V3, k: number): V3 => v(a.x * k, a.y * k, a.z * k);
const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: V3, b: V3): V3 => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const len = (a: V3): number => Math.hypot(a.x, a.y, a.z);
const unit = (a: V3, fallback: V3 = v(1, 0, 0)): V3 => {
  const l = len(a);
  return l > 1e-6 ? mul(a, 1 / l) : fallback;
};
const lerp = (a: V3, b: V3, t: number): V3 => v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
const mid = (a: V3, b: V3): V3 => lerp(a, b, 0.5);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
};

/** A point along a path of points, `d` pixels from its start (past the end it carries on straight). */
function along(path: V3[], d: number): { p: V3; dir: V3 } {
  for (let i = 0; i < path.length - 1; i++) {
    const seg = sub(path[i + 1]!, path[i]!);
    const l = len(seg);
    if (d <= l || i === path.length - 2) {
      const dir = unit(seg, v(0, 1, 0));
      return { p: add(path[i]!, mul(dir, d)), dir };
    }
    d -= l;
  }
  return { p: path[0]!, dir: v(0, 1, 0) };
}

function pathLength(path: V3[]): number {
  let l = 0;
  for (let i = 0; i < path.length - 1; i++) l += len(sub(path[i + 1]!, path[i]!));
  return l;
}

/** Piecewise-linear lookup in [s, value] pairs. */
function curve(points: [number, number][], s: number): number {
  if (s <= points[0]![0]) return points[0]![1];
  for (let i = 1; i < points.length; i++) {
    const [s1, v1] = points[i]!;
    const [s0, v0] = points[i - 1]!;
    if (s <= s1) return v0 + ((v1 - v0) * (s - s0)) / (s1 - s0 || 1);
  }
  return points[points.length - 1]![1];
}

interface Ring {
  c: V3;
  /** The ring's two axes: across the body and front-to-back. */
  a: V3;
  f: V3;
  rx: number;
  rz: number;
  /** Fold depth (share of the radius) for hanging cloth. */
  fold: number;
}

/** Ring points and texture coordinates for a tube. */
function tube(name: string, kind: PieceKind, rings: Ring[], uRepeat: number, vScale: number, vFrom = 0): Piece {
  const S = SEGMENTS;
  const positions = new Float32Array(rings.length * (S + 1) * 3);
  const uvs = new Float32Array(rings.length * (S + 1) * 2);
  let along = vFrom;
  rings.forEach((r, i) => {
    if (i > 0) along += len(sub(r.c, rings[i - 1]!.c));
    for (let k = 0; k <= S; k++) {
      const t = (k / S) * Math.PI * 2;
      const fold = 1 + r.fold * Math.sin(t * 9 + 1.3);
      const p = add(r.c, add(mul(r.a, r.rx * fold * Math.cos(t)), mul(r.f, r.rz * fold * Math.sin(t))));
      const o = (i * (S + 1) + k) * 3;
      positions[o] = p.x;
      positions[o + 1] = p.y;
      positions[o + 2] = p.z;
      uvs[(i * (S + 1) + k) * 2] = (k / S) * uRepeat;
      uvs[(i * (S + 1) + k) * 2 + 1] = along * vScale;
    }
  });
  return { name, kind, rings: rings.length, segments: S, positions, uvs };
}

/** Triangles for a tube of `rings` × (`segments` + 1) points. The same for every frame of a look. */
export function tubeIndices(rings: number, segments: number): Uint32Array {
  const out = new Uint32Array(Math.max(0, rings - 1) * segments * 6);
  let o = 0;
  for (let i = 0; i < rings - 1; i++) {
    for (let k = 0; k < segments; k++) {
      const a = i * (segments + 1) + k;
      const b = a + segments + 1;
      out.set([a, b, a + 1, a + 1, b, b + 1], o);
      o += 6;
    }
  }
  return out;
}

/** Rings along a limb path (shoulder → elbow → wrist), turning smoothly so the tube doesn't twist. */
function limbRings(path: V3[], from: number, to: number, radius: (d: number) => number, front: V3, n: number): Ring[] {
  const rings: Ring[] = [];
  let normal: V3 | null = null;
  for (let i = 0; i < n; i++) {
    const d = from + ((to - from) * i) / (n - 1);
    const { p, dir } = along(path, d);
    // Keep the ring's axis turning only as much as the limb does.
    let a: V3 = normal ? sub(normal, mul(dir, dot(dir, normal))) : cross(dir, front);
    a = unit(a, unit(cross(dir, v(0, 0, 1)), v(1, 0, 0)));
    normal = a;
    const f = unit(cross(a, dir), v(0, 0, -1));
    const r = radius(d);
    rings.push({ c: p, a, f, rx: r, rz: r, fold: 0 });
  }
  return rings;
}

/**
 * The model's depth guesses are noisy, so the 3D body is rebuilt from what is reliable:
 * how much the turn is comes from how narrow the shoulders and hips look against their full width
 * (learned while facing the camera); the depth guess only says which shoulder is nearer.
 * Leaning towards or away from the camera is ignored, and limbs keep only half their depth guess.
 */
export function steadyJoints(raw: Joint[], mem: BodyMemory): Joint[] {
  const j = raw.map((p) => ({ ...p }));
  const ls = j[J.lShoulder]!, rs = j[J.rShoulder]!, lh = j[J.lHip]!, rh = j[J.rHip]!;
  const flat = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.y - b.y);
  const torso = Math.max(1, flat(mid(ls, rs), mid(lh, rh)));
  // Learn the full widths: the widest they look is closest to facing the camera.
  const sr = flat(ls, rs) / torso, hr = flat(lh, rh) / torso;
  mem.shoulderRatio = clamp(Math.max(sr, mem.shoulderRatio * 0.999), 0.6, 1.0);
  mem.hipRatio = clamp(Math.max(hr, mem.hipRatio * 0.999), 0.32, 0.65);

  const pair = (a: Joint, b: Joint, full: number, z0: number) => {
    const seen = flat(a, b);
    const depth = Math.sqrt(Math.max(0, full * full - seen * seen));
    const sign = a.z - b.z >= 0 ? 1 : -1;
    const oldA = a.z, oldB = b.z;
    a.z = z0 + (sign * depth) / 2;
    b.z = z0 - (sign * depth) / 2;
    return [a.z - oldA, b.z - oldB] as const;
  };
  const zMid = 0.5 * (mid(ls, rs).z + mid(lh, rh).z); // one depth for the spine: no lean
  const rawZ = j.map((p) => p.z);
  pair(ls, rs, mem.shoulderRatio * torso, zMid);
  pair(lh, rh, mem.hipRatio * torso, zMid);
  // Limbs: half their own depth guess, measured from the joint they hang from.
  const limb = (child: number, parent: number, rawParent: number) => {
    j[child]!.z = j[parent]!.z + 0.5 * (rawZ[child]! - rawParent);
  };
  limb(J.lElbow, J.lShoulder, rawZ[J.lShoulder]!);
  limb(J.rElbow, J.rShoulder, rawZ[J.rShoulder]!);
  limb(J.lWrist, J.lElbow, rawZ[J.lElbow]!);
  limb(J.rWrist, J.rElbow, rawZ[J.rElbow]!);
  for (const [c, p] of [[J.lIndex, J.lWrist], [J.lPinky, J.lWrist], [J.rIndex, J.rWrist], [J.rPinky, J.rWrist]] as const) limb(c, p, rawZ[p]!);
  limb(J.lKnee, J.lHip, rawZ[J.lHip]!);
  limb(J.rKnee, J.rHip, rawZ[J.rHip]!);
  limb(J.lAnkle, J.lKnee, rawZ[J.lKnee]!);
  limb(J.rAnkle, J.rKnee, rawZ[J.rKnee]!);
  return j;
}

/** The body measured from the pose, in pixels. */
export interface Body {
  shoulderMid: V3;
  hipMid: V3;
  /** Unit vectors: up the spine, across the shoulders, across the hips, out of the chest. */
  up: V3;
  across: V3;
  acrossHip: V3;
  front: V3;
  /** Half the shoulder width, half the hip-joint width and the torso length. */
  hs: number;
  hh: number;
  torso: number;
}

/**
 * Body axes from the pose. `prevFront` keeps the chest direction steady from frame to frame;
 * the face decides it when it is clearly seen (facing the camera) or clearly not (back turned).
 */
export function measureBody(j: Joint[], prevFront: V3 | null): Body {
  const ls = j[J.lShoulder]!, rs = j[J.rShoulder]!, lh = j[J.lHip]!, rh = j[J.rHip]!;
  const shoulderMid = mid(ls, rs);
  const hipMid = mid(lh, rh);
  const torso = Math.max(1, len(sub(shoulderMid, hipMid)));
  const up = unit(sub(shoulderMid, hipMid), v(0, -1, 0));
  const across = unit(sub(ls, rs));
  let acrossHip = unit(sub(lh, rh));
  if (dot(acrossHip, across) < 0) acrossHip = mul(acrossHip, -1);
  let front = unit(cross(across, up), v(0, 0, -1));
  const face = j[J.nose]?.visibility ?? 0;
  if (face > 0.8) {
    if (front.z > 0) front = mul(front, -1); // facing the camera: chest towards it (z smaller)
  } else if (face < 0.1 && (ls.visibility ?? 0) > 0.5) {
    if (front.z < 0) front = mul(front, -1); // back to the camera
  } else if (prevFront && dot(front, prevFront) < 0) {
    front = mul(front, -1);
  }
  // Seen side on, the model squeezes the shoulders together; the torso length doesn't change.
  const hs = 0.5 * Math.max(len(sub(ls, rs)), 0.7 * torso);
  const hh = Math.max(0.5 * len(sub(lh, rh)), 0.6 * hs);
  return { shoulderMid, hipMid, up, across, acrossHip, front, hs, hh, torso };
}

/** Where the hem falls, in torso lengths below the shoulders (1 = the hips). */
function hemLevel(look: GarmentLook, j: Joint[], b: Body): number {
  const legTo = (knee: boolean) => {
    const l = knee ? [j[J.lKnee]!, j[J.rKnee]!] : [j[J.lAnkle]!, j[J.rAnkle]!];
    const d = 0.5 * (len(sub(l[0]!, j[J.lHip]!)) + len(sub(l[1]!, j[J.rHip]!)));
    return d / b.torso;
  };
  switch (look.length) {
    case 'waist': return 0.72;
    case 'knee': return 1 + clamp(legTo(true), 0.6, 1.6) + 0.05;
    case 'ankle': return 1 + clamp(legTo(false), 1.3, 2.8) - 0.08;
    default: return 1.14; // hip
  }
}

/** The garment for this pose. `swing` carries the skirt's movement between frames (null for a still photo). */
export function garmentMesh(raw: Joint[], look: GarmentLook, opt: MeshOptions, swing: SwingState | null, dt: number, mem: BodyMemory): GarmentMesh & { body: Body } {
  const j = steadyJoints(raw, mem);
  const b = measureBody(j, mem.front);
  mem.front = b.front;
  const pieces: Piece[] = [];
  const tile = Math.max(4, opt.tilePx);
  const sleeveless = look.sleeve === 'none';
  let torsoInfo: GarmentMesh['torso'] = null;

  const legPath = (side: 'l' | 'r') =>
    side === 'l' ? [j[J.lHip]!, j[J.lKnee]!, j[J.lAnkle]!] : [j[J.rHip]!, j[J.rKnee]!, j[J.rAnkle]!];
  const midLeg = [b.hipMid, mid(j[J.lKnee]!, j[J.rKnee]!), mid(j[J.lAnkle]!, j[J.rAnkle]!)];

  if (look.shape !== 'trousers') {
    const hem = hemLevel(look, j, b);
    const flare = look.shape === 'dress' ? 0.5 : look.shape === 'kurta' ? 0.16 : 0.05;
    const hipRx = Math.max(1.6 * b.hh, 0.98 * b.hs);
    const rxAt: [number, number][] = sleeveless
      ? [[0, 0.82], [0.18, 1.0], [0.45, 0.96], [0.7, 0.92], [1, hipRx / b.hs]]
      : [[0, 1.08], [0.18, 1.06], [0.45, 1.0], [0.7, look.shape === 'shirt' ? 0.96 : 0.98], [1, hipRx / b.hs]];
    const rzAt: [number, number][] = [[0, 0.52], [0.18, 0.68], [0.45, 0.66], [0.7, 0.6], [1, 0.66]];

    const rings: Ring[] = [];
    // The neck and the slope down to the shoulders.
    const neckR = sleeveless || look.shape === 'dress' ? 0.5 : 0.36;
    // The tracked shoulder point is the joint; the shoulder's top is a few centimetres above it.
    rings.push({ c: add(b.shoulderMid, mul(b.up, 0.13 * b.torso)), a: b.across, f: b.front, rx: neckR * b.hs, rz: 0.3 * b.hs, fold: 0 });
    rings.push({ c: add(b.shoulderMid, mul(b.up, 0.11 * b.torso)), a: b.across, f: b.front, rx: (neckR + 0.25) * b.hs, rz: 0.4 * b.hs, fold: 0 });
    rings.push({ c: add(b.shoulderMid, mul(b.up, 0.085 * b.torso)), a: b.across, f: b.front, rx: (neckR + 0.55) * b.hs, rz: 0.47 * b.hs, fold: 0 });

    const n = TORSO_RINGS[look.length] ?? TORSO_RINGS['hip']!;
    const skirtKey = `${look.shape}:${look.length}:${n}`;
    if (swing && swing.key !== skirtKey) Object.assign(swing, { key: skirtKey, at: [], speed: [] });
    for (let i = 0; i < n; i++) {
      const s = (hem * i) / (n - 1);
      let c: V3;
      let a: V3;
      let rx = curve(rxAt, s) * b.hs;
      if (s <= 1) {
        c = add(lerp(b.shoulderMid, b.hipMid, s), mul(b.up, 0.05 * b.torso * (1 - smooth(0, 0.25, s))));
        a = unit(lerp(b.across, b.acrossHip, s));
      } else {
        // Below the hips: hang between the legs, wide enough to cover them, flaring towards the hem.
        const d = (s - 1) * b.torso;
        c = along(midLeg, d).p;
        a = b.acrossHip;
        const legGap = 0.5 * len(sub(along(legPath('l'), d).p, along(legPath('r'), d).p));
        rx = Math.max(hipRx + flare * b.hs * (s - 1), legGap + 0.55 * b.hh);
        // Swing: the hem trails behind quick moves and settles back.
        if (swing) {
          const w = smooth(1, hem, s);
          const at = (swing.at[i] ??= { ...c });
          const sp = (swing.speed[i] ??= v(0, 0, 0));
          if (len(sub(at, c)) > b.torso) {
            Object.assign(at, c);
            Object.assign(sp, v(0, 0, 0));
          }
          const stiff = 70 - 40 * w;
          const acc = sub(mul(sub(c, at), stiff), mul(sp, 9));
          Object.assign(sp, add(sp, mul(acc, dt)));
          Object.assign(at, add(at, mul(sp, dt)));
          const off = sub(at, c);
          const max = 0.3 * b.torso;
          const lim = len(off) > max ? mul(off, max / len(off)) : off;
          c = add(c, mul(lim, w));
        }
      }
      const fold = (look.shape === 'shirt' ? 0.012 : look.shape === 'dress' ? 0.06 : 0.04) * smooth(0.75, 1.15, s);
      rings.push({ c, a, f: unit(sub(b.front, mul(a, dot(b.front, a))), b.front), rx: rx * 1.03, rz: curve(rzAt, Math.min(s, 1)) * b.hs * (s > 1 ? 1 + 0.4 * (s - 1) : 1), fold });
    }
    const around = Math.PI * (1.06 * b.hs + 0.62 * b.hs);
    let length = 0;
    for (let i = 1; i < rings.length; i++) length += len(sub(rings[i]!.c, rings[i - 1]!.c));
    pieces.push(opt.unwrap ? tube('body', 'cloth', rings, 1, 1 / length) : tube('body', 'cloth', rings, around / tile, 1 / tile));
    torsoInfo = { around, length, chestV: (0.1 * b.torso + 0.2 * b.torso) / length, chestWidth: 1.15 * b.hs };

    // Sleeves along each arm.
    if (!sleeveless) {
      for (const side of ['l', 'r'] as const) {
        const sh = side === 'l' ? j[J.lShoulder]! : j[J.rShoulder]!;
        const el = side === 'l' ? j[J.lElbow]! : j[J.rElbow]!;
        const wr = side === 'l' ? j[J.lWrist]! : j[J.rWrist]!;
        const out = mul(b.across, (side === 'l' ? 1 : -1) * 0.1 * b.hs);
        // Just below the shoulder point, so the sleeve's top doesn't stand above the shoulder line.
        const start = add(add(sh, out), mul(b.up, -0.02 * b.torso));
        const path = [start, el, wr];
        const upper = len(sub(el, start));
        const end = look.sleeve === 'short' ? 0.45 * upper : look.sleeve === 'elbow' ? upper + 0.06 * b.torso : pathLength(path) - 0.04 * b.torso;
        const r = (d: number) => {
          const t = d / Math.max(1, upper);
          return b.hs * (look.sleeve === 'short' ? 0.33 - 0.03 * t : t <= 1 ? 0.33 - 0.08 * t : 0.25 - 0.05 * (t - 1));
        };
        pieces.push(tube(`sleeve-${side}`, 'cloth', limbRings(path, -0.08 * b.torso, end, r, b.front, SLEEVE_RINGS[look.sleeve] ?? 9), (2 * Math.PI * 0.3 * b.hs) / tile, 1 / tile));
        // Bare arm and hand in front of the body: they must hide the cloth behind them.
        const handTip = mid(side === 'l' ? j[J.lIndex]! : j[J.rIndex]!, side === 'l' ? j[J.lPinky]! : j[J.rPinky]!);
        const bare = [start, el, wr, handTip];
        const bareFrom = Math.min(end, pathLength(path)) + 0.02 * b.torso;
        if (bareFrom < pathLength(bare)) {
          pieces.push(tube(`arm-${side}`, 'hidden', limbRings(bare, bareFrom, pathLength(bare), () => 0.2 * b.hs, b.front, 8), 1, 1));
        }
      }
    } else {
      for (const side of ['l', 'r'] as const) pieces.push(bareArm(j, side, b));
    }
  } else {
    // Trousers: a waistband and seat, then a tube down each leg.
    const seatRx = Math.max(1.65 * b.hh, 0.9 * b.hs);
    const rings: Ring[] = [];
    for (const s of [0.8, 0.9, 1, 1.1, 1.18]) {
      rings.push({ c: lerp(b.shoulderMid, b.hipMid, s), a: b.acrossHip, f: b.front, rx: (s < 0.95 ? 0.95 : 1) * seatRx, rz: 0.62 * b.hs, fold: 0 });
    }
    pieces.push(tube('seat', 'cloth', rings, (Math.PI * 1.6 * seatRx) / tile, 1 / tile));
    const wide = look.leg === 'wide';
    for (const side of ['l', 'r'] as const) {
      const path = legPath(side);
      const thigh = len(sub(path[1]!, path[0]!));
      const total = pathLength(path) - 0.04 * b.torso;
      const r = (d: number) => {
        const t = d / Math.max(1, thigh);
        const knee = wide ? 0.85 : 0.55;
        const ankle = wide ? 1.05 : 0.48;
        return b.hh * (t <= 1 ? 0.95 + (knee - 0.95) * t : knee + (ankle - knee) * clamp(t - 1, 0, 1));
      };
      pieces.push(tube(`leg-${side}`, 'cloth', limbRings(path, -0.05 * b.torso, total, r, b.front, 18), (2 * Math.PI * 0.8 * b.hh) / tile, 1 / tile, 0));
    }
    for (const side of ['l', 'r'] as const) pieces.push(bareArm(j, side, b));
  }
  return { pieces, torso: torsoInfo, shoulderPx: 2 * b.hs, body: b };
}

/** A whole bare arm and hand that hides cloth behind it. */
function bareArm(j: Joint[], side: 'l' | 'r', b: Body): Piece {
  const L = side === 'l';
  const path = [L ? j[J.lShoulder]! : j[J.rShoulder]!, L ? j[J.lElbow]! : j[J.rElbow]!, L ? j[J.lWrist]! : j[J.rWrist]!, mid(L ? j[J.lIndex]! : j[J.rIndex]!, L ? j[J.lPinky]! : j[J.rPinky]!)];
  return tube(`arm-${side}`, 'hidden', limbRings(path, 0.25 * len(sub(path[1]!, path[0]!)), pathLength(path), () => 0.22 * b.hs, b.front, 10), 1, 1);
}
