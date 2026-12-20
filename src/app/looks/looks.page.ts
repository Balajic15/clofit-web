import { Component, OnDestroy, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import type { Look } from '../core/models';
import { AppState } from '../core/state';
import { GarmentArt } from '../ui/garment-art';
import { Icon } from '../ui/icons';
import { Stitch } from '../ui/loader';

/** Saved looks: reopen a garment later. Only the cloth was kept. */
@Component({
  selector: 'app-looks',
  imports: [RouterLink, GarmentArt, Icon, Stitch],
  template: `
    <main class="screen bg-sky">
      <div class="row">
        <a class="icon-btn" routerLink="/" aria-label="Back"><app-icon name="back" /></a>
        <h1 class="h-l grow">Saved looks</h1>
      </div>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      @if (looks() === null) { <app-stitch [size]="18" label="Loading your looks" style="margin:24px auto" /> }
      @else if (!looks()!.length) {
        <h2 class="h-m" style="margin-top:60px">Nothing saved yet</h2>
        <p class="lead">Try your own cloth, then tap “Save this look”.</p>
      }
      <ul class="list">
        @for (l of looks() ?? []; track l.id) {
          <li class="ticket">
            <div class="row">
              @for (g of l.garments; track g.id) {
                <app-garment-art [spec]="g.spec" [fabric]="urls()[g.id] ?? null" [tileCm]="g.tileCm" [width]="64" />
              }
              <div class="grow">
                <h2 class="h-s">{{ l.name }}</h2>
                <p class="small">{{ date(l.createdAt) }}</p>
              </div>
            </div>
            <div class="row">
              <button class="btn grow" type="button" [disabled]="!l.garments.length" (click)="open(l)">Try it on</button>
              <button class="icon-btn" type="button" (click)="remove(l)" [attr.aria-label]="'Delete ' + l.name"><app-icon name="trash" /></button>
            </div>
          </li>
        }
      </ul>
      <div class="push stack">
        <a class="btn" routerLink="/own">Try my own cloth</a>
        <button class="btn-link" type="button" (click)="api.logout(); router.navigateByUrl('/')">Log out</button>
        <button class="btn-link" type="button" (click)="deleteAccount()">Delete my account and everything in it</button>
      </div>
    </main>
  `,
  styles: `.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }`,
})
export class LooksPage implements OnDestroy {
  readonly api = inject(ApiService);
  readonly router = inject(Router);
  private state = inject(AppState);
  readonly looks = signal<Look[] | null>(null);
  readonly urls = signal<Record<string, string>>({});
  readonly error = signal('');

  constructor() {
    void this.load();
  }

  private async load() {
    try {
      const looks = await this.api.listLooks();
      this.looks.set(looks);
      for (const g of looks.flatMap((l) => l.garments)) {
        this.api.fabric(g).then((b) => this.urls.update((u) => ({ ...u, [g.id]: URL.createObjectURL(b) })), () => undefined);
      }
    } catch (e) {
      this.error.set((e as Error).message);
      this.looks.set([]);
    }
  }

  date(iso: string) {
    return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }

  async open(l: Look) {
    const g = l.garments[0]!;
    try {
      if (!g.hasPhoto) throw new Error('This look was saved before photo try-ons. Add the cloth again to try it on.');
      const [cloth, photo] = await Promise.all([this.api.fabric(g), this.api.garmentPhoto(g)]);
      this.state.ownWearable.set({ name: g.name, spec: g.spec, cloth, tileCm: g.tileCm, garmentId: g.id, photo });
      void this.router.navigate(['/own']);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async remove(l: Look) {
    await this.api.deleteLook(l.id);
    this.looks.update((ls) => (ls ?? []).filter((x) => x.id !== l.id));
  }

  async deleteAccount() {
    // A two-step check without a browser dialog.
    if (this.error() !== 'Tap again to delete your account, looks and clothes for good.') {
      this.error.set('Tap again to delete your account, looks and clothes for good.');
      return;
    }
    await this.api.deleteAccount();
    void this.router.navigateByUrl('/');
  }

  ngOnDestroy() {
    for (const u of Object.values(this.urls())) URL.revokeObjectURL(u);
  }
}
