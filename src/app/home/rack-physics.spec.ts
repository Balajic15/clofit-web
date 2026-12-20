import { describe, expect, it } from 'vitest';
import { RackPhysics, signedWrap, wrap, type RackGarment } from './rack-physics';

const garments = (n: number): RackGarment[] => Array.from({ length: n }, (_, i) => ({ w: 100 + i, h: 200, hook: 50, slot: 80 }));
const run = (rack: RackPhysics, seconds: number) => {
  let moving = true;
  for (let t = 0; t < seconds && moving; t += 1 / 60) moving = rack.step(1 / 60);
  return moving;
};

describe('the home page rail', () => {
  it('wraps positions round the loop', () => {
    expect(wrap(-130, 1000, 120)).toBe(870);
    expect(wrap(1050, 1000, 120)).toBe(50);
    expect(signedWrap(950, 1000)).toBe(-50);
  });

  it('hangs each garment mid-slot, side by side', () => {
    const rack = new RackPhysics(garments(5), { stageW: 400, pxPerM: 200 });
    expect([0, 1, 2, 3, 4].map((i) => rack.x[i])).toEqual([40, 120, 200, 280, 360]);
    expect(rack.length).toBe(400);
  });

  it('glides on after a swipe, slows down and comes to rest', () => {
    const rack = new RackPhysics(garments(8), { stageW: 400, pxPerM: 200 });
    rack.fling(-1200);
    rack.step(1 / 60);
    const early = rack.scrollV;
    expect(run(rack, 6)).toBe(false);
    expect(rack.scrollV).toBe(0);
    expect(rack.scroll).toBeGreaterThan(250); // swiped left: the clothes moved left
    expect(Math.abs(early)).toBeGreaterThan(1000);
  });

  it('swings the clothes when the rail stops, then they hang still', () => {
    const rack = new RackPhysics(garments(8), { stageW: 400, pxPerM: 200 });
    rack.fling(-1500);
    let most = 0;
    for (let t = 0; t < 1; t += 1 / 60) {
      rack.step(1 / 60);
      most = Math.max(most, Math.abs(rack.theta[3]!));
    }
    expect(most).toBeGreaterThan(0.02);
    expect(run(rack, 15)).toBe(false);
    expect(rack.theta[3]).toBe(0);
  });

  it('a carried garment follows the pointer and the others make room', () => {
    const rack = new RackPhysics(garments(8), { stageW: 600, pxPerM: 200 });
    rack.pick(1, 120); // garment 1 hangs at 120
    for (const px of [150, 190, 230, 270, 300]) {
      rack.carry(px);
      rack.step(1 / 60);
    }
    expect(rack.screenX(1)).toBeCloseTo(300, 5);
    expect(rack.order.slice(0, 4)).toEqual([0, 2, 3, 1]); // carried past 2 and 3
    rack.drop(0);
    expect(run(rack, 10)).toBe(false);
    expect([0, 2, 3, 1].map((i) => rack.screenX(i))).toEqual([40, 120, 200, 280]);
  });

  it('carrying a garment past the loop’s seam leaves the others where they were', () => {
    const rack = new RackPhysics(garments(8), { stageW: 600, pxPerM: 200, reduced: true });
    rack.scroll = -200; // the seam (slot 0's left edge) is on screen at x 200
    const before = [2, 3, 4, 5, 6].map((i) => rack.screenX(i));
    rack.pick(0, 240);
    for (let px = 240; px >= 120; px -= 10) {
      rack.carry(px);
      rack.step(1 / 60);
    }
    expect(rack.order.indexOf(0)).not.toBe(0);
    rack.drop();
    run(rack, 10);
    expect([2, 3, 4, 5, 6].map((i) => rack.screenX(i))).toEqual(before);
    expect(signedWrap(rack.screenX(0) - rack.screenX(7), rack.length)).toBeCloseTo(-80, 5); // 0 now hangs just left of 7
  });

  it('wheel and trackpad movement eases in, and reduced motion never swings', () => {
    const rack = new RackPhysics(garments(8), { stageW: 400, pxPerM: 200, reduced: true });
    rack.nudge(120);
    rack.step(1 / 60);
    expect(rack.scroll).toBeGreaterThan(0);
    expect(rack.scroll).toBeLessThan(120);
    run(rack, 3);
    expect(rack.scroll).toBeCloseTo(120, 0);
    expect(Array.from(rack.theta).every((t) => t === 0)).toBe(true);
  });
});

describe('the rail’s order', () => {
  it('hangs shirts, then pants, gowns, tops, jeans and the rest, keeping the order within a group', async () => {
    const { sortByKind } = await import('./showcase-rack');
    const list = [
      { kind: 'top', n: 1 }, { kind: 'jeans', n: 2 }, { n: 3 }, { kind: 'shirt', n: 4 }, { kind: 'gown', n: 5 },
      { kind: 'pants', n: 6 }, { kind: 'shirt', n: 7 }, { kind: 'other', n: 8 },
    ];
    expect(sortByKind(list).map((g) => g.n)).toEqual([4, 7, 6, 5, 1, 2, 8, 3]);
  });
});
