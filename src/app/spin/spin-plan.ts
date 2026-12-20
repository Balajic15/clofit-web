/** The eight angles of one full turn, in the order a person turning on the spot shows them. */
export const VIEWS = ['front', 'front-left', 'left', 'back-left', 'back', 'back-right', 'right', 'front-right'] as const;
export type View = (typeof VIEWS)[number];

/** Pictures in one turn, and how long the turn takes. */
export const FRAMES = 8;
export const TURN_MS = 8000;

/** When each picture is taken during the turn: spread evenly, the first straight away. */
export function frameTimes(n = FRAMES, turnMs = TURN_MS): number[] {
  return Array.from({ length: n }, (_, k) => Math.round(200 + (k * (turnMs - 400)) / n));
}

/** Which angle picture i of n shows, for a person who turned once, evenly. */
export function viewFor(i: number, n: number): View {
  return VIEWS[Math.round((i * VIEWS.length) / n) % VIEWS.length]!;
}

/** What to say while the person turns, from how far through the turn they are (0 to 1). */
export function turnHint(t: number): string {
  if (t < 0.12) return 'Start turning slowly…';
  if (t < 0.4) return 'Keep turning…';
  if (t < 0.6) return 'Back to the camera — keep going…';
  if (t < 0.9) return 'Nearly round…';
  return 'And face the camera.';
}

/** The picture to show after dragging `dx` pixels from picture `start`: about one picture per 40 px. */
export function spinIndex(start: number, dx: number, n: number, pxPerStep = 40): number {
  if (n <= 0) return 0;
  const i = start - Math.round(dx / pxPerStep);
  return ((i % n) + n) % n;
}

/** Runs `jobs` with at most `limit` at once; results in the jobs' order, failures as errors. */
export async function runLimited<T>(jobs: (() => Promise<T>)[], limit: number, onDone?: (i: number, r: T | Error) => void): Promise<(T | Error)[]> {
  const out: (T | Error)[] = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      try {
        out[i] = await jobs[i]!();
      } catch (e) {
        out[i] = e instanceof Error ? e : new Error(String(e));
      }
      onDone?.(i, out[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
  return out;
}
