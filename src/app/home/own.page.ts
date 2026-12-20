import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ClothError, makeClothDetailed } from '../cloth/cloth-maker';
import { CutOutError, cutOutPixels, cutOutPng, decode, mediapipeSegmenter, type Box } from '../cloth/cut-out';
import type { Pixels } from '../cloth/pixels';
import { ApiService } from '../core/api.service';
import { AppState } from '../core/state';
import { needsConfirmation, type GarmentSpec } from '../shared/garment-spec';
import { Icon } from '../ui/icons';
import { SpecEditor, garmentWord } from '../ui/spec-editor';

type Step = 'pick' | 'working' | 'box' | 'check' | 'unsupported';

@Component({
  selector: 'app-own',
  imports: [RouterLink, Icon, SpecEditor],
  template: `
    <main class="screen bg-mint">
      <div class="row" style="justify-content:space-between">
        <a class="icon-btn" routerLink="/" aria-label="Back"><app-icon name="back" /></a>
        <label class="pill" style="cursor:pointer">
          <app-icon name="camera" [size]="20" />{{ step() === 'pick' ? 'Choose photo' : 'New photo' }}
          <input type="file" accept="image/*" class="sr-only" (change)="picked($event)" />
        </label>
      </div>

      @switch (step()) {
        @case ('pick') {
          <h1 class="h-l" style="margin-top:24px">Try your own cloth</h1>
          <p class="lead">A shop photo, a screenshot or your own picture of a shirt, T-shirt, kurta, dress or trousers.</p>
          <p class="note">Your photo stays on this phone. We cut out the clothing and remove any face, skin and hair before the clothing alone is read.</p>
          <label class="btn push" style="cursor:pointer">Choose a clothing photo
            <input type="file" accept="image/*" class="sr-only" (change)="picked($event)" />
          </label>
          <a class="btn-link" style="text-align:center" routerLink="/looks">My saved looks</a>
        }
        @case ('working') {
          <div class="push" style="display:grid;place-items:center;gap:16px;margin-bottom:auto">
            <div class="spinner"></div>
            <p class="lead" role="status">{{ working() }}</p>
          </div>
        }
        @case ('box') {
          <h1 class="h-m" style="margin-top:12px">Draw a box around the clothing</h1>
          <p class="body">Show us which item to try on: drag across just that one piece of clothing.</p>
          <div class="photo" (pointerdown)="boxStart($event)" (pointermove)="boxMove($event)" (pointerup)="boxEnd()" (pointercancel)="boxEnd()">
            <img [src]="photoUrl()" alt="Your photo" draggable="false" />
            @if (drawn(); as b) {
              <div class="sel" [style.left.%]="b.l" [style.top.%]="b.t" [style.width.%]="b.w" [style.height.%]="b.h"></div>
            }
          </div>
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          <button class="btn push" type="button" [disabled]="!box()" (click)="useBox()">Use this box</button>
        }
        @case ('check') {
          @if (spec(); as s) {
            <div class="cut"><img [src]="cutUrl()" alt="The clothing cut out of your photo" /></div>
            @if (photoUrl()) {
              <button class="btn-link" type="button" style="align-self:center" (click)="redraw()">Wrong part, or more than one item? Draw a box</button>
            }
            @if (couldNotRead()) {
              <h1 class="h-l">What is it?</h1>
              <p class="body">Our AI couldn’t read this photo just now (it is busy at times). Tap each marked detail to set it, or read it again.</p>
              <button class="btn btn-outline" type="button" [disabled]="busy()" (click)="readAgain()">Read it again</button>
            } @else {
              <h1 class="h-l">Looks like a {{ word() }}</h1>
              <p class="body">{{ unsure() ? 'We are not sure about the marked details. Tap anything that is wrong.' : 'Tap anything that is wrong' }}</p>
            }
            <app-spec-editor [spec]="s" (changed)="spec.set($event); state.ownSpec.set($event)" />
            @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
            <div class="push stack">
              <button class="btn" type="button" [disabled]="busy()" (click)="wear()">Try it on me in 360°</button>
            </div>
          }
        }
        @case ('unsupported') {
          <h1 class="h-l" style="margin-top:24px">Not this one</h1>
          <p class="lead" role="alert">{{ error() }}</p>
          <label class="btn push" style="cursor:pointer">Try another photo
            <input type="file" accept="image/*" class="sr-only" (change)="picked($event)" />
          </label>
        }
      }
    </main>
  `,
  styles: `
    .photo { position: relative; touch-action: none; user-select: none; border-radius: 14px; overflow: hidden; background: #fff; }
    .photo img { display: block; width: 100%; max-height: 52dvh; object-fit: contain; }
    .sel { position: absolute; border: 3px solid #1a1d3a; background: rgba(245,174,61,.25); }
    .cut { display: grid; place-items: center; min-height: 200px; background: rgba(255,255,255,.55); border-radius: 18px; padding: 12px; }
    .cut img { max-width: 100%; max-height: 34dvh; }
  `,
})
export class OwnPage implements OnDestroy {
  readonly state = inject(AppState);
  private api = inject(ApiService);
  private router = inject(Router);

