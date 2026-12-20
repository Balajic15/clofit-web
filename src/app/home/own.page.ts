import { NgTemplateOutlet } from '@angular/common';
import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AppState } from '../core/state';
import { DressSource, LookMaker, shrink } from '../spin/look-maker';
import { checkPerson, warmPose } from '../spin/pose';
import { Icon } from '../ui/icons';
import { Stitch } from '../ui/loader';
import { saveToPhone } from '../ui/save';
import { loadRack, slugOf, type ShowcaseGarment } from './rack-data';

/**
 * "Try your own clothes": a photo of you and a photo of the clothing (a shop's product photo, a
 * screenshot, or the clothing laid flat), then the AI dresses you in it on CloFit's server.
 *
 * Opened from the home page rail (`/own?rack=white-tee`), the clothing is that garment instead:
 * it stays named on screen throughout, and other pieces from the rail can be tried on the same
 * photo without uploading it again. No live camera: photos come from the camera app or gallery.
 */
@Component({
  selector: 'app-own',
  imports: [RouterLink, NgTemplateOutlet, Icon, Stitch, LookMaker],
  template: `
    @if (!trying()) {
      <main class="screen bg-mint">
        <div class="row" style="justify-content:space-between">
          <a class="icon-btn" routerLink="/" [attr.aria-label]="item() ? 'Back to the rail' : 'Back'"><app-icon name="back" /></a>
          <a class="pill" routerLink="/looks">Saved looks</a>
        </div>
        @if (item(); as g) {
          <h1 class="h-l" style="margin-top:8px">Try it on</h1>
          <p class="body">Add a photo of your whole body, and the AI shows you wearing the {{ g.alt.toLowerCase() }}.</p>
        } @else {
          <h1 class="h-l" style="margin-top:8px">Try your own clothes</h1>
          <p class="body">Two photos: you, and the clothing you want to see on you.</p>
        }

        @if (!consented()) {
          <section class="ticket agree" aria-labelledby="agree-h">
            <h2 id="agree-h" class="agree-h">Before your photo</h2>
            <ul class="small">
              <li>Use one photo of your own whole body, head to feet, facing the camera. Not a selfie</li>
              <li>An AI makes a picture of you wearing the clothes; small details can differ from real life</li>
              <li>Your photo goes to CloFit’s server and our AI service, Photoroom, and is deleted as soon as your look is made</li>
              <li>No live camera: the app never films you</li>
            </ul>
            <label class="check">
              <input type="checkbox" (change)="agree($event)" />
              <span>I am 18 or older, will use a photo of myself, and agree to the <a routerLink="/privacy">privacy policy</a></span>
            </label>
          </section>
        }

        <div class="pair">
          <label class="ticket slot" [class.filled]="meUrl()" [class.locked]="!consented()">
            <span class="name">You</span>
            <span class="frame">
              @if (meUrl()) { <img [src]="meUrl()" alt="Your photo" /> }
              @else if (!consented()) { <span class="empty"><app-icon name="camera" [size]="28" /><span>Tick the box above first</span></span> }
              @else { <span class="empty"><app-icon name="camera" [size]="28" /><span>Whole body, head to feet, facing the camera. Not a selfie</span></span> }
            </span>
            <span class="state" aria-live="polite">
              @switch (meState()) {
                @case ('checking') { <app-stitch label="" />Checking the photo }
                @case ('ok') { <span class="tick" aria-hidden="true">✓</span>Ready }
                @case ('empty') { Add your photo }
                @default { Change photo }
              }
            </span>
            <input type="file" accept="image/*" class="sr-only" [disabled]="!consented()" (change)="pickMe($event)" />
          </label>

          @if (item(); as g) {
            <div class="ticket slot filled rack-slot">
              <span class="name">Trying on</span>
              <span class="frame rail-frame"><img [src]="g.src" [alt]="g.alt" class="cloth" /></span>
              <span class="state garment-name">{{ g.alt }}</span>
              <button class="link" type="button" (click)="picking.set(!picking())" [attr.aria-expanded]="picking()">Pick another</button>
            </div>
          } @else {
            <label class="ticket slot" [class.filled]="clothUrl()" [class.locked]="!consented()">
              <span class="name">The clothing</span>
              <span class="frame">
                @if (clothUrl()) { <img [src]="clothUrl()" alt="The clothing" class="cloth" /> }
                @else { <span class="empty"><app-icon name="camera" [size]="28" /><span>A product photo, a screenshot, or laid flat</span></span> }
              </span>
              <span class="state">@if (clothUrl()) { <span class="tick" aria-hidden="true">✓</span>Ready } @else { Add photo }</span>
              <input type="file" accept="image/*" class="sr-only" [disabled]="!consented()" (change)="pickCloth($event)" />
            </label>
          }
        </div>

        @if (item() && picking()) { <ng-container *ngTemplateOutlet="picker" /> }
        @if (meProblem()) { <p class="error" role="alert">{{ meProblem() }}</p> }
        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

        @if (item() && consented()) {
          <p class="note small">Add your photo and the AI dresses you straight away. Your photo is deleted as soon as your look is made.</p>
        }
        <button class="btn push" type="button" [disabled]="!canDress()" (click)="dress()">
          @if (loadingCloth()) { <app-stitch label="" /> Getting the garment } @else { Dress me }
        </button>
        @if (item() && meUrl()) {
          <button class="btn-link small" type="button" style="align-self:center" (click)="removePhoto()">Remove my photo</button>
        }
        <p class="small fine">
          Ask someone to take your photo, or use your phone’s timer.
          @if (!item()) { One clear item of clothing per photo works best. Photos are deleted from our server as soon as your look is made. }
        </p>
      </main>
    } @else {
      <main class="try-screen">
        <div class="top">
          <button class="icon-btn" type="button" (click)="back()" aria-label="Back to your photo"><app-icon name="back" /></button>
          @if (item(); as g) {
            <p class="trying" aria-live="polite"><img [src]="g.src" alt="" /><span><span class="label">Trying on</span>{{ g.alt }}</span></p>
          }
        </div>
        <app-look-maker [source]="source()" (look)="look.set($event)" (ready)="ready.set($event)" />
        @if (ready() && look()) {
          <section class="ticket sheet" aria-label="Your look">
            <button class="btn" type="button" (click)="save()"><app-icon name="download" [size]="20" />Save picture to phone</button>
            @if (item()) {
              <button class="btn btn-outline" type="button" (click)="picking.set(!picking())" [attr.aria-expanded]="picking()">Try another piece</button>
              @if (picking()) { <ng-container *ngTemplateOutlet="picker" /> }
              <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap">
                <a class="btn-link small" routerLink="/">Back to the rail</a>
                <button class="btn-link small" type="button" (click)="finish()">Remove my photo and finish</button>
              </div>
            } @else {
              <button class="btn btn-outline" type="button" (click)="back()">Try other clothes</button>
            }
          </section>
        }
      </main>
    }

    <!-- Other pieces from the rail, for the same photo. -->
    <ng-template #picker>
      <div class="picker" role="group" aria-label="Pick another piece from the rail">
        @for (g of rack(); track g.src) {
          <button type="button" class="pick" [attr.aria-pressed]="g.src === item()?.src" (click)="switchTo(g)">
            <span class="thumb"><img [src]="g.src" alt="" loading="lazy" /></span>
            <span class="pick-name">{{ g.alt }}</span>
          </button>
        }
      </div>
    </ng-template>
  `,
  styles: `
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 4px; }
    .slot { cursor: pointer; padding: 10px 10px 12px; gap: 8px; }
    .rack-slot { cursor: default; }
    .slot.locked { cursor: not-allowed; opacity: .6; }
    .agree { padding: 14px 16px; gap: 8px; }
    .agree-h { margin: 0; font-size: 18px; }
    .agree ul { margin: 0; padding-left: 18px; display: grid; gap: 4px; line-height: 1.35; }
    .check { display: flex; gap: 10px; align-items: flex-start; font-weight: 700; font-size: 15px; line-height: 1.3; cursor: pointer; }
    .check input { width: 22px; height: 22px; flex: none; margin: 0; accent-color: var(--navy); }
    .slot:focus-within .frame { outline: 3px solid var(--navy); outline-offset: 2px; }
    .name { font-family: var(--tag); font-weight: 700; font-size: 22px; line-height: 1; text-align: center; }
    .frame { position: relative; display: grid; place-items: center; aspect-ratio: 3 / 4; border-radius: 12px; overflow: hidden;
             border: 2px dashed var(--brass); background: rgba(255,255,255,.55); }
    .filled .frame { border-style: solid; border-color: transparent; background: #fff; }
    .filled .rail-frame { background: var(--amber); padding: 8px; }
    .frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .frame img.cloth { object-fit: contain; filter: drop-shadow(0 6px 8px rgba(90, 45, 0, .25)); }
    .empty { display: grid; justify-items: center; gap: 8px; padding: 10px; text-align: center; font-size: 14px; line-height: 1.3; font-weight: 600; color: var(--muted); }
    .state { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 24px; font-size: 15px; font-weight: 700; }
    .garment-name { text-align: center; line-height: 1.2; }
    .link { border: 0; background: none; padding: 0; font-size: 14px; font-weight: 700; text-decoration: underline; cursor: pointer; align-self: center; color: inherit; }
    .tick { color: var(--ok); font-weight: 800; }
    .fine { color: var(--muted); text-align: center; }
    .note a { font-weight: 700; }
    .try-screen { min-height: 100dvh; background: #0b0f1e; display: flex; flex-direction: column; gap: 12px; padding-bottom: 16px; }
    .top { padding: 12px; display: flex; align-items: center; gap: 12px; max-width: 480px; width: 100%; margin: 0 auto; }
    .trying { display: flex; align-items: center; gap: 10px; margin: 0; padding: 4px 14px 4px 4px; border-radius: 999px;
              background: var(--ticket); color: var(--navy); font-weight: 800; font-size: 15px; line-height: 1.15; min-width: 0; }
    .trying img { width: 40px; height: 40px; object-fit: contain; border-radius: 50%; background: var(--amber); padding: 3px; flex: none; }
    .trying .label { display: block; font-family: var(--tag); font-size: 14px; font-weight: 700; color: var(--muted); }
    .sheet { width: calc(100% - 24px); max-width: 456px; margin: 0 auto; }
    .picker { display: flex; gap: 10px; overflow-x: auto; padding: 4px 2px 10px; scroll-snap-type: x proximity; scrollbar-width: thin; }
    .pick { flex: none; width: 92px; display: grid; gap: 6px; justify-items: center; align-content: start; padding: 6px; border: 2px solid transparent;
            border-radius: 14px; background: rgba(255,255,255,.7); cursor: pointer; scroll-snap-align: start; color: var(--navy); }
    .pick[aria-pressed='true'] { border-color: var(--navy); background: #fff; }
    .thumb { width: 72px; height: 88px; display: grid; place-items: center; border-radius: 10px; background: var(--amber); }
    .thumb img { max-width: 64px; max-height: 80px; object-fit: contain; }
    .pick-name { font-size: 12px; font-weight: 700; line-height: 1.2; text-align: center; }
  `,
})
export class OwnPage implements OnDestroy {
  private state = inject(AppState);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  readonly meUrl = signal('');
  readonly clothUrl = signal('');
  readonly meState = signal<'empty' | 'checking' | 'ok' | 'bad'>('empty');
  readonly meProblem = signal('');
  readonly error = signal('');
  readonly trying = signal(false);
  readonly ready = signal(false);
  readonly look = signal<Blob | null>(null);
  /** The rail garment being tried on, when opened from the home page. */
  readonly item = signal<ShowcaseGarment | null>(null);
  readonly rack = signal<ShowcaseGarment[]>([]);
  readonly picking = signal(false);
  readonly loadingCloth = signal(false);
  private cloth = signal<Blob | null>(null);
  private tries = 0;
  private name = 'Your clothes';
  readonly source = signal<DressSource | null>(null);
  readonly consented = this.state.consented;
  readonly canDress = computed(() => this.meState() === 'ok' && !!this.cloth() && !this.loadingCloth());

