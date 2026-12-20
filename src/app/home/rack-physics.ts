/**
 * The motion of clothes on the home page rail, kept free of the page so it can be tested.
 *
 * Everything is in pixels along the rail. Each garment hangs from its hook at `x`; the rail loops,
 * so positions repeat every `length` pixels and the screen shows them wrapped into view. Garments
 * spring towards their slot, swing like a pendulum when their hook speeds up or slows down, and the
 * rail itself glides on after a swipe and slows with friction.
 */

export interface RackGarment {
  /** Shown width and height, in px. */
  w: number;
  h: number;
  /** Where the hook sits across the garment, in px from its left edge. */
  hook: number;
  /** Room it takes on the rail, in px. */
  slot: number;
}

export interface RackOptions {
  /** Width of the visible stage, in px. */
  stageW: number;
  /** Pixels per metre, for the pendulum's gravity. */
  pxPerM: number;
  /** Prefers reduced motion: no swinging, quicker settling. */
  reduced?: boolean;
}

const SPRING = 190; // how firmly a garment is pulled to its slot
const SPRING_DAMP = 24;
const FRICTION = 3.4; // how quickly a swiped rail slows down (per second)
const SWING_DAMP = 2.1;
const SWING_MAX = 0.32; // radians
const EDGE = 56; // px from the stage edge where a carried garment scrolls the rail
const EDGE_SPEED = 460; // px/s

export class RackPhysics {
  readonly n: number;
  /** Garment index in each slot, left to right. */
  order: number[];
  /** Hook position of each garment along the rail. */
  readonly x: Float64Array;
  readonly v: Float64Array;
  /** Swing angle (radians) and its speed. */
  readonly theta: Float64Array;
  readonly omega: Float64Array;
  private readonly lastU: Float64Array;
  private readonly accel: Float64Array;
  private targets: Float64Array;
  /** Moves every slot together; changed when a swap crosses the loop's seam so nothing jumps. */
  private origin = 0;

  scroll = 0;
  scrollV = 0;
  /** Wheel and trackpad movement still to apply, eased in over a few frames. */
  wheel = 0;
  /** The garment being carried, or -1. */
  dragging = -1;
  private pointerX = 0;
  private grab = 0;
  private lastScroll = 0;

  constructor(
    readonly garments: RackGarment[],
    private opts: RackOptions,
  ) {
    this.n = garments.length;
    this.order = garments.map((_, i) => i);
    this.x = new Float64Array(this.n);
    this.v = new Float64Array(this.n);
    this.theta = new Float64Array(this.n);
    this.omega = new Float64Array(this.n);
    this.lastU = new Float64Array(this.n);
    this.accel = new Float64Array(this.n);
    this.targets = new Float64Array(this.n);
    this.layout();
    this.x.set(this.targets);
  }

  /** Length of one turn of the loop. */
  get length(): number {
    let l = 0;
    for (const g of this.garments) l += g.slot;
    return l;
  }

  /** How far left of the stage a garment may sit before it comes back round on the right. */
  get pad(): number {
    let w = 0;
    for (const g of this.garments) w = Math.max(w, g.w);
    return w;
  }

  setStage(stageW: number, pxPerM: number): void {
    this.opts = { ...this.opts, stageW, pxPerM };
  }

  /** Where a garment's hook is on screen, wrapped into [-pad, length - pad). */
  screenX(i: number): number {
    return wrap(this.x[i]! - this.scroll, this.length, this.pad);
  }

  /** The slot a garment is heading for, as the copy nearest to where it hangs now. */
  target(i: number): number {
    const t = this.targets[i]!;
    const l = this.length;
    return t + l * Math.round((this.x[i]! - t) / l);
  }

  /** Picks up garment `i` under a pointer at stage x `px`. */
  pick(i: number, px: number): void {
    const sx = this.screenX(i);
    this.x[i] = sx + this.scroll;
    this.grab = px - sx;
    this.pointerX = px;
    this.dragging = i;
    this.scrollV = 0;
    this.wheel = 0;
  }

  /** The pointer carrying a garment moved to stage x `px`. */
  carry(px: number): void {
    this.pointerX = px;
  }

  /** Lets go of the carried garment; it glides on at `velocity` px/s and settles in its slot. */
  drop(velocity = 0): void {
    if (this.dragging < 0) return;
    this.v[this.dragging] = clamp(velocity, -2500, 2500);
    this.dragging = -1;
  }

  /** Swiping the rail by `dx` px (positive moves the clothes right). */
  swipe(dx: number): void {
    this.scroll -= dx;
    this.scrollV = 0;
    this.wheel = 0;
  }

  /** Lets the rail glide on after a swipe; `velocity` is the finger's, in px/s. */
  fling(velocity: number): void {
    this.scrollV = -clamp(velocity, -4000, 4000);
  }

  /** Wheel or trackpad: positive `dx` moves the clothes left, showing more from the right. */
  nudge(dx: number): void {
    this.wheel += dx;
    this.scrollV = 0;
  }

