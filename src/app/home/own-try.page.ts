import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AppState } from '../core/state';
import { DressSource, LookMaker } from '../spin/look-maker';
import { Icon } from '../ui/icons';

/** "Your cloth on you": your full-body photo dressed in your own cloth by AI, in 360°. No live camera. */
@Component({
  selector: 'app-own-try',
  imports: [Icon, LookMaker],
  template: `
    <main class="try-screen">
      <div class="top">
        <button class="icon-btn" type="button" (click)="back()" aria-label="Back"><app-icon name="back" /></button>
      </div>
      @if (source()) {
        <app-look-maker [source]="source()" (ready)="made.set($event)" />
      }
      <!-- Saving is offered only once there is a look to save. -->
      @if (made()) {
        <section class="ticket sheet" aria-label="This look">
          <h1 class="h-m">{{ item()?.name ?? 'Your own cloth' }}</h1>
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          @if (saved()) {
            <p class="body" role="status" style="font-weight:600">Saved in your looks. Only the cloth is kept, never your photo.</p>
          } @else {
            <button class="btn" type="button" [disabled]="saving()" (click)="save()">Save this look</button>
          }
        </section>
      }
    </main>
  `,
  styles: `
    .try-screen { min-height: 100dvh; background: #0b0f1e; display: flex; flex-direction: column; gap: 12px; padding-bottom: 16px; }
    .top { padding: 12px; }
    .sheet { width: calc(100% - 24px); max-width: 456px; margin: 0 auto; }
  `,
})
export class OwnTryPage {
  readonly router = inject(Router);
  private state = inject(AppState);
  private api = inject(ApiService);

  readonly item = computed(() => this.state.ownWearable());
  readonly error = signal('');
  readonly saving = signal(false);
  readonly made = signal(false);
  readonly saved = signal(!!this.state.ownWearable()?.garmentId);
  readonly source = computed<DressSource | null>(() => {
    const w = this.item();
    const photo = w?.photo;
    if (!w || !photo) return null;
    return {
      key: w.garmentId ?? 'own',
      name: w.name,
      spec: w.spec,
      dressOnServer: (person) => this.api.hfStep('dress', { person, garment: photo, spec: w.spec }),
      garmentPhoto: async () => photo,
    };
  });

  constructor() {
    if (!this.state.ownWearable()?.photo) void this.router.navigateByUrl('/own');
  }

  async save() {
    const w = this.item();
    if (!w) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const g = w.garmentId ? { id: w.garmentId } : await this.api.createGarment({ name: w.name, spec: w.spec, tileCm: w.tileCm, fabric: w.cloth, photo: w.photo && w.photo.size < 1_400_000 ? w.photo : undefined });
      await this.api.saveLook(w.name, [g.id]);
      this.state.ownWearable.set({ ...w, garmentId: g.id });
      this.saved.set(true);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }

  back() {
    void this.router.navigateByUrl('/own');
  }
}
