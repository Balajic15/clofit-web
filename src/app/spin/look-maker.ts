import { Component, ElementRef, OnDestroy, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { decode, encode, mediapipeSegmenter } from '../cloth/cut-out';
import { ApiError, ApiService } from '../core/api.service';
import { AppState } from '../core/state';
import type { GarmentSpec } from '../shared/garment-spec';
import { Icon } from '../ui/icons';
import { saveToPhone } from '../ui/save';
import { HfQuotaError } from './hf-space';
import { cutPerson, dressPhoto, makeModel } from './look3d';
import { ModelViewer } from './model-viewer';
import { checkPerson } from './pose';

/** The garment to put on the shopper, and how to reach it. */
export interface DressSource {
  /** Changes when the garment changes. */
  key: string;
  name: string;
  spec: GarmentSpec;
  /** CloFit's server dresses the photo (with CloFit's Hugging Face account). */
  dressOnServer(person: Blob): Promise<Blob>;
  /** The garment picture, for when the phone has to call the AI demo itself. */
  garmentPhoto(): Promise<Blob>;
}

type Phase = 'photo' | 'working' | 'view';
type Step = 'check' | 'dress' | 'cut' | 'model';

const STEPS: { id: Step; label: string }[] = [
  { id: 'check', label: 'Checking your photo' },
  { id: 'dress', label: 'Dressing you (about 30 s)' },
  { id: 'cut', label: 'Lifting you off the background' },
  { id: 'model', label: 'Making you 3D (about 10 s)' },
];
const SEND_SIDE = 1024;

/**
 * Photo in, 360° look out: the shopper's full-body photo is dressed in the garment by an AI demo,
 * lifted off its background on the phone, made 3D by another AI demo, and turned with a finger.
 * There is no live camera: the photo comes from the phone's own camera app or its gallery.
 * The photo is kept in memory for the visit, so the next garment needs no new photo.
 */
@Component({
  selector: 'app-look-maker',
  imports: [Icon],
  template: `
    @switch (phase()) {
      @case ('photo') {
        <section class="choose">
          <p class="lead">A full-body photo of you: standing straight, facing the camera, arms a little away from your body.</p>
          <label class="btn btn-light" style="cursor:pointer"><app-icon name="camera" [size]="20" />Take a photo
            <input type="file" accept="image/*" capture="user" class="sr-only" (change)="picked($event)" />
          </label>
          <label class="btn btn-outline on-dark" style="cursor:pointer">Choose a photo
            <input type="file" accept="image/*" class="sr-only" (change)="picked($event)" />
          </label>
          <p class="small faint">The sides and back are the AI’s best guess. Free, with a daily limit.</p>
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
            <canvas #canvas class="model" [class.gone]="showPhoto()" tabindex="0" aria-label="You in 3D. Drag left or right to turn, pinch to zoom."
                    (keydown.arrowleft)="viewer?.nudge(-0.3)" (keydown.arrowright)="viewer?.nudge(0.3)"></canvas>
            @if (showPhoto()) { <img class="photo" [src]="dressedUrl()" alt="You wearing the garment, from the front" /> }
          </div>
          <p class="small say">{{ showPhoto() ? 'The realistic front picture.' : 'Drag to turn all the way round. Pinch to zoom.' }}</p>
          <div class="row controls">
            <button class="pill" type="button" (click)="showPhoto.set(!showPhoto())">{{ showPhoto() ? '3D view' : 'Real photo' }}</button>
            <button class="pill" type="button" (click)="save()"><app-icon name="download" [size]="18" />Save</button>
            <button class="pill" type="button" (click)="newPhoto()"><app-icon name="camera" [size]="18" />New photo</button>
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
    .stage { width: 100%; max-width: 520px; height: 60dvh; border-radius: 18px; overflow: hidden; background: radial-gradient(circle at 50% 40%, #f4f6f8, #cfd6dd); }
    .model { width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; outline: none; }
    .model:active { cursor: grabbing; }
    .model.gone { display: none; }
    .photo { width: 100%; height: 100%; object-fit: contain; display: block; }
    .controls { justify-content: center; flex-wrap: wrap; }
    .err { color: var(--navy); display: grid; gap: 10px; max-width: 440px; margin: 0 auto; width: calc(100% - 24px); }
  `,
})
export class LookMaker implements OnDestroy {
  private api = inject(ApiService);
  private state = inject(AppState);
  private canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');

  readonly source = input<DressSource | null>(null);

  readonly steps = STEPS;
  readonly phase = signal<Phase>('photo');
  readonly step = signal<Step | null>(null);
  readonly queue = signal(0);
  readonly error = signal('');
  readonly canRetry = signal(false);
  readonly photoUrl = signal('');
  readonly dressedUrl = signal('');
  readonly showPhoto = signal(false);
  viewer?: ModelViewer;

  /** Finished looks for this photo, by garment, so going back to one is instant. */
  private done = new Map<string, { dressed: Blob; glb?: Blob }>();
  private run = 0;
  private alive = true;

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

  /** Dresses the photo in the current garment and makes it 3D, reusing what's already done. */
  async make() {
    const s = this.source();
    const person = this.state.myPhoto();
    if (!s || !person) return;
    const run = ++this.run;
    const stale = () => !this.alive || run !== this.run;
    this.error.set('');
    this.canRetry.set(false);
    this.showPhoto.set(false);
    this.setUrl(this.photoUrl, person);
    const have = this.done.get(s.key);
    this.setUrl(this.dressedUrl, have?.dressed ?? null);
    this.phase.set('working');
    try {
      let dressed = have?.dressed;
      if (!dressed) {
        this.go('dress');
        dressed = await this.serverFirst(
          () => s.dressOnServer(person),
          async () => dressPhoto(person, await s.garmentPhoto(), s.spec, (n) => this.queue.set(n)),
        );
        if (stale()) return;
        this.done.set(s.key, { dressed });
        this.setUrl(this.dressedUrl, dressed);
      }
      let glb = this.done.get(s.key)?.glb;
      if (!glb) {
        this.go('cut');
        const img = await decode(dressed, SEND_SIDE);
        const cut = await encode(cutPerson(img, await mediapipeSegmenter(img)), 'image/png', SEND_SIDE);
        if (stale()) return;
        this.go('model');
        glb = await this.serverFirst(
          () => this.api.hfStep('model', { cutout: cut }),
          () => makeModel(cut, (n) => this.queue.set(n)),
        );
        if (stale()) return;
        this.done.set(s.key, { dressed, glb });
      }
      this.step.set(null);
      this.phase.set('view');
      await new Promise((r) => requestAnimationFrame(r));
      const canvas = this.canvas()?.nativeElement;
      if (!canvas || stale()) return;
      this.viewer?.dispose();
      this.viewer = new ModelViewer(canvas);
      await this.viewer.load(glb);
    } catch (e) {
      if (stale()) return;
      this.step.set(null);
      if (e instanceof HfQuotaError) {
        this.error.set('Today’s free AI try-ons are used up — a Hugging Face limit. Please try again tomorrow.');
      } else {
        this.error.set((e as Error).message || 'Something went wrong. Please try again.');
        this.canRetry.set(true);
      }
    }
  }

  /** CloFit's server first; if it is busy, out of allowance or unreachable, the phone calls the demo itself. */
  private async serverFirst(viaServer: () => Promise<Blob>, onPhone: () => Promise<Blob>): Promise<Blob> {
    try {
      return await viaServer();
    } catch (e) {
      if (!(e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500))) throw e;
      this.queue.set(0);
      return onPhone();
    }
  }

  private go(s: Step) {
    this.step.set(s);
    this.queue.set(0);
  }

  private setUrl(sig: ReturnType<typeof signal<string>>, blob: Blob | null) {
    if (sig()) URL.revokeObjectURL(sig());
    sig.set(blob ? URL.createObjectURL(blob) : '');
  }

  async save() {
    const s = this.source();
    const blob = this.showPhoto() ? (s ? this.done.get(s.key)?.dressed : undefined) : await this.viewer?.snapshot();
    if (blob) saveToPhone(blob, `clofit-${Date.now()}.${blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg'}`);
  }

  newPhoto() {
    this.run++;
    this.viewer?.dispose();
    this.viewer = undefined;
    this.done.clear();
    this.state.myPhoto.set(null);
    this.setUrl(this.photoUrl, null);
    this.setUrl(this.dressedUrl, null);
    this.error.set('');
    this.step.set(null);
    this.phase.set('photo');
  }

  ngOnDestroy() {
    this.alive = false;
    this.viewer?.dispose();
    this.setUrl(this.photoUrl, null);
    this.setUrl(this.dressedUrl, null);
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
