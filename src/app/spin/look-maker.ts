import { Component, ElementRef, OnDestroy, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { decode, encode, mediapipeSegmenter } from '../cloth/cut-out';
import { ApiError, ApiService } from '../core/api.service';
import { AppState } from '../core/state';
import type { GarmentSpec } from '../shared/garment-spec';
import { Icon } from '../ui/icons';
import type { TryOnJob } from '../core/models';
import { cutPerson } from './look3d';
import { ModelViewer } from './model-viewer';
import { checkPerson } from './pose';

/** The garment to put on the shopper, and how to reach it. */
export interface DressSource {
  /** Changes when the garment changes. */
  key: string;
  name: string;
  spec: GarmentSpec;
  /** A shop item (the server reads its picture) or the user's own cut-out cloth. */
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

const POLL_MS = 1_500;
/** Network blips while waiting are ridden out; this many in a row ends the wait. */
const MAX_POLL_ERRORS = 8;
const PHOTO_PROBLEMS = new Set(['photo_rejected', 'photo_not_allowed', 'photo_unreadable']);

type Phase = 'photo' | 'working' | 'view';
type Step = 'check' | 'dress';

const STEPS: { id: Step; label: string }[] = [
  { id: 'check', label: 'Checking your photo' },
  { id: 'dress', label: 'Dressing you (about 15 s)' },
];
const SEND_SIDE = 1024;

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
  imports: [Icon],
  template: `
    @switch (phase()) {
      @case ('photo') {
        <section class="choose">
          <p class="lead">A full-body photo of you, standing straight and facing the camera.</p>
          <!-- One button: the phone itself offers its camera or its photos. -->
          <label class="btn btn-light" style="cursor:pointer"><app-icon name="camera" [size]="20" />Add your photo
            <input type="file" accept="image/*" class="sr-only" (change)="picked($event)" />
          </label>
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
                @if (step() === s.id && retrying()) { <span class="q"> · busy, trying again</span> }
              </li>
            }
          </ol>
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
    .work { display: grid; justify-items: center; gap: 16px; padding: 8px 16px; }
    .preview { max-width: min(100%, 340px); max-height: 46dvh; border-radius: 18px; }
    .preview.dim { opacity: .45; }
    .progress { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; width: min(100%, 340px); font-weight: 600; color: rgba(255,255,255,.55); }
    .progress li { display: flex; align-items: center; gap: 10px; }
    .progress li.done, .progress li.now { color: #fff; }
    .mark { width: 22px; display: inline-grid; place-items: center; color: var(--mint); font-weight: 800; }
    .q { color: var(--amber); }
    .spinner.light { border-color: rgba(255,255,255,.3); border-top-color: #fff; }
    .tiny { width: 16px; height: 16px; border-width: 3px; }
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

  readonly steps = STEPS;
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

  isDone(s: Step): boolean {
    const order = STEPS.map((x) => x.id);
    const now = this.step();
    return now !== null && order.indexOf(s) < order.indexOf(now);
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
    this.step.set('check');
    const problem = await checkPerson(photo, this.source()?.spec.length ?? 'hip');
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
        this.go('dress');
        const started = await this.api.startTryOn({ person, spec: s.spec, ...('photo' in s.garment ? { garment: s.garment.photo } : s.garment) }, newId());
        const job = this.keep(started);
        await this.follow(job, stale);
        const dressed = await this.api.jobResult(job);
        if (stale()) return;
        have = { dressed, job };
        this.done.set(s.key, have);
        this.setUrl(this.dressedUrl, dressed);
      }
      // The realistic picture is the result: show it now; the 3D preview follows.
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
    this.step.set(s);
    this.queue.set(0);
    this.retrying.set(false);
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
/** A photo as JPEG, at most `side` on its long side, upright. */
async function shrink(photo: Blob, side: number): Promise<Blob> {
  const bmp = await createImageBitmap(photo, { imageOrientation: 'from-image' });
  const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
}
