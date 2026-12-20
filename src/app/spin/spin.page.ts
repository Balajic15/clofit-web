import { Component, ElementRef, OnDestroy, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiError, ApiService } from '../core/api.service';
import type { Garment } from '../core/models';
import { RackService } from '../core/rack.service';
import { Icon } from '../ui/icons';
import { saveToPhone } from '../ui/mirror-view';
import { FRAMES, TURN_MS, frameTimes, runLimited, spinIndex, turnHint, viewFor } from './spin-plan';

type Phase = 'intro' | 'camera' | 'countdown' | 'turning' | 'checking' | 'dressing';
type Slot = { state: 'waiting' } | { state: 'ready'; url: string } | { state: 'failed'; message: string };

const COUNTDOWN_S = 5;
/** Pictures sent to the server: big enough for detail, small enough to send quickly. */
const SEND_SIDE = 1024;
/** Views made at the same time after the front one. */
const AT_ONCE = 3;

/**
 * 360° try-on: the shopper turns once in front of the camera, eight photos are taken,
 * the image AI dresses each one in the shop's garment, and they spin through them with a finger.
 * Photos go to the server only to be dressed; nothing is stored.
 */
@Component({
  selector: 'app-spin',
  imports: [FormsModule, Icon],
  template: `
    <main class="spin-screen">
      <header class="top">
        <button class="icon-btn" type="button" (click)="back()" aria-label="Back to the mirror"><app-icon name="back" /></button>
        <h1 class="h-s title">360° view{{ garment() ? ' · ' + garment()!.name : '' }}</h1>
      </header>

      <video #video class="cam" [class.mirrored]="facing() === 'user'" [hidden]="!showCamera()" muted playsinline></video>

      @switch (phase()) {
        @case ('intro') {
          <section class="ticket card">
            <h2 class="h-m">See yourself all the way round</h2>
            <ol class="body steps">
              <li>Prop your phone up at waist height, or ask a friend to hold it.</li>
              <li>Step back until your whole body fits.</li>
              <li>Turn slowly on the spot, once, for about 8 seconds. We take 8 photos.</li>
            </ol>
            <p class="small">AI then dresses each photo in this {{ garment()?.name ?? 'garment' }}. It takes about a minute.</p>
            <label class="check"><input type="checkbox" [(ngModel)]="agreed" name="agreed" />
              <span>Send my photos to Google’s AI to make these pictures. CloFit doesn’t keep them.</span></label>
            @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
            <button class="btn" type="button" [disabled]="!agreed" (click)="openCamera()"><app-icon name="camera" [size]="20" />Start the camera</button>
            <label class="btn btn-outline" [class.disabled]="!agreed" style="cursor:pointer">Choose photos instead
              <input type="file" accept="image/*" multiple class="sr-only" [disabled]="!agreed" (change)="pickPhotos($event)" />
            </label>
            <p class="small muted">Choosing photos: up to 8, in order as you turn — front, side, back, other side.</p>
          </section>
        }
        @case ('camera') {
          <div class="cam-tools">
            <p class="lead say">Step back so your whole body fits.</p>
            <div class="row">
              <button class="btn btn-light" type="button" (click)="startCountdown()">I’m ready</button>
              <button class="pill" type="button" (click)="switchCamera()"><app-icon name="cycle" [size]="18" />Switch camera</button>
            </div>
          </div>
        }
        @case ('countdown') {
          <div class="big-count" aria-live="assertive">{{ count() }}</div>
          <p class="lead say bottom">Get ready to turn slowly…</p>
        }
        @case ('turning') {
          <div class="ring" [style.--p]="progress()" aria-hidden="true"></div>
          <p class="lead say bottom" aria-live="polite">{{ hint() }}</p>
          @if (flash()) { <div class="flash"></div> }
        }
        @case ('checking') {
          <div class="center"><div class="spinner light"></div><p class="lead say">Checking the photos…</p></div>
        }
        @case ('dressing') {
          <section class="viewer">
            @if (ready().length) {
              <div class="stage" (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up()" (pointercancel)="up()"
                   role="img" [attr.aria-label]="'You wearing ' + (garment()?.name ?? 'the garment') + ', view ' + (index() + 1) + ' of ' + ready().length">
                <img [src]="ready()[index()]" alt="" draggable="false" />
              </div>
              <div class="row controls">
                <button class="pill" type="button" (click)="step(-1)" aria-label="Turn left">‹</button>
                <button class="pill" type="button" (click)="playing.set(!playing())">{{ playing() ? 'Stop' : 'Spin' }}</button>
                <button class="pill" type="button" (click)="step(1)" aria-label="Turn right">›</button>
                <button class="pill" type="button" (click)="save()"><app-icon name="download" [size]="18" />Save</button>
              </div>
              <p class="small say">Drag across the picture to turn.</p>
            } @else {
              <div class="center"><div class="spinner light"></div><p class="lead say">Dressing you… this takes about a minute.</p></div>
            }
            <div class="thumbs" aria-label="Views">
              @for (s of slots(); track $index) {
                <div class="thumb" [class.failed]="s.state === 'failed'">
                  @if (s.state === 'ready') { <img [src]="s.url" alt="" /> }
                  @else { <img [src]="frameUrls()[$index]" alt="" class="dim" />
                    @if (s.state === 'waiting') { <div class="spinner light small-spin"></div> } @else { <span class="x">!</span> } }
                </div>
              }
            </div>
            @if (waiting()) { <p class="small say">{{ readyCount() }} of {{ slots().length }} ready</p> }
            @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
            @if (!waiting() && failedCount()) {
              <button class="btn btn-light" type="button" (click)="retryFailed()">Try the {{ failedCount() }} missing {{ failedCount() === 1 ? 'view' : 'views' }} again</button>
            }
            @if (!waiting()) { <button class="btn-link say" type="button" (click)="again()">Take new photos</button> }
          </section>
        }
      }
    </main>
  `,
  styles: `
    .spin-screen { position: relative; min-height: 100dvh; background: #0b0f1e; color: #fff; overflow: hidden; }
    .top { position: absolute; z-index: 3; left: 0; right: 0; top: 0; display: flex; gap: 10px; align-items: center; padding: 12px;
      background: linear-gradient(rgba(11,15,30,.8), transparent); }
    .title { margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cam { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .cam.mirrored { transform: scaleX(-1); }
    .card { position: relative; z-index: 2; color: var(--navy); margin: 76px 12px 12px; max-width: 480px; margin-inline: auto; display: flex; flex-direction: column; gap: 12px; }
    .steps { margin: 0; padding-left: 22px; display: grid; gap: 6px; }
    .muted { color: var(--muted); margin: 0; }
    .disabled { opacity: .5; pointer-events: none; }
    .cam-tools { position: absolute; z-index: 2; left: 12px; right: 12px; bottom: 24px; display: grid; gap: 12px; justify-items: center; }
    .say { text-align: center; color: #fff; text-shadow: 0 1px 4px rgba(0,0,0,.7); margin: 0; }
    .bottom { position: absolute; z-index: 2; left: 12px; right: 12px; bottom: 32px; }
    .big-count { position: absolute; z-index: 2; inset: 0; display: grid; place-items: center; font-size: 140px; font-weight: 800; text-shadow: 0 2px 12px rgba(0,0,0,.6); }
    .ring { position: absolute; z-index: 2; right: 18px; top: 76px; width: 64px; height: 64px; border-radius: 50%;
      background: conic-gradient(var(--amber) calc(var(--p) * 1turn), rgba(255,255,255,.25) 0); mask: radial-gradient(circle, transparent 55%, #000 56%); }
    .flash { position: absolute; z-index: 2; inset: 0; background: #fff; opacity: .35; pointer-events: none; }
    .center { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 14px; }
    .spinner.light { border-color: rgba(255,255,255,.3); border-top-color: #fff; }
    .viewer { position: relative; z-index: 2; padding: 68px 12px 24px; display: flex; flex-direction: column; gap: 12px; align-items: center; min-height: 100dvh; }
    .stage { width: 100%; max-width: 520px; touch-action: pan-y; cursor: grab; user-select: none; border-radius: 18px; overflow: hidden; background: #000; }
    .stage img { width: 100%; display: block; max-height: 64dvh; object-fit: contain; pointer-events: none; }
    .controls { justify-content: center; flex-wrap: wrap; }
    .thumbs { display: grid; grid-template-columns: repeat(8, 1fr); gap: 4px; width: 100%; max-width: 520px; }
    .thumb { position: relative; aspect-ratio: 3 / 4; border-radius: 8px; overflow: hidden; background: #1c2240; display: grid; place-items: center; }
    .thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .thumb .dim { opacity: .35; }
    .thumb.failed { outline: 2px solid #e66; }
    .small-spin { width: 16px; height: 16px; border-width: 3px; position: relative; }
    .x { position: relative; font-weight: 800; color: #e66; }
  `,
})
export class SpinPage implements OnDestroy {
  private api = inject(ApiService);
  private racks = inject(RackService);
  private router = inject(Router);
  private video = viewChild.required<ElementRef<HTMLVideoElement>>('video');

