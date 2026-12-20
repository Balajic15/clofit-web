import { describe, expect, it } from 'vitest';
import { frameTimes, runLimited, spinIndex, turnHint, viewFor } from './spin-plan';

describe('360° plan', () => {
  it('takes eight pictures spread through the turn, the first straight away', () => {
    const t = frameTimes();
    expect(t.length).toBe(8);
    expect(t[0]).toBe(200);
    expect(t.at(-1)!).toBeLessThan(8000);
    for (let i = 1; i < t.length; i++) expect(t[i]! - t[i - 1]!).toBe(950);
  });

  it('names the angle of each picture, for eight pictures or fewer', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => viewFor(i, 8))).toEqual(['front', 'front-left', 'left', 'back-left', 'back', 'back-right', 'right', 'front-right']);
    expect([0, 1, 2, 3].map((i) => viewFor(i, 4))).toEqual(['front', 'left', 'back', 'right']);
    expect(viewFor(0, 1)).toBe('front');
  });

  it('tells the person what to do as they turn', () => {
    expect(turnHint(0)).toMatch(/Start/);
    expect(turnHint(0.5)).toMatch(/Back/);
    expect(turnHint(0.95)).toMatch(/face the camera/);
  });

  it('spins one picture per 40 px of drag, round and round', () => {
    expect(spinIndex(0, 0, 8)).toBe(0);
    expect(spinIndex(0, -40, 8)).toBe(1);
    expect(spinIndex(0, 40, 8)).toBe(7);
    expect(spinIndex(3, -400, 8)).toBe(5);
    expect(spinIndex(0, 10, 0)).toBe(0);
  });

  it('runs a few at a time, keeps the order and keeps failures as errors', async () => {
    let running = 0, most = 0;
    const done: number[] = [];
    const jobs = [30, 10, 20, 5, 15].map((ms, i) => async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, ms));
      running--;
      if (i === 2) throw new Error('no');
      return i;
    });
    const out = await runLimited(jobs, 2, (i) => done.push(i));
    expect(most).toBe(2);
    expect(out.slice(0, 2)).toEqual([0, 1]);
    expect(out[2]).toBeInstanceOf(Error);
    expect(out.slice(3)).toEqual([3, 4]);
    expect(done.sort()).toEqual([0, 1, 2, 3, 4]);
  });
});