  /** Advances by `dt` seconds. Returns false once everything has come to rest. */
  step(dt: number): boolean {
    const reduced = !!this.opts.reduced;
    let moving = false;

    // The rail: wheel input eases in, a swipe glides on and slows down.
    if (Math.abs(this.wheel) > 0.3) {
      const d = this.wheel * Math.min(1, dt * 16);
      this.scroll += d;
      this.wheel -= d;
      moving = true;
    } else this.wheel = 0;
    if (Math.abs(this.scrollV) > 4) {
      this.scroll += this.scrollV * dt;
      this.scrollV *= Math.exp(-(reduced ? FRICTION * 2.5 : FRICTION) * dt);
      moving = true;
    } else this.scrollV = 0;

    // A carried garment follows the pointer, and near an edge the rail moves under it.
    const d = this.dragging;
    if (d >= 0) {
      const { stageW } = this.opts;
      if (this.pointerX < EDGE) this.scroll -= EDGE_SPEED * (1 - this.pointerX / EDGE) * dt;
      else if (this.pointerX > stageW - EDGE) this.scroll += EDGE_SPEED * (1 - (stageW - this.pointerX) / EDGE) * dt;
      const next = this.pointerX - this.grab + this.scroll;
      this.v[d] = dt > 0 ? (next - this.x[d]!) / dt : 0;
      this.x[d] = next;
      this.reorder();
      moving = true;
    }

    const scrollSpeed = dt > 0 ? (this.scroll - this.lastScroll) / dt : 0;
    this.lastScroll = this.scroll;
    const k = reduced ? SPRING * 1.6 : SPRING;
    const c = reduced ? 2 * Math.sqrt(k) : SPRING_DAMP;
    const g = 9.81 * this.opts.pxPerM;

    for (let i = 0; i < this.n; i++) {
      if (i !== d) {
        const off = this.target(i) - this.x[i]!;
        if (Math.abs(off) < 0.25 && Math.abs(this.v[i]!) < 2) {
          this.x[i] = this.target(i);
          this.v[i] = 0;
        } else {
          this.v[i] = this.v[i]! + (k * off - c * this.v[i]!) * dt;
          this.x[i] = this.x[i]! + this.v[i]! * dt;
          moving = true;
        }
      }
      if (reduced) {
        this.theta[i] = 0;
        this.omega[i] = 0;
        continue;
      }
      // The hook's speed on screen; its change swings the garment like a pendulum.
      const u = this.v[i]! - scrollSpeed;
      const raw = dt > 0 ? (u - this.lastU[i]!) / dt : 0;
      this.lastU[i] = u;
      this.accel[i] = this.accel[i]! + (clamp(raw, -9000, 9000) - this.accel[i]!) * Math.min(1, dt * 18);
      const len = Math.max(40, this.garments[i]!.h * 0.45);
      const th = this.theta[i]!;
      const alpha = -(g / len) * Math.sin(th) - SWING_DAMP * this.omega[i]! - (this.accel[i]! / len) * Math.cos(th);
      this.omega[i] = this.omega[i]! + alpha * dt;
      this.theta[i] = clamp(th + this.omega[i]! * dt, -SWING_MAX, SWING_MAX);
      if (Math.abs(this.theta[i]!) > 0.0015 || Math.abs(this.omega[i]!) > 0.01 || Math.abs(this.accel[i]!) > 5) moving = true;
      else {
        this.theta[i] = 0;
        this.omega[i] = 0;
        this.accel[i] = 0;
      }
    }
    return moving;
  }

  /** Slots from left to right, starting at `origin`; each garment's hook sits mid-slot. */
  private layout(): void {
    let at = this.origin;
    for (const i of this.order) {
      const s = this.garments[i]!.slot;
      this.targets[i] = at + s / 2;
      at += s;
    }
  }

  /** While a garment is carried past a neighbour's middle, the two swap places. */
  private reorder(): void {
    const d = this.dragging;
    if (d < 0 || this.n < 3) return;
    const l = this.length;
    for (let guard = 0; guard < this.n; guard++) {
      const at = this.order.indexOf(d);
      const left = (at - 1 + this.n) % this.n;
      const right = (at + 1) % this.n;
      if (signedWrap(this.x[d]! - this.target(this.order[left]!), l) < 0) this.swap(at, left, this.order[right]!);
      else if (signedWrap(this.x[d]! - this.target(this.order[right]!), l) > 0) this.swap(at, right, this.order[left]!);
      else return;
    }
  }

  /** Swaps two slots, keeping `anchor` (a garment not involved) and so all the others where they are. */
  private swap(a: number, b: number, anchor: number): void {
    const before = this.targets[anchor]!;
    [this.order[a], this.order[b]] = [this.order[b]!, this.order[a]!];
    this.layout();
    this.origin += before - this.targets[anchor]!;
    this.layout();
  }
}

/** Wraps `v` into [-pad, length - pad). */
export function wrap(v: number, length: number, pad: number): number {
  return ((((v + pad) % length) + length) % length) - pad;
}

/** The shortest signed distance on a loop of `length`. */
export function signedWrap(d: number, length: number): number {
  return d - length * Math.round(d / length);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
