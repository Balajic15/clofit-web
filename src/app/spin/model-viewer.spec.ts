import { describe, expect, it } from 'vitest';
import { coast, radiansPerPixel, type Spin } from './model-viewer';

describe('360° viewer movement', () => {
  it('a flick glides on, slows smoothly and stops by itself', () => {
    let s: Spin = { yaw: 0, speed: 6 };
    const speeds: number[] = [];
    for (let i = 0; i < 240 && s.speed; i++) {
      s = coast(s, 1 / 60);
      speeds.push(Math.abs(s.speed));
    }
    expect(s.speed).toBe(0); // stopped, no turning on its own
    for (let i = 1; i < speeds.length; i++) expect(speeds[i]!).toBeLessThanOrEqual(speeds[i - 1]!);
    expect(s.yaw).toBeGreaterThan(1.5); // went on turning for a while
    expect(s.yaw).toBeLessThan(6 / 3.5 + 0.01); // but not further than the flick allows
  });

  it('the glide does not depend on the frame rate', () => {
    let a: Spin = { yaw: 0, speed: 4 }, b: Spin = { yaw: 0, speed: 4 };
    for (let i = 0; i < 30; i++) a = coast(a, 1 / 30);
    for (let i = 0; i < 120; i++) b = coast(b, 1 / 120);
    expect(a.yaw).toBeCloseTo(b.yaw, 2);
  });

  it('dragging across about 1.2 screen widths turns the model all the way round', () => {
    expect(radiansPerPixel(400) * 480).toBeCloseTo(2 * Math.PI);
    expect(radiansPerPixel(50)).toBeCloseTo((2 * Math.PI) / 200); // tiny screens still turn sensibly
  });
});