  readonly step = signal<Step>('pick');
  readonly working = signal('');
  readonly error = signal('');
  readonly busy = signal(false);
  readonly spec = signal<GarmentSpec | null>(this.state.ownSpec());
  readonly photoUrl = signal('');
  readonly cutUrl = signal('');
  readonly box = signal<Box | null>(null);
  readonly word = computed(() => garmentWord(this.spec()?.shape ?? 'shirt'));
  readonly couldNotRead = signal(false);
  readonly unsure = computed(() => !!this.spec() && needsConfirmation(this.spec()!));

  private photo?: Pixels;
  private drag: { x: number; y: number } | null = null;
  readonly drawn = signal<{ l: number; t: number; w: number; h: number } | null>(null);

  constructor() {
    // Coming back from the try-on: show the same garment again.
    const cut = this.state.ownCut();
    if (cut && this.spec()) {
      this.step.set('check');
      void cutOutPng(cut).then((b) => this.cutUrl.set(URL.createObjectURL(b)));
    }
  }

  async picked(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.reset();
    this.step.set('working');
    this.working.set('Cutting out the clothing…');
    try {
      this.photo = await decode(file);
      this.photoUrl.set(URL.createObjectURL(file));
      await this.cut();
    } catch (e) {
      this.fail(e);
    }
  }

  private async cut(box?: Box) {
    this.step.set('working');
    this.working.set('Cutting out the clothing…');
    try {
      const cut = await cutOutPixels(this.photo!, box, mediapipeSegmenter);
      this.state.ownCut.set(cut);
      const png = await cutOutPng(cut);
      this.cutUrl.set(URL.createObjectURL(png));
      await this.read(png);
    } catch (e) {
      if (e instanceof CutOutError && e.code === 'no_clothes' && !box) {
        this.step.set('box');
        return;
      }
      this.fail(e);
    }
  }

  /** Asks the AI what the garment is. */
  private async read(png: Blob) {
    this.step.set('working');
    this.working.set('Looking at the clothing…');
    const out = await this.api.readGarment(png);
    if ('notSupported' in out) {
      this.error.set(out.message);
      this.step.set('unsupported');
      return;
    }
    this.couldNotRead.set(!!out.couldNotRead);
    this.spec.set(out.spec);
    this.state.ownSpec.set(out.spec);
    this.step.set('check');
  }

  /** The AI was busy: ask it again with the same cut-out. */
  async readAgain() {
    const cut = this.state.ownCut();
    if (!cut) return;
    this.error.set('');
    try {
      await this.read(await cutOutPng(cut));
    } catch (e) {
      this.error.set((e as Error).message);
      this.step.set('check');
    }
  }

  private fail(e: unknown) {
    this.error.set((e as Error).message || 'Something went wrong. Try another photo.');
    this.step.set(this.photo && e instanceof CutOutError ? 'box' : 'unsupported');
  }

  // ---- Drawing a box on the photo ----

  private rel(ev: PointerEvent) {
    const r = (ev.currentTarget as HTMLElement).querySelector('img')!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) };
  }

  boxStart(ev: PointerEvent) {
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    this.drag = this.rel(ev);
    this.box.set(null);
  }

  boxMove(ev: PointerEvent) {
    if (!this.drag || !this.photo) return;
    const p = this.rel(ev);
    const l = Math.min(p.x, this.drag.x), t = Math.min(p.y, this.drag.y);
    const w = Math.abs(p.x - this.drag.x), h = Math.abs(p.y - this.drag.y);
    this.drawn.set({ l: l * 100, t: t * 100, w: w * 100, h: h * 100 });
    this.box.set(w > 0.05 && h > 0.05 ? { x: l * this.photo.width, y: t * this.photo.height, width: w * this.photo.width, height: h * this.photo.height } : null);
  }

  boxEnd() {
    this.drag = null;
  }

  /** The cut-out took the wrong part, or two items: let the shopper box the one they mean. */
  redraw() {
    this.error.set('');
    this.box.set(null);
    this.drawn.set(null);
    this.step.set('box');
  }

  useBox() {
    const b = this.box();
    if (b) void this.cut(b);
  }

  // ---- To the try-on ----

  async wear() {
    const cut = this.state.ownCut();
    const spec = this.spec();
    if (!cut || !spec) return;
    this.error.set('');
    this.busy.set(true);
    try {
      const [{ blob, tileCm }, photo] = await Promise.all([makeClothDetailed(cut, spec), cutOutPng(cut, 900)]);
      this.state.ownWearable.set({ name: `Your own ${garmentWord(spec.shape)}`, spec, cloth: blob, tileCm, photo });
      void this.router.navigate(['/own/try']);
    } catch (e) {
      this.error.set(e instanceof ClothError ? `${e.message} Or set the surface to Plain to use the colour alone.` : (e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  private reset() {
    this.error.set('');
    this.box.set(null);
    this.drawn.set(null);
    this.spec.set(null);
    this.state.ownCut.set(null);
    this.state.ownSpec.set(null);
    for (const u of [this.photoUrl(), this.cutUrl()]) if (u) URL.revokeObjectURL(u);
    this.photoUrl.set('');
    this.cutUrl.set('');
  }

  ngOnDestroy() {
    if (this.photoUrl()) URL.revokeObjectURL(this.photoUrl());
  }
}