  readonly token = input.required<string>();
  readonly garmentId = input.required<string>();

  readonly phase = signal<Phase>('intro');
  readonly garment = signal<Garment | null>(null);
  readonly facing = signal<'user' | 'environment'>('user');
  readonly count = signal(COUNTDOWN_S);
  readonly progress = signal(0);
  readonly hint = signal('');
  readonly flash = signal(false);
  readonly error = signal('');
  readonly frames = signal<Blob[]>([]);
  readonly frameUrls = signal<string[]>([]);
  readonly slots = signal<Slot[]>([]);
  readonly index = signal(0);
  readonly playing = signal(false);
  readonly showCamera = computed(() => ['camera', 'countdown', 'turning'].includes(this.phase()));
  readonly ready = computed(() => this.slots().flatMap((s) => (s.state === 'ready' ? [s.url] : [])));
  readonly readyCount = computed(() => this.ready().length);
  readonly failedCount = computed(() => this.slots().filter((s) => s.state === 'failed').length);
  readonly waiting = computed(() => this.slots().some((s) => s.state === 'waiting'));
  agreed = false;

  private stream: MediaStream | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private reference?: Blob;
  private drag: { x: number; start: number } | null = null;
  private alive = true;

  constructor() {
    // Spin on its own once there is more than one view to show.
    effect((onCleanup) => {
      if (!this.playing() || this.ready().length < 2) return;
      const id = setInterval(() => this.step(1), 450);
      onCleanup(() => clearInterval(id));
    });
  }

