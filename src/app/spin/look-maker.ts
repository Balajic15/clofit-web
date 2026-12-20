import { Component, ElementRef, OnDestroy, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { decode, encode, mediapipeSegmenter } from '../cloth/cut-out';
import { ApiError, ApiService } from '../core/api.service';
import { AppState } from '../core/state';
import type { GarmentSpec } from '../shared/garment-spec';
import { Icon } from '../ui/icons';
import { HangerLoader, Tape } from '../ui/loader';
import type { TryOnJob } from '../core/models';
import { cutPerson } from './look3d';
import { ModelViewer } from './model-viewer';
import { checkPerson, warmPose } from './pose';

/** The garment to put on the shopper, and how to reach it. */
export interface DressSource {
  /** Changes when the garment changes. */
  key: string;
  name: string;
  /** How the wait screen names it ("the cream linen shirt"); a shop item uses its name. */
  what?: string;
  /** Missing for the user's own clothes when they didn't say what it is: the AI decides. */
  spec?: GarmentSpec;
  /** A shop item (the server reads its picture) or a picture of the user's own clothes. */
  garment: { garmentId: string; token?: string } | { photo: Blob };
}

type JobRef = { id: string; key: string };

/** A try-on step the server could not finish, with words for the shopper. */
class JobFailed extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}
class Stale extends Error {}

const POLL_MS = 1_000;
/** Network blips while waiting are ridden out; this many in a row ends the wait. */
const MAX_POLL_ERRORS = 8;
const PHOTO_PROBLEMS = new Set(['photo_rejected', 'photo_not_allowed', 'photo_unreadable']);

type Phase = 'photo' | 'working' | 'view';
type Step = 'check' | 'send' | 'dress';

const SEND_SIDE = 1024;
/** Seconds a try-on usually takes once it starts; sets the pace of the progress tape. */
const USUAL_S = 9;

/**
 * Photo in, look out: the shopper's full-body photo is sent to CloFit's server, which has an AI
 * service dress it in the garment (a background job the app follows). The realistic front picture is
 * the result; an approximate 3D model, made on the server from that picture with the background lifted
 * off on the phone, can be turned with a finger. The phone never calls an AI service itself.
 * There is no live camera: the photo comes from the phone's own camera app or its gallery.
 * The photo is kept in memory for the visit, so the next garment needs no new photo. Once a look is on
 * the phone, the server's copies are deleted; leaving the page deletes any job still running.
 */
