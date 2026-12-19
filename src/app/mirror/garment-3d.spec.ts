import { describe, expect, it } from 'vitest';
import type { GarmentLook } from './garment-shape';
import { SEGMENTS, garmentMesh as mesh, newMemory, steadyJoints, tubeIndices, type BodyMemory, type Joint, type Piece, type SwingState } from './garment-3d';

// A standing body in metres (y down, z away from the camera), facing the camera.
const BODY: Record<number, [number, number, number]> = {
  0: [0, -0.7, -0.1], 11: [0.18, -0.48, 0], 12: [-0.18, -0.48, 0], 13: [0.25, -0.2, 0.02], 14: [-0.25, -0.2, 0.02],
  15: [0.27, 0.06, -0.03], 16: [-0.27, 0.06, -0.03], 17: [0.27, 0.14, -0.03], 18: [-0.27, 0.14, -0.03], 19: [0.26, 0.15, -0.05], 20: [-0.26, 0.15, -0.05],
  23: [0.1, 0, 0], 24: [-0.1, 0, 0], 25: [0.11, 0.45, -0.01], 26: [-0.11, 0.45, -0.01], 27: [0.11, 0.88, 0.02], 28: [-0.11, 0.88, 0.02],
};

/** The body turned `deg` degrees round, `shift` pixels to the right, in a 400 × 800 picture. */
function pose(deg = 0, shift = 0): Joint[] {
  const a = (deg * Math.PI) / 180;
  const out: Joint[] = [];
  for (let i = 0; i < 33; i++) {
    const [x, y, z] = BODY[i] ?? BODY[0]!;
    const xr = x * Math.cos(a) + z * Math.sin(a);
    const zr = -x * Math.sin(a) + z * Math.cos(a);
    out.push({ x: 200 + shift + xr * 380, y: 360 + y * 380, z: zr * 380, visibility: 0.99 });
  }
  out[0]!.visibility = Math.cos(a) > 0.35 ? 0.99 : Math.cos(a) < -0.2 ? 0.02 : 0.5;
  return out;
}

const KURTA: GarmentLook = { shape: 'kurta', sleeve: 'elbow', length: 'knee', leg: 'straight' };
const OPT = { tilePx: 40, unwrap: false };
/** Each call as a fresh camera session unless a memory is passed. */
const garmentMesh = (j: Joint[], look: GarmentLook, opt: typeof OPT, swing: SwingState | null, dt: number, mem: BodyMemory | null) =>
  mesh(j, look, opt, swing, dt, mem ?? newMemory());
const names = (ps: Piece[]) => ps.map((p) => `${p.name}:${p.kind}`);

function width(p: Piece): number {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < p.positions.length; i += 3) {
    lo = Math.min(lo, p.positions[i]!);
    hi = Math.max(hi, p.positions[i]!);
  }
  return hi - lo;
}

/** Centre of the last ring (the hem). */
function hemCentre(p: Piece): number {
  const S = p.segments + 1;
  let x = 0;
  for (let k = 0; k < S; k++) x += p.positions[((p.rings - 1) * S + k) * 3]!;
  return x / S;
}