  async ngOnInit() {
    try {
      const r = await this.racks.rack(this.token());
      this.garment.set(r.items.find((i) => i.id === this.garmentId()) ?? null);
      if (!this.garment()) this.error.set('This item is no longer on the rack.');
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  // ---- Camera ----

  async openCamera() {
    this.error.set('');
    try {
      this.stopCamera();
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: this.facing(), width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      const v = this.video().nativeElement;
      v.srcObject = this.stream;
      await v.play();
      this.phase.set('camera');
    } catch {
      this.error.set('The camera could not be opened. Allow the camera, or choose photos instead.');
      this.phase.set('intro');
    }
  }

  async switchCamera() {
    this.facing.set(this.facing() === 'user' ? 'environment' : 'user');
    await this.openCamera();
  }

  startCountdown() {
    this.phase.set('countdown');
    this.count.set(COUNTDOWN_S);
    for (let s = 1; s <= COUNTDOWN_S; s++) {
      this.later(s * 1000, () => {
        if (s < COUNTDOWN_S) this.count.set(COUNTDOWN_S - s);
        else this.turn();
      });
    }
  }

  private turn() {
    this.phase.set('turning');
    const shots: Promise<Blob>[] = [];
    const start = performance.now();
    const tick = () => {
      if (this.phase() !== 'turning') return;
      const t = Math.min(1, (performance.now() - start) / TURN_MS);
      this.progress.set(t);
      this.hint.set(turnHint(t));
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    for (const at of frameTimes()) {
      this.later(at, () => {
        shots.push(this.grab());
        this.flash.set(true);
        this.later(120, () => this.flash.set(false));
      });
    }
    this.later(TURN_MS, async () => {
      const blobs = await Promise.all(shots);
      this.stopCamera();
      await this.useFrames(blobs);
    });
  }

  /** The camera picture as it really is (not mirrored), at most SEND_SIDE on its long side. */
  private grab(): Promise<Blob> {
    const v = this.video().nativeElement;
    const scale = Math.min(1, SEND_SIDE / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No picture'))), 'image/jpeg', 0.86));
  }

  async pickPhotos(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const files = [...(input.files ?? [])].slice(0, FRAMES);
    input.value = '';
    if (!files.length) return;
    this.error.set('');
    try {
      await this.useFrames(await Promise.all(files.map((f) => shrink(f, SEND_SIDE))));
    } catch {
      this.error.set('One of those photos could not be opened. Try JPEG or PNG photos.');
      this.phase.set('intro');
    }
  }

  // ---- Dressing ----

  private async useFrames(blobs: Blob[]) {
    this.phase.set('checking');
    const problem = await checkPerson(blobs[0]!, this.garment()?.spec.length ?? 'hip');
    if (problem) {
      this.error.set(problem);
      this.phase.set('intro');
      return;
    }
    this.clearFrames();
    this.frames.set(blobs);
    this.frameUrls.set(blobs.map((b) => URL.createObjectURL(b)));
    this.slots.set(blobs.map(() => ({ state: 'waiting' })));
    this.index.set(0);
    this.phase.set('dressing');

    // The front first, so every other angle can be matched to it.
    const front = await this.dressOne(0).catch((e) => e as Error);
    if (front instanceof ApiError && ['tryon_off', 'tryon_busy', 'offline', 'not_found'].includes(front.code)) {
      this.error.set(front.code === 'tryon_off' ? 'Realistic try-on isn’t switched on for this shop yet. Ask the shop, or use the live mirror for now.' : front.message);
      this.slots.update((s) => s.map((x) => (x.state === 'waiting' ? { state: 'failed', message: front.message } : x)));
      return;
    }
    if (!(front instanceof Error)) this.reference = await shrink(front, SEND_SIDE).catch(() => undefined);
    await this.dressMany(blobs.map((_, i) => i).slice(1));
    if (this.ready().length > 1) this.playing.set(true);
  }

  private async dressMany(which: number[]) {
    await runLimited(which.map((i) => () => this.dressOne(i)), AT_ONCE);
  }

  /** Dresses picture i; puts the result (or the failure) in its slot. */
  private async dressOne(i: number): Promise<Blob> {
    const g = this.garment();
    const person = this.frames()[i];
    if (!g || !person) throw new Error('Nothing to dress');
    this.setSlot(i, { state: 'waiting' });
    try {
      const out = await this.api.dress({
        garmentId: g.id,
        token: this.token(),
        view: viewFor(i, this.frames().length),
        person,
        reference: i === 0 ? undefined : this.reference,
      });
      if (this.alive) this.setSlot(i, { state: 'ready', url: URL.createObjectURL(out) });
      return out;
    } catch (e) {
      this.setSlot(i, { state: 'failed', message: (e as Error).message });
      throw e;
    }
  }

  private setSlot(i: number, s: Slot) {
    this.slots.update((all) => {
      const old = all[i];
      if (old?.state === 'ready') URL.revokeObjectURL(old.url);
      const next = [...all];
      next[i] = s;
      return next;
    });
  }

  async retryFailed() {
    this.error.set('');
    const failed = this.slots().flatMap((s, i) => (s.state === 'failed' ? [i] : []));
    if (failed.includes(0) || !this.reference) {
      const front = await this.dressOne(0).catch(() => null);
      if (front) this.reference = await shrink(front, SEND_SIDE).catch(() => undefined);
    }
    await this.dressMany(failed.filter((i) => i !== 0));
  }

  // ---- Viewer ----

  step(d: number) {
    const n = this.ready().length;
    if (n) this.index.set((this.index() + d + n) % n);
  }

  down(e: PointerEvent) {
    this.playing.set(false);
    this.drag = { x: e.clientX, start: this.index() };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  move(e: PointerEvent) {
    if (this.drag) this.index.set(spinIndex(this.drag.start, e.clientX - this.drag.x, this.ready().length));
  }

  up() {
    this.drag = null;
  }

  async save() {
    const url = this.ready()[this.index()];
    if (!url) return;
    const blob = await (await fetch(url)).blob();
    saveToPhone(blob, `clofit-360-${this.index() + 1}.${blob.type.includes('png') ? 'png' : 'jpg'}`);
  }

  again() {
    this.playing.set(false);
    this.clearFrames();
    this.error.set('');
    this.phase.set('intro');
  }

  back() {
    void this.router.navigate(['/r', this.token(), 'try', this.garmentId()]);
  }

  // ---- Housekeeping ----

  private later(ms: number, fn: () => void) {
    this.timers.push(setTimeout(fn, ms));
  }

  private stopCamera() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  private clearFrames() {
    for (const u of this.frameUrls()) URL.revokeObjectURL(u);
    for (const s of this.slots()) if (s.state === 'ready') URL.revokeObjectURL(s.url);
    this.frameUrls.set([]);
    this.slots.set([]);
    this.frames.set([]);
    this.reference = undefined;
  }

  ngOnDestroy() {
    this.alive = false;
    this.timers.forEach(clearTimeout);
    this.stopCamera();
    this.clearFrames();
  }
}

/** A photo as JPEG, at most `side` on its long side, upright. */
async function shrink(photo: Blob, side: number): Promise<Blob> {
  const bmp = await createImageBitmap(photo, { imageOrientation: 'from-image' });
  const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
}

/**
 * Looks for a person in the front photo before paying for AI pictures.
 * Returns what to fix, or null. If the body finder can't load, lets the photos through.
 */
async function checkPerson(front: Blob, length: string): Promise<string | null> {
  try {
    const { loadLandmarker } = await import('../mirror/body-backend');
    const lm = await loadLandmarker();
    await lm.setOptions({ runningMode: 'IMAGE' });
    const bmp = await createImageBitmap(front);
    const p = lm.detect(bmp).landmarks[0];
    bmp.close();
    if (!p) return 'We couldn’t see you in the first photo. Stand 2–3 steps back, facing the camera, then try again.';
    const seen = (i: number) => (p[i]?.visibility ?? 1) > 0.5 && p[i]!.y > 0 && p[i]!.y < 1;
    if (![11, 12, 23, 24].every(seen)) return 'Your shoulders and hips need to be in the photo. Step back a little and try again.';
    if ((length === 'knee' || length === 'ankle') && ![25, 26].some(seen)) return 'This garment is long: step back so your legs are in the photo too.';
    return null;
  } catch {
    return null;
  }
}