@Component({
  selector: 'app-look-maker',
  imports: [Icon, HangerLoader, Tape],
  template: `
    @switch (phase()) {
      @case ('photo') {
        <section class="choose">
          <p class="lead">A photo of your whole body, head to feet, standing and facing the camera. Not a selfie: ask someone to take it, or use your phone’s timer.</p>
          <!-- One button: the phone itself offers its camera or its photos. -->
          <label class="btn btn-light" style="cursor:pointer"><app-icon name="camera" [size]="20" />Add your photo
            <input type="file" accept="image/*" class="sr-only" (change)="picked($event)" />
          </label>
        </section>
      }
      @case ('working') {
        <section class="work">
          <div class="fit">
            @if (dressedUrl() || photoUrl()) { <img class="you" [src]="dressedUrl() || photoUrl()" alt="" /> }
            <app-hanger-loader class="hanger" [size]="210" />
          </div>
          <div class="meter">
            <app-tape [value]="progress()" label="Try-on progress" />
            <span class="secs" aria-hidden="true">{{ elapsed() }} s</span>
          </div>
          <p class="status" aria-live="polite">{{ status() }}</p>
          <p class="hint">{{ hint() }}</p>
        </section>
      }
      @case ('view') {
        <section class="viewer">
          <div class="stage">
            <canvas #canvas class="model" [class.gone]="showPhoto()" tabindex="0" aria-label="Approximate 3D preview. Drag left or right to turn, pinch to zoom."
                    (keydown.arrowleft)="viewer?.nudge(-0.3)" (keydown.arrowright)="viewer?.nudge(0.3)"></canvas>
            @if (showPhoto()) { <img class="photo" [src]="dressedUrl()" alt="You wearing the garment, from the front" /> }
            @else { <span class="badge">Approximate 3D</span> }
          </div>
          <p class="small say">{{ showPhoto() ? 'The AI’s picture of you wearing it, from the front.' : 'A rough 3D preview made from the front picture: the sides and back are the AI’s guess, not a photo.' }}</p>
          <div class="row controls">
            @if (glbReady()) { <button class="pill" type="button" (click)="showPhoto.set(!showPhoto())">{{ showPhoto() ? 'Turn it in 3D (approximate)' : 'Back to the photo' }}</button> }
            @else if (modelNote()) { <span class="small faint">{{ modelNote() }}</span> }
            <button class="pill" type="button" (click)="newPhoto()"><app-icon name="camera" [size]="18" />Another photo</button>
          </div>
        </section>
      }
    }
    @if (error()) {
      <section class="ticket err">
        <p class="error" role="alert">{{ error() }}</p>
        @if (canRetry()) { <button class="btn" type="button" (click)="make()">Try again</button> }
        @if (phase() !== 'photo') { <button class="btn btn-outline" type="button" (click)="newPhoto()">Use another photo</button> }
      </section>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 12px; color: #fff; }
    .choose { display: grid; gap: 14px; padding: 24px 16px; text-align: center; max-width: 440px; margin: 0 auto; }
    .on-dark { color: #fff; border-color: #fff; }
    .faint { color: rgba(255,255,255,.7); margin: 0; }
    .say { text-align: center; margin: 0; }
    .work { display: grid; justify-items: center; gap: 14px; padding: 8px 16px 20px; width: min(100%, 380px); margin: 0 auto; }
    .fit { position: relative; width: 100%; aspect-ratio: 3 / 4; max-height: 50dvh; border-radius: 18px; overflow: hidden;
           background: #24284a; display: grid; place-items: center; }
    .you { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; filter: saturate(.6) brightness(.45); }
    .hanger { position: relative; }
    .meter { width: 100%; display: flex; align-items: center; gap: 10px; }
    .meter app-tape { flex: 1; }
    .secs { font-family: var(--tag); font-weight: 700; font-size: 20px; min-width: 42px; text-align: right; color: rgba(255,255,255,.8); font-variant-numeric: tabular-nums; }
    .status { width: 100%; font-size: 20px; line-height: 1.2; font-weight: 800; }
    .hint { width: 100%; margin-top: -8px; font-size: 15px; font-weight: 600; color: rgba(255,255,255,.65); }
    .viewer { display: flex; flex-direction: column; gap: 10px; align-items: center; }
    .stage { position: relative; width: 100%; max-width: 520px; height: 60dvh; border-radius: 18px; overflow: hidden; background: radial-gradient(circle at 50% 40%, #f4f6f8, #cfd6dd); }
    .model { width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; outline: none; }
    .model:active { cursor: grabbing; }
    .model.gone { display: none; }
    .photo { width: 100%; height: 100%; object-fit: contain; display: block; }
    .controls { justify-content: center; flex-wrap: wrap; align-items: center; }
    .badge { position: absolute; top: 10px; left: 10px; background: rgba(15,30,50,.75); color: #fff; font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 999px; }
    .err { color: var(--navy); display: grid; gap: 10px; max-width: 440px; margin: 0 auto; width: calc(100% - 24px); }
  `,
})
export class LookMaker implements OnDestroy {
  private api = inject(ApiService);
  private state = inject(AppState);
  private canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');

  readonly source = input<DressSource | null>(null);
  /** True once a look is on screen, so the page can offer saving it. */
  readonly ready = output<boolean>();
  /** The finished picture, for saving to the phone. */
  readonly look = output<Blob>();

