import { describe, expect, it } from 'vitest';
import { LM, bodyStatus, garmentParts, neededLandmarks, signedArea, soften, tube, type GarmentLook, type Landmark, type Pt } from './garment-shape';

/** A person standing straight in the middle of a 1000 × 2000 picture (0–1 coordinates). */
function standing(overrides: Partial<Record<number, Partial<Landmark>>> = {}): Landmark[] {
  const pose: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.1, visibility: 0.99 }));
  const set = (i: number, x: number, y: number) => (pose[i] = { x, y, visibility: 0.99 });
  set(LM.nose, 0.5, 0.1);
  set(LM.lShoulder, 0.6, 0.22);
  set(LM.rShoulder, 0.4, 0.22);
  set(LM.lElbow, 0.64, 0.36);
  set(LM.rElbow, 0.36, 0.36);
  set(LM.lWrist, 0.65, 0.48);
  set(LM.rWrist, 0.35, 0.48);
  set(LM.lHip, 0.56, 0.5);
  set(LM.rHip, 0.44, 0.5);
  set(LM.lKnee, 0.56, 0.7);
  set(LM.rKnee, 0.44, 0.7);
  set(LM.lAnkle, 0.56, 0.9);
  set(LM.rAnkle, 0.44, 0.9);
  for (const [i, o] of Object.entries(overrides)) pose[+i] = { ...pose[+i]!, ...o };
  return pose;
}

const look = (o: Partial<GarmentLook>): GarmentLook => ({ shape: 'shirt', sleeve: 'full', length: 'hip', leg: 'straight', ...o });
const maxY = (poly: Pt[]) => Math.max(...poly.map((p) => p.y));
const W = 1000, H = 2000;

describe('garment shapes', () => {
  it('a full-sleeve shirt is a body and two sleeves, with a front opening', () => {
    const parts = garmentParts(standing(), W, H, look({}));
    expect(parts.polygons).toHaveLength(3);
    expect(parts.placket).not.toBeNull();
    // Full sleeves reach almost to the wrists.
    expect(maxY(parts.polygons[1]!)).toBeGreaterThan(0.46 * H);
  });

  it('short sleeves end above the elbow, elbow sleeves at it', () => {
    const short = garmentParts(standing(), W, H, look({ sleeve: 'short' }));
    const elbow = garmentParts(standing(), W, H, look({ sleeve: 'elbow' }));
    expect(maxY(short.polygons[1]!)).toBeLessThan(0.36 * H);
    expect(maxY(elbow.polygons[1]!)).toBeGreaterThan(0.34 * H);
    expect(maxY(elbow.polygons[1]!)).toBeLessThan(0.42 * H);
  });

  it('a sleeveless dress has no sleeves and no front opening', () => {
    const parts = garmentParts(standing(), W, H, look({ shape: 'dress', sleeve: 'none', length: 'knee' }));
    expect(parts.polygons).toHaveLength(1);
    expect(parts.placket).toBeNull();
  });

  it('the hem follows the length: hip, then knee, then ankle', () => {
    const hip = maxY(garmentParts(standing(), W, H, look({ shape: 'kurta', length: 'hip' })).polygons[0]!);
    const knee = maxY(garmentParts(standing(), W, H, look({ shape: 'kurta', length: 'knee' })).polygons[0]!);
    const ankle = maxY(garmentParts(standing(), W, H, look({ shape: 'dress', sleeve: 'none', length: 'ankle' })).polygons[0]!);
    expect(hip).toBeGreaterThan(0.5 * H);
    expect(hip).toBeLessThan(0.62 * H);
    expect(knee).toBeGreaterThan(0.7 * H);
    expect(knee).toBeLessThan(0.8 * H);
    expect(ankle).toBeGreaterThan(0.9 * H);
  });

  it('a waist-length top stops above the hips', () => {
    const parts = garmentParts(standing(), W, H, look({ length: 'waist' }));
    expect(maxY(parts.polygons[0]!)).toBeLessThan(0.5 * H);
  });

  it('trousers are two legs down to the ankles and a waist piece; wide legs are wider at the bottom', () => {
    const straight = garmentParts(standing(), W, H, look({ shape: 'trousers', sleeve: 'none', length: 'ankle' }));
    const wide = garmentParts(standing(), W, H, look({ shape: 'trousers', sleeve: 'none', length: 'ankle', leg: 'wide' }));
    expect(straight.polygons).toHaveLength(3);
    // Legs first, then the waist piece on top.
    expect(maxY(straight.polygons[0]!)).toBeGreaterThan(0.9 * H);
    expect(maxY(straight.polygons[2]!)).toBeLessThan(0.62 * H);
    const bottomWidth = (poly: Pt[]) => {
      const low = [...poly].sort((a, b) => b.y - a.y).slice(0, 2);
      return Math.abs(low[0]!.x - low[1]!.x);
    };
    expect(bottomWidth(wide.polygons[0]!)).toBeGreaterThan(bottomWidth(straight.polygons[0]!) * 1.5);
  });

  it('turns every piece the same way, so overlapping pieces never cancel into holes', () => {
    for (const l of [look({}), look({ shape: 'kurta', sleeve: 'elbow', length: 'knee' }), look({ shape: 'trousers', sleeve: 'none', length: 'ankle', leg: 'wide' })]) {
      for (const mirrored of [false, true]) {
        const pose = mirrored ? standing().map((p) => ({ ...p, x: 1 - p.x })) : standing();
        for (const poly of garmentParts(pose, W, H, l).polygons) expect(signedArea(poly)).toBeGreaterThan(0);
      }
    }
  });

  it('measures the body for real-size prints and turns with the shoulders', () => {
    const level = garmentParts(standing(), W, H, look({}));
    // Shoulders 200 px apart ≈ 36 cm.
    expect(level.pxPerCm).toBeCloseTo(200 / 36, 5);
    expect(level.angle).toBeCloseTo(0, 5);
    const tilted = garmentParts(standing({ [LM.lShoulder]: { y: 0.27 } }), W, H, look({}));
    expect(tilted.angle).toBeGreaterThan(0.2);
  });

  it('gives the same outline whichever way round the shoulders are (mirrored camera)', () => {
    const mirrored = standing().map((p) => ({ ...p, x: 1 - p.x }));
    const a = garmentParts(standing(), W, H, look({}));
    const b = garmentParts(mirrored, W, H, look({}));
    expect(b.angle).toBeCloseTo(a.angle, 5);
    expect(maxY(b.polygons[0]!)).toBeCloseTo(maxY(a.polygons[0]!), 5);
  });
});

