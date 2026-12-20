import { describe, expect, it } from 'vitest';
import { PHOTO_PROBLEMS, judgePose, type Point } from './pose';

/** A person standing straight, arms down, filling the photo from head (y .08) to feet (y .92). */
function standing(): Point[] {
  const p: Point[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
  const set = (i: number, x: number, y: number) => (p[i] = { x, y, visibility: 0.95 });
  set(0, 0.5, 0.1); // nose
  set(7, 0.53, 0.1); set(8, 0.47, 0.1); // ears
  set(11, 0.6, 0.22); set(12, 0.4, 0.22); // shoulders
  set(13, 0.63, 0.36); set(14, 0.37, 0.36); // elbows
  set(15, 0.64, 0.5); set(16, 0.36, 0.5); // wrists, by the sides
  set(23, 0.56, 0.52); set(24, 0.44, 0.52); // hips
  set(25, 0.56, 0.72); set(26, 0.44, 0.72); // knees
  set(27, 0.56, 0.9); set(28, 0.44, 0.9); // ankles
  return p;
}

describe('the photo check', () => {
  it('accepts a whole person standing, head to feet, arms down', () => {
    expect(judgePose(standing())).toBeNull();
  });

  it('refuses a photo with nobody in it', () => {
    expect(judgePose(undefined)).toBe(PHOTO_PROBLEMS.none);
  });

  it('refuses a photo without the feet', () => {
    const p = standing();
    p[27] = { x: 0.56, y: 1.08, visibility: 0.2 };
    p[28] = { x: 0.44, y: 1.08, visibility: 0.2 };
    expect(judgePose(p)).toBe(PHOTO_PROBLEMS.feet);
  });

  it('refuses a photo cut off at the knees or without the head', () => {
    const knees = standing();
    knees[25] = { ...knees[25]!, visibility: 0.1 };
    expect(judgePose(knees)).toBe(PHOTO_PROBLEMS.body);
    const head = standing();
    for (const i of [0, 7, 8]) head[i] = { x: 0.5, y: -0.05, visibility: 0.1 };
    expect(judgePose(head)).toBe(PHOTO_PROBLEMS.head);
  });

  it('refuses a selfie: a hand held up at the face, as when holding the phone (also in a mirror)', () => {
    const p = standing();
    p[16] = { x: 0.47, y: 0.13, visibility: 0.9 };
    expect(judgePose(p)).toBe(PHOTO_PROBLEMS.selfie);
  });

  it('a hand on the hip is fine', () => {
    const hip = standing();
    hip[15] = { x: 0.62, y: 0.52, visibility: 0.9 };
    expect(judgePose(hip)).toBeNull();
  });
});
