import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AppState } from '../core/state';
import { MirrorService } from '../mirror/mirror.service';
import { Icon } from '../ui/icons';
import { MirrorView, saveToPhone } from '../ui/mirror-view';

/** "Your cloth on you": the live mirror, or photo mode on a full-body photo that never leaves the phone. */
@Component({
  selector: 'app-own-try',
  imports: [Icon, MirrorView],
  template: `
    <main class="mirror-screen" [class.split]="pinned()">
      @if (pinned()) {
        <figure class="pinned"><img [src]="pinned()" alt="The look you pinned to compare" /><figcaption>Pinned</figcaption></figure>
      }
      <div class="live">
        @if (mode() === 'live' || photo()) {
          <app-mirror-view #view [source]="mode() === 'live' ? 'camera' : photo()" (ready)="wear()" (failed)="error.set($event)" />
        } @else {
          <div class="choose">
            <p class="lead" style="color:#fff">Choose a full-body photo of yourself. It stays on this phone.</p>
            <label class="btn btn-light" style="cursor:pointer">Take a photo
              <input type="file" accept="image/*" capture="user" class="sr-only" (change)="pickPhoto($event)" />
            </label>
            <label class="btn btn-outline" style="cursor:pointer;color:#fff;border-color:#fff">Choose from my photos
              <input type="file" accept="image/*" class="sr-only" (change)="pickPhoto($event)" />
            </label>
          </div>
        }
      </div>

      <div class="top">
        <button class="icon-btn" type="button" (click)="back()" aria-label="Back"><app-icon name="back" /></button>
        <div class="row">
          <button class="pill" type="button" (click)="pin()" [attr.aria-pressed]="!!pinned()"><app-icon name="split" [size]="18" />{{ pinned() ? 'Unpin' : 'Compare' }}</button>
          <button class="pill" type="button" (click)="snap()"><app-icon name="download" [size]="18" />Snapshot</button>
        </div>
      </div>

      <section class="ticket sheet" aria-label="This look">
        <h1 class="h-m">{{ item()?.name ?? 'Your own cloth' }}</h1>
        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        @if (saved()) {
          <p class="body" role="status" style="font-weight:600">Saved in your looks. Only the cloth is kept, not your video.</p>
        } @else {
          <button class="btn" type="button" [disabled]="saving()" (click)="save()">Save this look</button>
        }
        <div class="row">
          <button class="btn btn-outline grow" type="button" (click)="router.navigateByUrl('/own')">Try another photo</button>
          <button class="btn btn-outline grow" type="button" (click)="switchMode()">{{ mode() === 'live' ? 'Photo mode' : 'Live mirror' }}</button>
        </div>
      </section>
    </main>
  `,
  styles: `
    .mirror-screen { position: relative; height: 100dvh; overflow: hidden; background: #0b0f1e; display: flex; }
    .live { position: relative; flex: 1; }
    .split .live, .pinned { flex: 1 1 50%; }
    .pinned { margin: 0; position: relative; background: #000; }
    .pinned img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .pinned figcaption { position: absolute; left: 10px; top: 76px; background: #fff3d6; border-radius: 10px; padding: 4px 8px; font-weight: 700; }
    .top { position: absolute; left: 12px; right: 12px; top: 12px; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .sheet { position: absolute; left: 12px; right: 12px; bottom: 12px; max-width: 456px; margin: 0 auto; }
    .choose { position: absolute; inset: 0; display: grid; place-content: center; gap: 16px; padding: 24px; text-align: center; }
  `,
})
export class OwnTryPage {
  readonly router = inject(Router);
  private route = inject(ActivatedRoute);
  private state = inject(AppState);
  private api = inject(ApiService);
  private mirror = inject(MirrorService);
  private view = viewChild<MirrorView>('view');

  readonly mode = signal<'live' | 'photo'>(this.route.snapshot.queryParamMap.get('mode') === 'photo' ? 'photo' : 'live');
  readonly photo = signal<Blob | null>(null);
  readonly item = computed(() => this.state.ownWearable());
  readonly error = signal('');
  readonly saving = signal(false);
  readonly saved = signal(!!this.state.ownWearable()?.garmentId);
  readonly pinned = signal<string | null>(null);

  constructor() {
    if (!this.state.ownWearable()) void this.router.navigateByUrl('/own');
  }

  async wear() {
    const w = this.item();
    if (!w) return;
    try {
      await this.mirror.wear(w.spec, w.cloth, { tileCm: w.tileCm });
    } catch {
      // The mirror shows its own message.
    }
  }

  pickPhoto(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (f) this.photo.set(f);
  }

  switchMode() {
    this.mode.set(this.mode() === 'live' ? 'photo' : 'live');
    this.photo.set(null);
    void this.router.navigate([], { queryParams: { mode: this.mode() }, replaceUrl: true });
  }

  async save() {
    const w = this.item();
    if (!w) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const g = w.garmentId ? { id: w.garmentId } : await this.api.createGarment({ name: w.name, spec: w.spec, tileCm: w.tileCm, fabric: w.cloth });
      await this.api.saveLook(w.name, [g.id]);
      this.state.ownWearable.set({ ...w, garmentId: g.id });
      this.saved.set(true);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }

  async snap() {
    const b = await this.view()?.snapshot();
    if (b) saveToPhone(b, `clofit-look-${Date.now()}.jpg`);
  }

  async pin() {
    if (this.pinned()) {
      URL.revokeObjectURL(this.pinned()!);
      this.pinned.set(null);
      return;
    }
    const b = await this.view()?.snapshot();
    if (b) this.pinned.set(URL.createObjectURL(b));
  }

  back() {
    void this.router.navigateByUrl('/own');
  }
}