  constructor() {
    warmPose();
    // A photo of you from earlier in this visit is used again.
    const me = this.state.myPhoto();
    if (me) {
      this.setUrl(this.meUrl, me);
      this.meState.set('ok');
    }
    const slug = this.route.snapshot.queryParamMap.get('rack');
    if (slug) {
      void this.openRack(slug);
      return;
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

  private async openRack(slug: string) {
    this.loadingCloth.set(true);
    const list = await loadRack();
    this.rack.set(list);
    const g = list.find((x) => slugOf(x) === slug);
    if (!g) {
      this.loadingCloth.set(false);
      this.error.set('That piece isn’t on the rail any more. Go back and tap another one, or add a photo of your own clothes.');
      return;
    }
    // Already have a photo of you from this visit: go straight on to the try-on.
    if ((await this.useGarment(g)) && this.state.myPhoto() && this.meState() === 'ok') this.dress();
  }

  agree(ev: Event) {
    if ((ev.target as HTMLInputElement).checked) this.state.consent();
  }

  /** Makes a rail garment the clothing to try on: its picture on white, like a product photo. */
  private async useGarment(g: ShowcaseGarment): Promise<boolean> {
    this.loadingCloth.set(true);
    this.error.set('');
    try {
      const res = await fetch(g.src);
      if (!res.ok) throw new Error(String(res.status));
      const photo = await shrink(await res.blob());
      this.item.set(g);
      this.cloth.set(photo);
      this.name = g.alt;
      return true;
    } catch {
      this.error.set('This piece couldn’t be loaded. Check your connection and try again.');
      return false;
    } finally {
      this.loadingCloth.set(false);
    }
  }

  /** Another piece from the rail, on the same photo; dresses again straight away if a look is showing. */
  async switchTo(g: ShowcaseGarment) {
    this.picking.set(false);
    if (g.src === this.item()?.src && !this.trying()) return;
    if (!(await this.useGarment(g))) return;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { rack: slugOf(g) }, replaceUrl: true });
    if (this.trying()) {
      if (this.state.myPhoto()) this.dress();
      else this.back();
    }
  }

