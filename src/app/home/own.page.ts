import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppState } from '../core/state';
import type { GarmentSpec } from '../shared/garment-spec';
import { DressSource, LookMaker, shrink } from '../spin/look-maker';
import { checkPerson, warmPose } from '../spin/pose';
import { Icon } from '../ui/icons';
import { Stitch } from '../ui/loader';
import { saveToPhone } from '../ui/save';

type Kind = 'auto' | 'top' | 'bottom' | 'long';

/** Optional hint for the AI about which part of the outfit the clothing replaces. */
const KINDS: { id: Kind; label: string }[] = [
  { id: 'auto', label: 'Let the AI decide' },
  { id: 'top', label: 'Top' },
  { id: 'bottom', label: 'Bottom' },
  { id: 'long', label: 'Dress or kurta' },
];

function specFor(kind: Kind): GarmentSpec | undefined {
  const base = { baseColor: '#808080', surface: 'plain' as const, confidence: 1, unsure: [] };
  if (kind === 'top') return { ...base, shape: 'shirt', sleeve: 'short', length: 'hip' };
  if (kind === 'bottom') return { ...base, shape: 'trousers', sleeve: 'none', length: 'ankle', leg: 'straight' };
  if (kind === 'long') return { ...base, shape: 'dress', sleeve: 'short', length: 'knee' };
  return undefined;
}

/**
 * "Try your own clothes": a photo of you and a photo of the clothing (a shop's product photo, a
 * screenshot, or the clothing laid flat), then the AI dresses you in it on CloFit's server.
 * No live camera: photos come from the phone's camera app or its gallery.
 */
@Component({
  selector: 'app-own',
  imports: [RouterLink, Icon, Stitch, LookMaker],
  template: `
    @if (!trying()) {
      <main class="screen bg-mint">
        <div class="row" style="justify-content:space-between">
          <a class="icon-btn" routerLink="/" aria-label="Back"><app-icon name="back" /></a>
          <a class="pill" routerLink="/looks">Saved looks</a>
        </div>
        <h1 class="h-l" style="margin-top:8px">Try your own clothes</h1>
        <p class="body">Two photos: you, and the clothing you want to see on you.</p>

        <div class="pair">
          <label class="ticket slot" [class.filled]="meUrl()">
            <span class="name">You</span>
            <span class="frame">
              @if (meUrl()) { <img [src]="meUrl()" alt="Your photo" /> }
              @else { <span class="empty"><app-icon name="camera" [size]="28" /><span>Full body, standing, facing the camera</span></span> }
            </span>
            <span class="state" aria-live="polite">
              @switch (meState()) {
                @case ('checking') { <app-stitch label="" />Checking the photo }
                @case ('ok') { <span class="tick" aria-hidden="true">✓</span>Ready }
                @case ('empty') { Add photo }
                @default { Change photo }
              }
            </span>
            <input type="file" accept="image/*" class="sr-only" (change)="pickMe($event)" />
          </label>

          <label class="ticket slot" [class.filled]="clothUrl()">
            <span class="name">The clothing</span>
            <span class="frame">
              @if (clothUrl()) { <img [src]="clothUrl()" alt="The clothing" class="cloth" /> }
              @else { <span class="empty"><app-icon name="camera" [size]="28" /><span>A product photo, a screenshot, or laid flat</span></span> }
            </span>
            <span class="state">@if (clothUrl()) { <span class="tick" aria-hidden="true">✓</span>Ready } @else { Add photo }</span>
            <input type="file" accept="image/*" class="sr-only" (change)="pickCloth($event)" />
          </label>
        </div>

        @if (meProblem()) { <p class="error" role="alert">{{ meProblem() }}</p> }
        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

        <fieldset class="kinds">
          <legend class="small">What is it? (optional)</legend>
          <div class="kind-grid">
            @for (k of kinds; track k.id) {
              <button type="button" class="size" [attr.aria-pressed]="kind() === k.id" (click)="kind.set(k.id)">{{ k.label }}</button>
            }
          </div>
        </fieldset>

        <button class="btn push" type="button" [disabled]="!canDress()" (click)="dress()">Dress me</button>
        <p class="small fine">One clear item per photo works best. Photos are deleted from our server as soon as your look is made.</p>
      </main>
    } @else {
      <main class="try-screen">
        <div class="top"><button class="icon-btn" type="button" (click)="back()" aria-label="Back to your photos"><app-icon name="back" /></button></div>
        <app-look-maker [source]="source()" (look)="look.set($event)" (ready)="ready.set($event)" />
        @if (ready() && look()) {
          <section class="ticket sheet" aria-label="Your look">
            <button class="btn" type="button" (click)="save()"><app-icon name="download" [size]="20" />Save picture to phone</button>
            <button class="btn btn-outline" type="button" (click)="back()">Try other clothes</button>
          </section>
        }
      </main>
    }
  `,
  styles: `
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 4px; }
    .slot { cursor: pointer; padding: 10px 10px 12px; gap: 8px; }
    .slot:focus-within .frame { outline: 3px solid var(--navy); outline-offset: 2px; }
    .name { font-family: var(--tag); font-weight: 700; font-size: 22px; line-height: 1; text-align: center; }
    .frame { position: relative; display: grid; place-items: center; aspect-ratio: 3 / 4; border-radius: 12px; overflow: hidden;
             border: 2px dashed var(--brass); background: rgba(255,255,255,.55); }
    .filled .frame { border-style: solid; border-color: transparent; background: #fff; }
    .frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .frame img.cloth { object-fit: contain; }
    .empty { display: grid; justify-items: center; gap: 8px; padding: 10px; text-align: center; font-size: 14px; line-height: 1.3; font-weight: 600; color: var(--muted); }
    .state { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 24px; font-size: 15px; font-weight: 700; }
    .tick { color: var(--ok); font-weight: 800; }
    .kinds { border: 0; margin: 4px 0 0; padding: 0; display: grid; gap: 8px; }
    .kinds legend { padding: 0; margin-bottom: 8px; }
    .kind-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .kind-grid .size { font-size: 16px; }
    .fine { color: var(--muted); text-align: center; }
    .try-screen { min-height: 100dvh; background: #0b0f1e; display: flex; flex-direction: column; gap: 12px; padding-bottom: 16px; }
    .top { padding: 12px; }
    .sheet { width: calc(100% - 24px); max-width: 456px; margin: 0 auto; }
  `,
})
export class OwnPage implements OnDestroy {
  private state = inject(AppState);