describe('body status', () => {
  it('none without a person', () => {
    expect(bodyStatus(null, look({}))).toBe('none');
    expect(bodyStatus([], look({}))).toBe('none');
  });

  it('full when everything the garment needs is visible', () => {
    expect(bodyStatus(standing(), look({ shape: 'dress', sleeve: 'none', length: 'ankle' }))).toBe('full');
  });

  it('partial when the feet are cut off for an ankle-length garment, but fine for a shirt', () => {
    const cut = standing({ [LM.lAnkle]: { y: 1.2 }, [LM.rAnkle]: { y: 1.2 } });
    expect(bodyStatus(cut, look({ shape: 'trousers', sleeve: 'none', length: 'ankle' }))).toBe('partial');
    expect(bodyStatus(cut, look({ shape: 'shirt' }))).toBe('full');
  });

  it('partial when a needed joint is hidden', () => {
    const hidden = standing({ [LM.lWrist]: { visibility: 0.1 } });
    expect(bodyStatus(hidden, look({ sleeve: 'full' }))).toBe('partial');
    expect(bodyStatus(hidden, look({ sleeve: 'short' }))).toBe('full');
  });

  it('needs knees for knee length and ankles for trousers', () => {
    expect(neededLandmarks(look({ shape: 'kurta', length: 'knee' }))).toContain(LM.lKnee);
    expect(neededLandmarks(look({ shape: 'trousers', sleeve: 'none', length: 'ankle' }))).toContain(LM.rAnkle);
    expect(neededLandmarks(null)).toEqual([LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip]);
  });
});

describe('outline helpers', () => {
  it('soften doubles the corners and stays inside the original box', () => {
    const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    const s = soften(square);
    expect(s).toHaveLength(8);
    expect(s.every((p) => p.x >= 0 && p.x <= 10 && p.y >= 0 && p.y <= 10)).toBe(true);
  });

  it('tube has the asked width at each end', () => {
    const t = tube([{ x: 0, y: 0 }, { x: 0, y: 100 }], [20, 10]);
    expect(t).toHaveLength(4);
    expect(Math.abs(t[0]!.x - t[3]!.x)).toBeCloseTo(20, 5);
    expect(Math.abs(t[1]!.x - t[2]!.x)).toBeCloseTo(10, 5);
  });
});