  readonly phase = signal<Phase>('photo');
  readonly step = signal<Step | null>(null);
  readonly queue = signal(0);
  readonly retrying = signal(false);
  readonly error = signal('');
  readonly canRetry = signal(false);
  readonly photoUrl = signal('');
  readonly dressedUrl = signal('');
  /** The realistic front picture is the main result; the 3D preview is optional. */
  readonly showPhoto = signal(true);
  readonly glbReady = signal(false);
  readonly modelNote = signal('');
  /** The wait, shown honestly: seconds so far, a tape that keeps moving, and what is happening. */
  readonly elapsed = signal(0);
  readonly progress = signal(0);
  private stepAt = 0;
  private startedAt = 0;
  private ticker?: ReturnType<typeof setInterval>;
  readonly status = computed(() => {
    const s = this.step();
    if (s === 'check') return 'Checking your photo';
    if (s === 'send') return 'Sending your photo to the fitting room';
    if (this.queue() > 0) return this.queue() === 1 ? 'One person ahead of you' : `${this.queue()} people ahead of you`;
    if (this.retrying()) return 'The AI is busy, trying again';
    const t = this.elapsed() - this.stepSecs();
    const src = this.source();
    const what = src?.what ?? (src && 'garmentId' in src.garment ? src.name : 'your clothes');
    if (t < 6) return `Fitting ${what} to you`;
    if (t < 14) return 'Matching the fabric, folds and light';
    if (t < 30) return 'Adding the finishing details';
    return 'Taking longer than usual. Still working on it';
  });
  readonly hint = computed(() =>
    this.elapsed() < 30 ? 'Usually about 10 seconds. Keep this page open.' : 'You can wait here: we’ll show your look as soon as it’s ready.',
  );
  private readonly stepSecs = signal(0);
  viewer?: ModelViewer;

  /** Finished looks for this photo, by garment, so going back to one is instant. */
  private done = new Map<string, { dressed: Blob; job?: JobRef; glb?: Blob }>();
  /** Jobs this page started that may still be on the server, to delete when no longer needed. */
  private jobs = new Map<string, JobRef>();
  private run = 0;
  private alive = true;
  /** Whether the server offers 3D previews; asked once per page. */
  private model3d?: Promise<boolean>;

  constructor() {
    // Load the photo checker now, so checking a photo is quick when it comes.
    warmPose();
    // A new garment: dress the same photo in it.
    effect(() => {
      const s = this.source();
      if (!s) return;
      untracked(() => {
        if (this.state.myPhoto()) void this.make();
        else this.phase.set('photo');
      });
    });
  }

  async picked(ev: Event) {
    const inputEl = ev.target as HTMLInputElement;
    const f = inputEl.files?.[0];
    inputEl.value = '';
    if (!f) return;
    this.error.set('');
    let photo: Blob;
    try {
      photo = await shrink(f, SEND_SIDE);
    } catch {
      this.error.set('This photo could not be opened. Try a JPEG or PNG photo.');
      return;
    }
    this.forgetAll();
    this.done.clear();
    this.phase.set('working');
    this.go('check');
    const problem = await checkPerson(photo);
    if (problem) {
      this.phase.set('photo');
      this.step.set(null);
      this.error.set(problem);
      return;
    }
    this.state.myPhoto.set(photo);
    await this.make();
  }