  readonly kinds = KINDS;
  readonly kind = signal<Kind>('auto');
  readonly meUrl = signal('');
  readonly clothUrl = signal('');
  readonly meState = signal<'empty' | 'checking' | 'ok' | 'bad'>('empty');
  readonly meProblem = signal('');
  readonly error = signal('');
  readonly trying = signal(false);
  readonly ready = signal(false);
  readonly look = signal<Blob | null>(null);
  private cloth = signal<Blob | null>(null);
  private tries = 0;
  private name = 'Your clothes';
  readonly source = signal<DressSource | null>(null);
  readonly canDress = computed(() => this.meState() === 'ok' && !!this.cloth());

  constructor() {
    warmPose();
    // A photo of you from earlier in this visit is used again.
    const me = this.state.myPhoto();
    if (me) {
      this.setUrl(this.meUrl, me);
      this.meState.set('ok');
    }
    // Opened from a saved look: its clothing is already filled in.
    const saved = this.state.ownWearable();
    if (saved?.photo) {
      this.cloth.set(saved.photo);
      this.setUrl(this.clothUrl, saved.photo);
      this.name = saved.name;
      this.state.ownWearable.set(null);
    }
  }

  async pickMe(ev: Event) {
    const file = this.take(ev);
    if (!file) return;
    this.meProblem.set('');
    this.meState.set('checking');
    let photo: Blob;
    try {
      photo = await shrink(file);
    } catch {
      this.meState.set('bad');
      this.meProblem.set('This photo could not be opened. Try a JPEG or PNG photo.');
      return;
    }
    this.setUrl(this.meUrl, photo);
    const problem = await checkPerson(photo, this.kind() === 'long' || this.kind() === 'bottom' ? 'ankle' : 'hip');
    if (problem) {
      this.meState.set('bad');
      this.meProblem.set(problem);
      this.state.myPhoto.set(null);
      return;
    }
    this.state.myPhoto.set(photo);
    this.meState.set('ok');
  }

  async pickCloth(ev: Event) {
    const file = this.take(ev);
    if (!file) return;
    this.error.set('');
    try {
      const photo = await shrink(file);
      this.cloth.set(photo);
      this.setUrl(this.clothUrl, photo);
      this.name = 'Your clothes';
    } catch {
      this.error.set('This clothing photo could not be opened. Try a JPEG or PNG photo.');
    }
  }

  dress() {
    const cloth = this.cloth();
    if (!cloth || !this.canDress()) return;
    this.look.set(null);
    this.ready.set(false);
    this.source.set({ key: `own-${++this.tries}`, name: this.name, spec: specFor(this.kind()), garment: { photo: cloth } });
    this.trying.set(true);
    window.scrollTo(0, 0);
  }

  save() {
    const b = this.look();
    if (b) saveToPhone(b, 'clofit-look.jpg');
  }

  back() {
    this.trying.set(false);
    this.source.set(null);
    // The look-maker may have dropped the photo ("Another photo"): ask for it again if so.
    if (!this.state.myPhoto()) {
      this.setUrl(this.meUrl, null);
      this.meState.set('empty');
    }
  }

  private take(ev: Event): File | undefined {
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    return f;
  }

  private setUrl(sig: ReturnType<typeof signal<string>>, blob: Blob | null) {
    if (sig()) URL.revokeObjectURL(sig());
    sig.set(blob ? URL.createObjectURL(blob) : '');
  }

  ngOnDestroy() {
    this.setUrl(this.meUrl, null);
    this.setUrl(this.clothUrl, null);
  }
}
