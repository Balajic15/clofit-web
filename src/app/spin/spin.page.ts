import { Component, ElementRef, OnDestroy, computed, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { decode, encode, mediapipeSegmenter } from '../cloth/cut-out';
import { ApiError, ApiService } from '../core/api.service';
import type { Garment } from '../core/models';
import { RackService } from '../core/rack.service';
import { Icon } from '../ui/icons';
import { saveToPhone } from '../ui/mirror-view';
import { HfQuotaError } from './hf-space';
import { cutPerson, dressPhoto, makeModel } from './look3d';
import { ModelViewer } from './model-viewer';

type Phase = 'intro' | 'working' | 'view';
type Step = 'check' | 'dress' | 'cut' | 'model';

const STEPS: { id: Step; label: string }[] = [
  { id: 'check', label: 'Checking your photo' },
  { id: 'dress', label: 'Dressing you (about 30 s)' },
  { id: 'cut', label: 'Lifting you off the background' },
  { id: 'model', label: 'Making you 3D (about 10 s)' },
];
/** Photos sent to the AI: big enough for detail, small enough to send quickly. */
const SEND_SIDE = 1024;

/**
 * 360° real look from one photo: FASHN's free demo dresses the photo, the phone lifts the person
 * off the background, Stable Fast 3D's free demo makes a 3D model, and the shopper turns it with
 * a finger. The phone talks to the demos directly; CloFit's server never sees the photo.
 */
@Component({
  selector: 'app-spin',
  imports: [FormsModule, Icon],
  template: `
    <main class="spin-screen">
      <header class="top">
        <button class="icon-btn" type="button" (click)="back()" aria-label="Back to the mirror"><app-icon name="back" /></button>
        <h1 class="h-s title">360° real look{{ garment() ? ' · ' + garment()!.name : '' }}</h1>
      </header>

      @switch (phase()) {
        @case ('intro') {
          <section class="ticket card">
            <h2 class="h-m">See yourself all the way round</h2>
            <ol class="body steps">
              <li>Stand straight, facing the camera, arms a little away from your body.</li>
              <li>Your whole body in the photo, on a plain background if you can.</li>
              <li>We dress you in this {{ garment()?.name ?? 'garment' }} and make you 3D. Then drag to turn yourself round.</li>
            </ol>
            <label class="check"><input type="checkbox" [(ngModel)]="agreed" name="agreed" />
              <span>Send my photo through CloFit’s server, which doesn’t keep it, to free AI demos on Hugging Face (FASHN try-on and Stability AI 3D) to make this. If the server is busy, this phone sends it to them directly.</span></label>
            @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
            <label class="btn" [class.disabled]="!agreed || !ready()" style="cursor:pointer"><app-icon name="camera" [size]="20" />Take a photo
              <input type="file" accept="image/*" capture="user" class="sr-only" [disabled]="!agreed || !ready()" (change)="picked($event)" />
            </label>
            <label class="btn btn-outline" [class.disabled]="!agreed || !ready()" style="cursor:pointer">Choose a photo
              <input type="file" accept="image/*" class="sr-only" [disabled]="!agreed || !ready()" (change)="picked($event)" />
            </label>
            <p class="small muted">Free, with a daily limit set by Hugging Face. The sides and back are the AI’s best guess.</p>
          </section>
        }
        @case ('working') {
          <section class="work">
            @if (dressedUrl()) { <img class="preview" [src]="dressedUrl()" alt="You wearing the garment, from the front" /> }
            @else if (photoUrl()) { <img class="preview dim" [src]="photoUrl()" alt="" /> }
            <ol class="progress">
              @for (s of steps; track s.id) {
                <li [class.done]="isDone(s.id)" [class.now]="step() === s.id">
                  <span class="mark">@if (isDone(s.id)) {✓} @else if (step() === s.id) {<span class="spinner light tiny"></span>}</span>{{ s.label }}
                  @if (step() === s.id && queue() > 0) { <span class="q"> · {{ queue() }} ahead of you</span> }
                </li>
              }
            </ol>
          </section>
        }
        @case ('view') {
          <section class="viewer">
            <div class="stage">
              <canvas #canvas class="model" [hidden]="showPhoto()" tabindex="0" aria-label="You in 3D. Drag left or right to turn, pinch to zoom."
                      (keydown.arrowleft)="turn(-0.3)" (keydown.arrowright)="turn(0.3)"></canvas>
              @if (showPhoto()) { <img class="photo" [src]="dressedUrl()" alt="You wearing the garment, from the front" /> }
            </div>
            <p class="small say">{{ showPhoto() ? 'The realistic front picture.' : 'Drag to turn all the way round. Pinch to zoom.' }}</p>
            <div class="row controls">
              <button class="pill" type="button" (click)="showPhoto.set(!showPhoto())">{{ showPhoto() ? '3D view' : 'Real photo' }}</button>
              <button class="pill" type="button" (click)="save()"><app-icon name="download" [size]="18" />Save</button>
              <button class="pill" type="button" (click)="again()"><app-icon name="camera" [size]="18" />New photo</button>
            </div>
          </section>
        }
      }
      @if (phase() !== 'intro' && error()) {
        <section class="ticket card err">
          <p class="error" role="alert">{{ error() }}</p>
          @if (canRetry()) { <button class="btn" type="button" (click)="retry()">Try again</button> }
          <button class="btn btn-outline" type="button" (click)="again()">Use another photo</button>
          <button class="btn-link" type="button" (click)="back()">Back to the live mirror</button>
        </section>
      }
    </main>
  `,
  styles: `
    .spin-screen { position: relative; min-height: 100dvh; background: #0b0f1e; color: #fff; }
    .top { position: sticky; z-index: 3; top: 0; display: flex; gap: 10px; align-items: center; padding: 12px; background: #0b0f1e; }
    .title { margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .card { color: var(--navy); margin: 8px 12px 12px; max-width: 480px; margin-inline: auto; display: flex; flex-direction: column; gap: 12px; }
    .err { position: relative; z-index: 4; }
    .steps { margin: 0; padding-left: 22px; display: grid; gap: 6px; }
    .muted { color: var(--muted); margin: 0; }
    .disabled { opacity: .5; pointer-events: none; }
    .say { text-align: center; color: #fff; margin: 0; }
    .work { display: grid; justify-items: center; gap: 16px; padding: 8px 16px 24px; }
    .preview { max-width: min(100%, 360px); max-height: 52dvh; border-radius: 18px; }
    .preview.dim { opacity: .45; }
    .progress { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; width: min(100%, 360px); font-weight: 600; color: rgba(255,255,255,.55); }
    .progress li { display: flex; align-items: center; gap: 10px; }
    .progress li.done, .progress li.now { color: #fff; }
    .mark { width: 22px; display: inline-grid; place-items: center; color: var(--mint); font-weight: 800; }
    .q { color: var(--amber); }
    .spinner.light { border-color: rgba(255,255,255,.3); border-top-color: #fff; }
    .tiny { width: 16px; height: 16px; border-width: 3px; }
    .viewer { display: flex; flex-direction: column; gap: 12px; align-items: center; padding: 0 12px 24px; }
    .stage { width: 100%; max-width: 520px; height: 68dvh; border-radius: 18px; overflow: hidden;
      background: radial-gradient(circle at 50% 40%, #f4f6f8, #cfd6dd); position: relative; }
    .model { width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; outline: none; }
    .model:active { cursor: grabbing; }
    .photo { width: 100%; height: 100%; object-fit: contain; display: block; }
    .controls { justify-content: center; flex-wrap: wrap; }
  `,
})
export class SpinPage implements OnDestroy {
  private api = inject(ApiService);
  private racks = inject(RackService);
  private router = inject(Router);
  private canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');

  readonly token = input.required<string>();
  readonly garmentId = input.required<string>();

  readonly steps = STEPS;
  readonly phase = signal<Phase>('intro');
  readonly step = signal<Step | null>(null);
  readonly queue = signal(0);
  readonly garment = signal<Garment | null>(null);
  readonly error = signal('');
  readonly canRetry = signal(false);
  readonly photoUrl = signal('');
  readonly dressedUrl = signal('');
  readonly showPhoto = signal(false);
  readonly ready = computed(() => !!this.garment()?.photoUrl);
  agreed = false;

  private person?: Blob;
  private dressed?: Blob;
  private viewer?: ModelViewer;
  private alive = true;

  async ngOnInit() {
    try {
      const r = await this.racks.rack(this.token());
      const g = r.items.find((i) => i.id === this.garmentId()) ?? null;
      this.garment.set(g);
      if (!g) this.error.set('This item is no longer on the rack.');
      else if (!g.photoUrl) this.error.set('The 360° look needs the shop to add this item again, with its photo. The live mirror still works.');
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  isDone(s: Step): boolean {
    const order = STEPS.map((x) => x.id);
    const now = this.step();
    return now !== null && order.indexOf(s) < order.indexOf(now);
  }

  async picked(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    this.reset();
    try {
      this.person = await shrink(f, SEND_SIDE);
    } catch {
      this.error.set('This photo could not be opened. Try a JPEG or PNG photo.');
      return;
    }
    this.photoUrl.set(URL.createObjectURL(this.person));
    await this.make();
  }

  /** Runs the steps not done yet: a retry after a failure starts where it stopped. */
  private async make() {
    const g = this.garment();
    if (!g || !this.person) return;
    this.phase.set('working');
    this.error.set('');
    this.canRetry.set(false);
    try {
      if (!this.dressed) {
        this.go('check');
        const problem = await checkPerson(this.person, g.spec.length);
        if (problem) {
          this.phase.set('intro');
          this.error.set(problem);
          return;
        }
        this.go('dress');
        const person = this.person;
        this.dressed = await this.serverFirst(
          () => this.api.hfStep('dress', { person, garmentId: g.id, token: this.token() }),
          async () => dressPhoto(person, await this.api.garmentPhoto(g), g.spec, (n) => this.queue.set(n)),
        );
        if (!this.alive) return;
        this.dressedUrl.set(URL.createObjectURL(this.dressed));
      }
      this.go('cut');
      const img = await decode(this.dressed, SEND_SIDE);
      const cut = await encode(cutPerson(img, await mediapipeSegmenter(img)), 'image/png', SEND_SIDE);
      this.go('model');
      const glb = await this.serverFirst(
        () => this.api.hfStep('model', { cutout: cut }),
        () => makeModel(cut, (n) => this.queue.set(n)),
      );
      if (!this.alive) return;
      this.phase.set('view');
      this.step.set(null);
      await new Promise((r) => requestAnimationFrame(r));
      const canvas = this.canvas()?.nativeElement;
      if (!canvas) return;
      this.viewer?.dispose();
      this.viewer = new ModelViewer(canvas);
      await this.viewer.load(glb);
      canvas.focus();
    } catch (e) {
      if (!this.alive) return;
      this.step.set(null);
      if (e instanceof HfQuotaError) {
        this.error.set('Today’s free AI try-ons are used up — a Hugging Face limit. Please try again tomorrow, or use the live mirror.');
      } else {
        this.error.set((e as Error).message || 'Something went wrong. Please try again.');
        this.canRetry.set(true);
      }
      // With the front picture made, show it while offering to try the 3D again.
      if (this.dressed && this.phase() === 'working') this.phase.set('working');
    }
  }

  /**
   * CloFit's server first (it calls Hugging Face with CloFit's account). If the server's daily
   * allowance is used up, it is busy, or it can't be reached, this phone calls the demo itself,
   * with the free allowance Hugging Face gives every phone.
   */
  private async serverFirst(viaServer: () => Promise<Blob>, onPhone: () => Promise<Blob>): Promise<Blob> {
    try {
      return await viaServer();
    } catch (e) {
      const fallBack = e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500);
      if (!fallBack) throw e;
      this.queue.set(0);
      return onPhone();
    }
  }

  private go(s: Step) {
    this.step.set(s);
    this.queue.set(0);
  }

  retry() {
    void this.make();
  }

  turn(r: number) {
    this.viewer?.nudge(r);
  }

  async save() {
    const blob = this.showPhoto() ? this.dressed : await this.viewer?.snapshot();
    if (blob) saveToPhone(blob, `clofit-360-${Date.now()}.${blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg'}`);
  }

  again() {
    this.reset();
    this.phase.set('intro');
  }

  back() {
    void this.router.navigate(['/r', this.token(), 'try', this.garmentId()]);
  }

  private reset() {
    this.viewer?.dispose();
    this.viewer = undefined;
    for (const u of [this.photoUrl(), this.dressedUrl()]) if (u) URL.revokeObjectURL(u);
    this.photoUrl.set('');
    this.dressedUrl.set('');
    this.person = undefined;
    this.dressed = undefined;
    this.showPhoto.set(false);
    this.error.set('');
    this.canRetry.set(false);
    this.step.set(null);
  }

  ngOnDestroy() {
    this.alive = false;
    this.reset();
  }
}

/** A photo as JPEG, at most `side` on its long side, upright. */
async function shrink(photo: Blob, side: number): Promise<Blob> {
  const bmp = await createImageBitmap(photo, { imageOrientation: 'from-image' });
  const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
}

/**
 * Looks for a person facing the camera before using any of the free AI allowance.
 * Returns what to fix, or null. If the body finder can't load, lets the photo through.
 */
async function checkPerson(photo: Blob, length: string): Promise<string | null> {
  try {
    const { loadLandmarker } = await import('../mirror/body-backend');
    const lm = await loadLandmarker();
    await lm.setOptions({ runningMode: 'IMAGE' });
    const bmp = await createImageBitmap(photo);
    const p = lm.detect(bmp).landmarks[0];
    bmp.close();
    if (!p) return 'We couldn’t see you in that photo. Stand 2–3 steps back, facing the camera, and try again.';
    const seen = (i: number) => (p[i]?.visibility ?? 1) > 0.5 && p[i]!.y > 0 && p[i]!.y < 1;
    if (![11, 12, 23, 24].every(seen)) return 'Your shoulders and hips need to be in the photo. Step back a little and try again.';
    if ((length === 'knee' || length === 'ankle') && ![25, 26].some(seen)) return 'This garment is long: step back so your legs are in the photo too.';
    return null;
  } catch {
    return null;
  }
}