  /** Dresses the photo in the current garment, shows it, then makes the 3D preview, reusing what's done. */
  async make(redressed = false) {
    const s = this.source();
    const person = this.state.myPhoto();
    if (!s || !person) return;
    const run = ++this.run;
    const stale = () => !this.alive || run !== this.run;
    this.error.set('');
    this.canRetry.set(false);
    this.showPhoto.set(true);
    this.glbReady.set(false);
    this.modelNote.set('');
    this.ready.emit(false);
    this.setUrl(this.photoUrl, person);
    let have = this.done.get(s.key);
    this.setUrl(this.dressedUrl, have?.dressed ?? null);
    this.phase.set('working');
    try {
      if (!have) {
        this.go('send');
        const started = await this.api.startTryOn({ person, spec: s.spec, ...('photo' in s.garment ? { garment: s.garment.photo } : s.garment) }, newId());
        const job = this.keep(started);
        this.go('dress');
        await this.follow(job, stale);
        const dressed = await this.api.jobResult(job);
        if (stale()) return;
        have = { dressed, job };
        this.done.set(s.key, have);
        this.setUrl(this.dressedUrl, dressed);
        this.progress.set(100);
        await sleep(250);
        if (stale()) return;
      }
      // The realistic picture is the result: show it now; the 3D preview follows.
      this.look.emit(have.dressed);
      this.step.set(null);
      this.phase.set('view');
      this.ready.emit(true);
      if (have.glb) return void (await this.show3d(have.glb, stale));
      await this.model(have, s.key, stale, redressed);
    } catch (e) {
      if (stale() || e instanceof Stale) return;
      this.step.set(null);
      this.retrying.set(false);
      if (this.phase() === 'working') this.phase.set(this.dressedUrl() ? 'view' : 'photo');
      this.explain(e);
    }
  }

  /** The approximate 3D preview. A failure here leaves the dressed picture on screen. */
  private async model(have: { dressed: Blob; job?: JobRef; glb?: Blob }, key: string, stale: () => boolean, redressed: boolean) {
    if (!have.job) return;
    this.model3d ??= this.api.aiStatus().then((s) => s.model);
    if (!(await this.model3d)) {
      // No 3D service: the picture is the whole result, and it is on the phone now, so delete the job.
      if (stale()) return;
      this.forget(have.job);
      have.job = undefined;
      return;
    }
    if (stale()) return;
    this.modelNote.set('Making the 3D preview…');
    try {
      const img = await decode(have.dressed, SEND_SIDE);
      const cut = await encode(cutPerson(img, await mediapipeSegmenter(img)), 'image/png', SEND_SIDE);
      if (stale()) return;
      let started: TryOnJob;
      try {
        started = await this.api.startModel(have.job, cut);
      } catch (e) {
        // The dressed picture's job expired on the server: dress again once, then make the 3D.
        if (e instanceof ApiError && e.status === 404 && !redressed) {
          this.done.delete(key);
          return void (await this.make(true));
        }
        throw e;
      }
      const job = this.keep(started);
      await this.follow(job, stale);
      const glb = await this.api.jobResult(job);
      if (stale()) return;
      have.glb = glb;
      // Both results are on the phone now: delete them from the server.
      this.forget(have.job);
      this.forget(job);
      have.job = undefined;
      await this.show3d(glb, stale);
    } catch (e) {
      if (stale() || e instanceof Stale) return;
      this.modelNote.set(e instanceof JobFailed || e instanceof ApiError ? '3D preview not available right now.' : '3D preview not available on this device.');
    }
  }

  private async show3d(glb: Blob, stale: () => boolean) {
    this.modelNote.set('');
    await new Promise((r) => requestAnimationFrame(r));
    const canvas = this.canvas()?.nativeElement;
    if (!canvas || stale()) return;
    this.viewer?.dispose();
    this.viewer = new ModelViewer(canvas);
    await this.viewer.load(glb);
    if (!stale()) this.glbReady.set(true);
  }