describe('3D garment', () => {
  it('makes two triangles for every square of a tube', () => {
    expect(tubeIndices(3, 4).length).toBe(2 * 4 * 6);
    expect(Math.max(...tubeIndices(3, 4))).toBe(3 * 5 - 1);
  });

  it('a kurta is a body, two sleeves and the bare forearms that hide cloth behind them', () => {
    const m = garmentMesh(pose(), KURTA, OPT, null, 1 / 60, null);
    expect(names(m.pieces)).toEqual(['body:cloth', 'sleeve-l:cloth', 'arm-l:hidden', 'sleeve-r:cloth', 'arm-r:hidden']);
    for (const p of m.pieces) {
      expect(p.positions.length).toBe(p.rings * (SEGMENTS + 1) * 3);
      expect(p.positions.every(Number.isFinite)).toBe(true);
    }
  });

  it('keeps the same number of rings while the body moves, so the mesh never changes size', () => {
    const a = garmentMesh(pose(0), KURTA, OPT, null, 1 / 60, null).pieces.map((p) => p.rings);
    const b = garmentMesh(pose(70, 30), KURTA, OPT, null, 1 / 60, null).pieces.map((p) => p.rings);
    expect(b).toEqual(a);
  });

  it('turns with the body: narrow from the side, as wide from the back as from the front', () => {
    const body = (deg: number) => garmentMesh(pose(deg), KURTA, OPT, null, 1 / 60, null).pieces[0]!;
    const front = width(body(0));
    expect(width(body(90))).toBeLessThan(front * 0.8);
    expect(width(body(180))).toBeCloseTo(front, -1);
  });

  it('knows which way the chest faces, from the face', () => {
    expect(garmentMesh(pose(0), KURTA, OPT, null, 1 / 60, null).body.front.z).toBeLessThan(0); // towards the camera
    expect(garmentMesh(pose(180), KURTA, OPT, null, 1 / 60, null).body.front.z).toBeGreaterThan(0); // back turned
  });

  it('the hem swings behind a quick move and settles back', () => {
    const swing: SwingState = { key: '', at: [], speed: [] };
    const still = hemCentre(garmentMesh(pose(0, 0), KURTA, OPT, swing, 1 / 60, null).pieces[0]!);
    const moved = hemCentre(garmentMesh(pose(0, 40), KURTA, OPT, swing, 1 / 60, null).pieces[0]!);
    expect(moved - still).toBeLessThan(30); // trails behind the 40 px move
    let settled = moved;
    for (let i = 0; i < 180; i++) settled = hemCentre(garmentMesh(pose(0, 40), KURTA, OPT, swing, 1 / 60, null).pieces[0]!);
    expect(settled - still).toBeCloseTo(40, 0);
  });

  it('a still photo has no swing', () => {
    const a = hemCentre(garmentMesh(pose(0, 40), KURTA, OPT, null, 0, null).pieces[0]!);
    const b = hemCentre(garmentMesh(pose(0, 0), KURTA, OPT, null, 0, null).pieces[0]!);
    expect(a - b).toBeCloseTo(40, 0);
  });

  it('sleeveless dresses have no sleeves; trousers are a seat and two legs, arms hiding cloth', () => {
    const dress = garmentMesh(pose(), { shape: 'dress', sleeve: 'none', length: 'ankle', leg: 'straight' }, OPT, null, 1 / 60, null);
    expect(names(dress.pieces)).toEqual(['body:cloth', 'arm-l:hidden', 'arm-r:hidden']);
    const trousers = garmentMesh(pose(), { shape: 'trousers', sleeve: 'none', length: 'ankle', leg: 'wide' }, OPT, null, 1 / 60, null);
    expect(names(trousers.pieces)).toEqual(['seat:cloth', 'leg-l:cloth', 'leg-r:cloth', 'arm-l:hidden', 'arm-r:hidden']);
  });

  it('longer garments reach further down', () => {
    const bottom = (length: string) => {
      const p = garmentMesh(pose(), { ...KURTA, length }, OPT, null, 1 / 60, null).pieces[0]!;
      let y = -Infinity;
      for (let i = 1; i < p.positions.length; i += 3) y = Math.max(y, p.positions[i]!);
      return y;
    };
    expect(bottom('hip')).toBeLessThan(bottom('knee'));
    expect(bottom('knee')).toBeLessThan(bottom('ankle'));
  });

  it('ignores a noisy lean: the spine stays upright in depth, the turn comes from the shoulders looking narrower', () => {
    const j = pose(0);
    j[11]!.z += 120; j[12]!.z += 120; // the model thinks the shoulders are far behind the hips
    const s = steadyJoints(j, newMemory());
    const midZ = (s[11]!.z + s[12]!.z) / 2 - (s[23]!.z + s[24]!.z) / 2;
    expect(Math.abs(midZ)).toBeLessThan(1);
    // Turned 60°: the shoulders look half as wide, so they are set apart in depth to make up the full width.
    const mem = newMemory();
    steadyJoints(pose(0), mem); // learns the full width facing the camera
    const t = steadyJoints(pose(60), mem);
    const full = Math.hypot(t[11]!.x - t[12]!.x, t[11]!.y - t[12]!.y, t[11]!.z - t[12]!.z);
    expect(full).toBeCloseTo(0.36 * 380, -1);
  });

  it('maps the torso once round for a chest print', () => {
    const m = garmentMesh(pose(), { ...KURTA, shape: 'shirt', length: 'hip' }, { tilePx: 40, unwrap: true }, null, 1 / 60, null);
    const uv = m.pieces[0]!.uvs;
    expect(Math.max(...uv.filter((_, i) => i % 2 === 0))).toBeCloseTo(1);
    expect(Math.max(...uv.filter((_, i) => i % 2 === 1))).toBeCloseTo(1);
    expect(m.torso!.chestV).toBeGreaterThan(0);
  });
});
