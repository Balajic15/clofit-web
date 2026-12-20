import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnDestroy,
  afterNextRender,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { RackPhysics, type RackGarment } from './rack-physics';
import { loadRack, type ShowcaseGarment } from './rack-data';

interface Hung extends ShowcaseGarment {
  w: number;
  h: number;
  hookPx: number;
}

const RAIL_Y = 24; // middle of the rail, from the top of the stage
const HOOK_H = 18; // from the rail down to the top of the hanger
const START_X = 10;
const FIT_CM = 105; // a garment this long fills the stage's height
const HOLD_MS = 170; // on a touch screen, how long to hold a garment before it lifts off
const MASK_W = 24;
const MASK_H = 36;

/**
 * The home page's clothes rail: real garments on hangers along a steel rail that loops round.
 * Swipe it, scroll it sideways with a trackpad or shift + wheel, or pick up a garment and move it
 * along the rail: the others slide aside to make room and everything swings a little. On a phone a
 * garment lifts off after a short hold, so a quick swipe still moves the whole rail and an up/down
 * swipe still scrolls the page. Tapping a garment (or choosing it from the keyboard) emits `pick`, to
 * try it on. Images load as they come near the screen.
 */
@Component({
  selector: 'app-showcase-rack',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stage" #stage>
      <div class="rail"></div>
      @for (g of hung(); track $index) {
        <div class="g" [style.width.px]="g.w" [style.height.px]="g.h" [style.transform-origin]="g.hookPx + 'px -' + hookH + 'px'">
          <svg class="hook" [style.left.px]="g.hookPx - 11" width="22" [attr.height]="hookH + 12" [attr.viewBox]="'0 0 22 ' + (hookH + 12)" aria-hidden="true">
            <!-- The stem rises into the rail and the curl shows above it; the rail hides where it goes behind. -->
            <path [attr.d]="'M11 ' + (hookH + 12) + ' L11 12 C11 1.5 18.5 1.5 18.5 11'" />
          </svg>
          <img alt="" draggable="false" decoding="async" [attr.width]="g.width" [attr.height]="g.height" />
        </div>
      }
      @if (garments().length) { <p class="hint" aria-hidden="true">Tap any piece to try it on</p> }
    </div>
    <!-- The same choice for keyboards and screen readers; a button shows when it has focus. -->
    <ul class="keys" aria-label="Clothes on the rail">
      @for (g of garments(); track g.src) {
        <li><button type="button" (click)="pick.emit(g)">Try on the {{ g.alt.toLowerCase() }}</button></li>
      }
    </ul>
  `,
  styles: `
    :host { display: block; position: relative; }
    .hint {
      position: absolute; left: 12px; bottom: 8px; z-index: 1001; pointer-events: none; margin: 0;
      padding: 4px 10px; border-radius: 999px; background: rgba(255, 243, 214, .88); color: var(--navy);
      font-size: 13px; font-weight: 700; line-height: 1.3;
    }
    .keys { list-style: none; margin: 0; padding: 0; }
    .keys button {
      position: absolute; left: 12px; bottom: 8px; z-index: 1002; width: 1px; height: 1px; overflow: hidden;
      clip: rect(0 0 0 0); white-space: nowrap; border: 0; padding: 0;
    }
    .keys button:focus-visible {
      width: auto; height: auto; clip: auto; padding: 8px 14px; border-radius: 999px;
      background: var(--navy); color: #fff; font-size: 15px; font-weight: 700; outline: 3px solid #fff;
    }
    .stage {
      position: relative; height: clamp(210px, 34svh, 340px); overflow: hidden;
      touch-action: pan-y; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      cursor: grab; contain: layout paint;
    }
    .stage.carrying { cursor: grabbing; }
    .rail {
      position: absolute; left: 0; right: 0; top: ${RAIL_Y - 5}px; height: 10px; border-radius: 5px; z-index: 1000; pointer-events: none;
      background: linear-gradient(#f7fafc 0%, #c6cfd6 30%, #8996a1 62%, #59646e 100%);
      box-shadow: 0 4px 6px rgba(80, 40, 0, .22);
    }
    .g { position: absolute; left: 0; top: ${RAIL_Y + HOOK_H}px; will-change: transform; pointer-events: none; }
    .hook { position: absolute; top: -${HOOK_H + 12}px; overflow: visible; }
    .hook path { fill: none; stroke: #4f5a63; stroke-width: 2.1; stroke-linecap: round; }
    img {
      display: block; width: 100%; height: 100%; object-fit: contain;
      filter: drop-shadow(0 10px 10px rgba(90, 45, 0, .25));
      opacity: 0; transition: opacity .35s ease, transform .2s ease;
      -webkit-user-drag: none;
    }
    img.in { opacity: 1; }
    .g.lifted img { transform: translateY(-4px) scale(1.04); filter: drop-shadow(0 18px 16px rgba(90, 45, 0, .32)); }
    @media (prefers-reduced-motion: reduce) { img { transition: none; } }
  `,
})
export class ShowcaseRack implements OnDestroy {
  readonly hookH = HOOK_H;
  readonly hung = signal<Hung[]>([]);
  /** Each garment once, in the rail's order. */
  readonly garments = signal<ShowcaseGarment[]>([]);
  /** A garment was tapped: try it on. */
  readonly pick = output<ShowcaseGarment>();
  private readonly stageRef = viewChild.required<ElementRef<HTMLDivElement>>('stage');
  private readonly injector = inject(Injector);

  private rack?: RackPhysics;
  private els: HTMLDivElement[] = [];
  private imgs: HTMLImageElement[] = [];
  private masks: (Uint8Array | null)[] = [];
  private stageW = 0;
  private stageH = 0;
  private frame = 0;
  private lastT = 0;
  private zs: number[] = [];
  private cleanup: (() => void)[] = [];
  private reduced = false;

  // The gesture in progress.
  private mode: 'idle' | 'pending' | 'swipe' | 'carry' = 'idle';
  private pointerId = -1;
  private startX = 0;
  private startY = 0;
  private startT = 0;
  private lastX = 0;
  private lastY = 0;
  private candidate = -1;
  private holdTimer = 0;
  private samples: { t: number; x: number }[] = [];

  constructor() {
    afterNextRender(() => void this.load());
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.holdTimer);
    for (const off of this.cleanup) off();
  }

  private async load(): Promise<void> {
    const list = await loadRack();
    if (!list.length) return; // no clothes on the rail; the rail itself still shows
    this.garments.set(list);
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stage = this.stageRef().nativeElement;
    this.measure(stage);
    const sized = this.size(list);
    // Enough clothes to go round the loop without one being seen twice at once.
    const loop = sized.reduce((s, g) => s + slotOf(g), 0);
    const need = Math.max(this.stageW, 480) * 2 + 3 * Math.max(...sized.map((g) => g.w));
    const copies = Math.max(1, Math.ceil(need / loop));
    this.hung.set(Array.from({ length: copies }, () => sized).flat());
    afterNextRender(() => this.start(stage), { injector: this.injector });
  }

  private measure(stage: HTMLElement): void {
    this.stageW = stage.clientWidth;
    this.stageH = stage.clientHeight;
  }

  /**
   * Sizes each garment from its real length, so trousers hang longer than a shirt. The scale fits a
   * knee-length garment to the stage; anything longer, like a gown, just reaches the bottom.
   */
  private size(list: ShowcaseGarment[]): Hung[] {
    const room = this.stageH - (RAIL_Y + HOOK_H) - 14;
    const perCm = room / Math.min(FIT_CM, Math.max(...list.map((g) => g.lengthCm)));
    return list.map((g) => {
      const h = Math.round(Math.min(room, g.lengthCm * perCm));
      const w = Math.round((h * g.width) / g.height);
      return { ...g, w, h, hookPx: Math.round(g.hook * w) };
    });
  }

  /** The rail's scale; gowns shortened to fit the stage don't count. */
  private pxPerM(): number {
    const list = this.hung();
    return list.length ? Math.max(...list.map((g) => g.h / g.lengthCm)) * 100 : 200;
  }

  private start(stage: HTMLDivElement): void {
    const list = this.hung();
    this.els = Array.from(stage.querySelectorAll<HTMLDivElement>('.g'));
    this.imgs = this.els.map((el) => el.querySelector('img')!);
    this.masks = list.map(() => null);
    this.zs = list.map(() => -1);
    this.rack = new RackPhysics(this.garmentsFor(list), { stageW: this.stageW, pxPerM: this.pxPerM(), reduced: this.reduced });

    // One entrance: the rail glides in from the right and the clothes swing as it stops.
    // The first garment starts fully in view, a gap in from the left.
    this.rack.scroll = -START_X;
    if (!this.reduced) {
      const distance = this.stageW * 0.7;
      this.rack.scroll -= distance;
      this.rack.scrollV = distance * 3.4; // glides exactly `distance` with the rail's friction
    }

    const on = <K extends keyof HTMLElementEventMap>(
      el: HTMLElement | Window,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      el.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => el.removeEventListener(type, fn as EventListener, opts));
    };
    on(stage, 'pointerdown', (e) => this.down(e));
    on(stage, 'pointermove', (e) => this.move(e));
    on(stage, 'pointerup', (e) => this.up(e));
    on(stage, 'pointercancel', (e) => this.up(e, true));
    on(stage, 'lostpointercapture', (e) => this.up(e, true));
    // Once a garment or the rail is being moved, the page mustn't scroll under the finger.
    on(stage, 'touchmove', (e) => this.mode !== 'idle' && this.mode !== 'pending' && e.cancelable && e.preventDefault(), { passive: false });
    on(stage, 'wheel', (e) => this.wheel(e), { passive: false });
    on(stage, 'dragstart', (e) => e.preventDefault());

    const ro = new ResizeObserver(() => this.resize(stage));
    ro.observe(stage);
    this.cleanup.push(() => ro.disconnect());
    this.wake();
  }

  private garmentsFor(list: Hung[]): RackGarment[] {
    return list.map((g) => ({ w: g.w, h: g.h, hook: g.hookPx, slot: slotOf(g) }));
  }

  private resize(stage: HTMLDivElement): void {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!this.rack || (w === this.stageW && h === this.stageH)) return;
    this.stageW = w;
    if (h !== this.stageH) {
      // Taller or shorter stage: resize the clothes and start the rail again at the same place.
      this.stageH = h;
      const scroll = this.rack.scroll;
      const sized = this.size(this.hung());
      this.hung.set(sized);
      afterNextRender(
        () => {
          this.rack = new RackPhysics(this.garmentsFor(sized), { stageW: w, pxPerM: this.pxPerM(), reduced: this.reduced });
          this.rack.scroll = scroll;
          this.wake();
        },
        { injector: this.injector },
      );
      return;
    }
    this.rack.setStage(w, this.pxPerM());
    this.wake();
  }

  // ---- Drawing -------------------------------------------------------------------------------

  private wake(): void {
    if (this.frame) return;
    this.lastT = performance.now();
    this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  private tick(t: number): void {
    this.frame = 0;
    const rack = this.rack;
    if (!rack) return;
    const dt = Math.min(0.034, Math.max(0, (t - this.lastT) / 1000));
    this.lastT = t;
    const moving = rack.step(dt);
    this.draw();
    if (moving || this.mode !== 'idle') this.frame = requestAnimationFrame((n) => this.tick(n));
  }

  private draw(): void {
    const rack = this.rack!;
    const list = this.hung();
    const mid = this.stageW / 2;
    const near = Math.max(90, this.stageW * 0.25); // start loading a little before it shows
    for (let i = 0; i < this.els.length; i++) {
      const g = list[i]!;
      const sx = rack.screenX(i);
      // A touch of depth: clothes further from the middle sit a little further back.
      const off = Math.min(1, Math.abs(sx - mid) / (mid + 1));
      const scale = 1 - 0.06 * off * off;
      this.els[i]!.style.transform = `translate3d(${(sx - g.hookPx).toFixed(2)}px,0,0) rotate(${rack.theta[i]!.toFixed(4)}rad) scale(${scale.toFixed(4)})`;
      const z = i === rack.dragging ? 999 : 500 - Math.round(off * 400);
      if (z !== this.zs[i]) {
        this.zs[i] = z;
        this.els[i]!.style.zIndex = String(z);
      }
      // Load an image as its garment comes within reach of the screen.
      const img = this.imgs[i]!;
      if (!img.getAttribute('src') && sx > -near && sx < this.stageW + near) this.loadImage(i, g);
    }
  }

  private loadImage(i: number, g: Hung): void {
    const img = this.imgs[i]!;
    img.onload = () => {
      img.classList.add('in');
      this.masks[i] = maskOf(img);
    };
    img.src = g.src;
  }

  // ---- Gestures ------------------------------------------------------------------------------

  private local(e: PointerEvent): { x: number; y: number } {
    const r = this.stageRef().nativeElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private down(e: PointerEvent): void {
    if (!this.rack || this.mode !== 'idle' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = this.local(e);
    this.pointerId = e.pointerId;
    this.startX = this.lastX = p.x;
    this.startY = this.lastY = p.y;
    this.startT = e.timeStamp;
    this.samples = [{ t: e.timeStamp, x: p.x }];
    this.rack.scrollV = 0;
    this.rack.wheel = 0;
    this.candidate = this.hit(p.x, p.y);
    this.mode = 'pending';
    if (e.pointerType === 'mouse') {
      e.preventDefault(); // no text selection while dragging
      this.stageRef().nativeElement.setPointerCapture(e.pointerId);
    } else if (this.candidate >= 0) {
      this.holdTimer = window.setTimeout(() => this.mode === 'pending' && this.lift(this.lastX), HOLD_MS);
    }
    this.wake();
  }

  private move(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId || !this.rack) return;
    const p = this.local(e);
    this.samples.push({ t: e.timeStamp, x: p.x });
    while (this.samples.length > 2 && e.timeStamp - this.samples[0]!.t > 100) this.samples.shift();
    const dx = p.x - this.startX;
    const dy = p.y - this.startY;
    if (this.mode === 'pending') {
      if (e.pointerType === 'mouse') {
        if (Math.hypot(dx, dy) > 3) {
          if (this.candidate >= 0) this.lift(p.x);
          else this.mode = 'swipe';
        }
      } else if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        clearTimeout(this.holdTimer); // a quick sideways swipe moves the whole rail
        this.mode = 'swipe';
      } else if (Math.abs(dy) > 8) {
        clearTimeout(this.holdTimer); // up or down: the page scrolls
        this.mode = 'idle';
      }
    }
    if (this.mode === 'swipe') this.rack.swipe(p.x - this.lastX);
    else if (this.mode === 'carry') this.rack.carry(p.x);
    this.lastX = p.x;
    this.lastY = p.y;
    this.wake();
  }

  private up(e: PointerEvent, cancelled = false): void {
    if (e.pointerId !== this.pointerId || !this.rack) return;
    clearTimeout(this.holdTimer);
    // A tap: pressed on a garment and let go without really moving it.
    const still = Math.hypot(this.lastX - this.startX, this.lastY - this.startY) < 10;
    const quick = e.timeStamp - this.startT < 800;
    const tapped = !cancelled && still && quick && (this.mode === 'pending' || this.mode === 'carry');
    // A tap near a garment, even on its see-through parts, still picks it.
    const picked = tapped ? (this.candidate >= 0 ? this.candidate : this.hit(this.startX, this.startY, true)) : -1;
    const v = cancelled || tapped ? 0 : this.velocity();
    if (this.mode === 'swipe') this.rack.fling(v);
    if (this.mode === 'carry') {
      this.rack.drop(v);
      this.els[this.candidate]?.classList.remove('lifted');
      this.stageRef().nativeElement.classList.remove('carrying');
    }
    this.mode = 'idle';
    this.pointerId = -1;
    this.wake();
    if (picked >= 0) {
      const g = this.hung()[picked];
      if (g) this.pick.emit(g);
    }
  }

  private lift(px: number): void {
    const i = this.candidate;
    if (i < 0 || !this.rack) return;
    this.rack.pick(i, px);
    this.mode = 'carry';
    this.els[i]!.classList.add('lifted');
    this.stageRef().nativeElement.classList.add('carrying');
    this.wake();
  }

  /** Sideways speed of the pointer over the last tenth of a second, in px/s. */
  private velocity(): number {
    const s = this.samples;
    if (s.length < 2) return 0;
    const a = s[0]!;
    const b = s[s.length - 1]!;
    const dt = (b.t - a.t) / 1000;
    return dt > 0.005 ? (b.x - a.x) / dt : 0;
  }

  private wheel(e: WheelEvent): void {
    if (!this.rack) return;
    const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
    if (!sideways) return; // up and down scroll the page as usual
    e.preventDefault();
    this.rack.nudge(sideways * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? this.stageW : 1));
    this.wake();
  }

  /** The garment under a point, going by its picture's shape rather than its box. */
  /** Which garment is at a point: on its cloth, or with `loose` (for a tap) anywhere on its picture or the gap beside it. */
  private hit(x: number, y: number, loose = false): number {
    const rack = this.rack!;
    const list = this.hung();
    const byTop = list.map((_, i) => i).sort((a, b) => (this.zs[b] ?? 0) - (this.zs[a] ?? 0));
    for (const i of byTop) {
      const g = list[i]!;
      const sx = rack.screenX(i);
      const off = Math.min(1, Math.abs(sx - this.stageW / 2) / (this.stageW / 2 + 1));
      const scale = 1 - 0.06 * off * off;
      // Undo the swing and depth about the hook to get a point on the picture.
      const th = -rack.theta[i]!;
      const px = (x - sx) / scale;
      const py = (y - RAIL_Y) / scale;
      const lx = g.hookPx + px * Math.cos(th) - py * Math.sin(th);
      const ly = px * Math.sin(th) + py * Math.cos(th) - HOOK_H;
      const pad = loose ? GAP / 2 + 4 : 0;
      if (lx < -pad || ly < -HOOK_H || lx >= g.w + pad || ly >= g.h + pad) continue;
      if (loose) return i;
      if (ly < 0) {
        if (Math.abs(lx - g.hookPx) < 12) return i; // the hook itself
        continue;
      }
      const mask = this.masks[i];
      if (!mask) return i;
      if (mask[Math.floor((ly / g.h) * MASK_H) * MASK_W + Math.floor((lx / g.w) * MASK_W)]) return i;
    }
    return -1;
  }
}

/** Space left between two garments on the rail, in px. */
const GAP = 14;

/** Room a garment takes on the rail: its own width and a gap, so clothes don't overlap. */
function slotOf(g: { w: number }): number {
  return g.w + GAP;
}

/** A coarse map of where the picture is solid, for telling which garment a finger is on. */
function maskOf(img: HTMLImageElement): Uint8Array | null {
  try {
    const c = document.createElement('canvas');
    c.width = MASK_W;
    c.height = MASK_H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, MASK_W, MASK_H);
    const px = ctx.getImageData(0, 0, MASK_W, MASK_H).data;
    const mask = new Uint8Array(MASK_W * MASK_H);
    for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3]! > 60 ? 1 : 0;
    return mask;
  } catch {
    return null;
  }
}