  /** Waits for a job to finish, showing its place in the queue. */
  private async follow(job: JobRef, stale: () => boolean): Promise<void> {
    let errors = 0;
    for (;;) {
      if (stale()) {
        this.forget(job);
        throw new Stale();
      }
      let j: TryOnJob;
      try {
        j = await this.api.job(job);
        errors = 0;
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) throw new JobFailed('expired', 'This try-on has expired. Please try again.');
        if (++errors >= MAX_POLL_ERRORS) throw e;
        await sleep(POLL_MS * 2);
        continue;
      }
      this.queue.set(j.status === 'queued' && j.position ? j.position - 1 : 0);
      this.retrying.set(j.stage === 'retrying');
      if (j.status === 'done') return;
      if (j.status === 'failed' || j.status === 'cancelled') {
        this.jobs.delete(job.id);
        throw new JobFailed(j.error?.code ?? 'failed', j.error?.message ?? 'Something went wrong. Please try again.');
      }
      await sleep(POLL_MS);
    }
  }

  private explain(e: unknown) {
    if (e instanceof JobFailed) {
      this.error.set(e.message);
      this.canRetry.set(!PHOTO_PROBLEMS.has(e.code));
    } else if (e instanceof ApiError && e.status === 429) {
      this.error.set('That is a lot of try-ons in a short time. Please wait a few minutes and try again.');
      this.canRetry.set(true);
    } else if (e instanceof ApiError && e.code === 'tryon_busy') {
      this.error.set(e.message);
    } else {
      this.error.set((e as Error).message || 'Something went wrong. Please try again.');
      this.canRetry.set(true);
    }
  }

  private keep(j: TryOnJob): JobRef {
    const ref = { id: j.id, key: j.key! };
    this.jobs.set(ref.id, ref);
    return ref;
  }

  private forget(j: JobRef | undefined) {
    if (!j) return;
    this.jobs.delete(j.id);
    void this.api.forgetJob(j).catch(() => undefined);
  }

  /** Deletes everything this page left on the server (the server also deletes it on its own soon). */
  private forgetAll() {
    for (const j of [...this.jobs.values()]) this.forget(j);
    for (const d of this.done.values()) d.job = undefined;
  }

  private go(s: Step) {
    const first = this.step() === null || this.phase() !== 'working';
    this.step.set(s);
    this.queue.set(0);
    this.retrying.set(false);
    const now = Date.now();
    if (first || !this.ticker) {
      this.startedAt = now;
      this.progress.set(0);
      this.elapsed.set(0);
    }
    this.stepAt = now;
    this.stepSecs.set(Math.floor((now - this.startedAt) / 1000));
    this.ticker ??= setInterval(() => this.tick(), 200);
  }

  /** Moves the tape towards where this step usually is; it never goes back and never reaches 100 by itself. */
  private tick() {
    if (this.phase() !== 'working' || this.step() === null) {
      clearInterval(this.ticker);
      this.ticker = undefined;
      return;
    }
    const now = Date.now();
    this.elapsed.set(Math.floor((now - this.startedAt) / 1000));
    const t = (now - this.stepAt) / 1000;
    const ease = (from: number, to: number, pace: number) => from + (to - from) * (1 - Math.exp(-t / pace));
    const s = this.step();
    let target = s === 'check' ? ease(2, 14, 1.5) : s === 'send' ? ease(14, 24, 1.5) : this.queue() > 0 ? ease(24, 30, 10) : ease(24, 97, USUAL_S / 1.5);
    if (this.retrying()) target = Math.min(target, 60);
    this.progress.set(Math.max(this.progress(), target));
  }

  private setUrl(sig: ReturnType<typeof signal<string>>, blob: Blob | null) {
    if (sig()) URL.revokeObjectURL(sig());
    sig.set(blob ? URL.createObjectURL(blob) : '');
  }

  newPhoto() {
    this.run++;
    this.ready.emit(false);
    this.viewer?.dispose();
    this.viewer = undefined;
    this.forgetAll();
    this.done.clear();
    this.state.myPhoto.set(null);
    this.setUrl(this.photoUrl, null);
    this.setUrl(this.dressedUrl, null);
    this.error.set('');
    this.step.set(null);
    this.glbReady.set(false);
    this.modelNote.set('');
    this.phase.set('photo');
  }

  ngOnDestroy() {
    this.alive = false;
    clearInterval(this.ticker);
    this.forgetAll();
    this.viewer?.dispose();
    this.setUrl(this.photoUrl, null);
    this.setUrl(this.dressedUrl, null);
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function newId(): string {
  return crypto.randomUUID();
}
/**
 * A photo as JPEG, at most `side` on its long side, upright. See-through parts (a cut-out product
 * picture) become white instead of black.
 */
export async function shrink(photo: Blob, side = SEND_SIDE): Promise<Blob> {
  const bmp = await createImageBitmap(photo, { imageOrientation: 'from-image' });
  const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
}