  async pickMe(ev: Event) {
    const file = this.take(ev);
    if (!file || !this.consented()) return;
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
    const problem = await checkPerson(photo);
    if (problem) {
      this.meState.set('bad');
      this.meProblem.set(problem);
      this.state.myPhoto.set(null);
      return;
    }
    this.state.myPhoto.set(photo);
    this.meState.set('ok');
    // A rail garment is waiting: only the photo was missing, so carry on.
    if (this.item()) this.dress();
  }

  async pickCloth(ev: Event) {
    const file = this.take(ev);
    if (!file || !this.consented()) return;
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
    const g = this.item();
    // The AI works out what the clothing is and which part of the outfit it replaces.
    this.source.set({
      key: `own-${++this.tries}`,
      name: this.name,
      what: g ? `the ${g.alt.toLowerCase()}` : undefined,
      garment: { photo: cloth },
    });
    this.trying.set(true);
    window.scrollTo(0, 0);
  }

  save() {
    const b = this.look();
    if (b) saveToPhone(b, 'clofit-look.jpg');
  }

  back() {
    this.trying.set(false);
    this.picking.set(false);
    this.source.set(null);
    // The look-maker may have dropped the photo ("Another photo"): ask for it again if so.
    if (!this.state.myPhoto()) {
      this.setUrl(this.meUrl, null);
      this.meState.set('empty');
    }
  }

  /** Forgets the photo of you on this phone; our server never keeps it. */
  removePhoto() {
    this.state.myPhoto.set(null);
    this.setUrl(this.meUrl, null);
    this.meState.set('empty');
    this.meProblem.set('');
  }

  /** Ends the try-on: forgets the photo and goes back to the rail. */
  finish() {
    this.removePhoto();
    void this.router.navigateByUrl('/');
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
