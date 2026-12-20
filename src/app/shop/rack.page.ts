import { NgTemplateOutlet } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { rupees, type Garment, type Rack } from '../core/models';
import { RackService } from '../core/rack.service';
import { AppState } from '../core/state';
import { idleTimer } from '../ui/idle';
import type { Shape } from '../shared/garment-spec';
import { AskBox } from '../ui/ask-box';
import { GarmentArt } from '../ui/garment-art';
import { Icon } from '../ui/icons';
import { Stitch } from '../ui/loader';

const SECTIONS: { shape: Shape; title: string; bg: string }[] = [
  { shape: 'kurta', title: 'Kurtas', bg: 'var(--amber)' },
  { shape: 'dress', title: 'Dresses', bg: 'var(--pink)' },
  { shape: 'shirt', title: 'Shirts and T-shirts', bg: 'var(--sky)' },
  { shape: 'trousers', title: 'Trousers', bg: 'var(--mint)' },
];

/** One shop's clothes list, opened from its QR code (or on the shop's tablet). */
@Component({
  selector: 'app-rack',
  imports: [NgTemplateOutlet, RouterLink, AskBox, GarmentArt, Icon, Stitch],
  template: `
    <main class="wrap">
      <header class="head" [style.background]="sections()[0]?.bg ?? 'var(--amber)'">
        <div class="row">
          @if (!tablet()) { <a class="icon-btn" routerLink="/" aria-label="Back"><app-icon name="back" /></a> }
          <h1 class="h-m grow">{{ rack()?.shop?.name ?? 'Clothes list' }}</h1>
          @if (!tablet()) { <a class="icon-btn" routerLink="/requests" aria-label="My requests"><app-icon name="receipt" /></a> }
        </div>
        @if (tablet()) { <p class="lead">Tap anything to try it on with one photo of yourself.</p> }
        <app-ask-box [rackToken]="token()" (items)="found.set($event)" (wear)="open($event)" />
      </header>

      @if (error()) { <p class="error" role="alert" style="margin:16px">{{ error() }}</p> }
      @if (!rack() && !error()) { <app-stitch [size]="18" label="Loading the clothes" style="margin:24px auto" /> }

      @if (found().length) {
        <section class="band" style="background:#fff3d6">
          <h2 class="h-m band-title">For you</h2>
          <div class="rail">
            @for (g of found(); track g.id) { <ng-container [ngTemplateOutlet]="hangerTpl" [ngTemplateOutletContext]="{ $implicit: g }" /> }
          </div>
        </section>
      }

      @for (s of sections(); track s.shape) {
        <section class="band" [style.background]="s.bg">
          <h2 class="h-m band-title">{{ s.title }}</h2>
          <div class="rail">
            @for (g of s.items; track g.id) { <ng-container [ngTemplateOutlet]="hangerTpl" [ngTemplateOutletContext]="{ $implicit: g }" /> }
          </div>
        </section>
      }
      @if (rack() && !rack()!.items.length) { <p class="lead" style="padding:20px;color:#fff">This shop has not added any clothes yet.</p> }

      <ng-template #hangerTpl let-g>
        <button class="hanger" type="button" (click)="open(g)" [attr.aria-label]="'Try on ' + g.name + ', ' + price(g.price)">
          <app-garment-art [spec]="g.spec" [fabric]="api.url(g.fabricUrl)" [tileCm]="g.tileCm" />
          <span class="tag" aria-hidden="true">{{ price(g.price) }}</span>
          <span class="hanger-name">{{ g.name }}</span>
        </button>
      </ng-template>
    </main>
  `,
  styles: `
    .wrap { max-width: 720px; margin: 0 auto; min-height: 100dvh; background: var(--navy); }
    .head { padding: 16px; display: flex; flex-direction: column; gap: 12px; }
    .band { padding: 14px 0 8px; }
    .band-title { margin: 0 16px; }
  `,
})
export class RackPage implements OnInit, OnDestroy {
  readonly api = inject(ApiService);
  private racks = inject(RackService);
  private router = inject(Router);
  private state = inject(AppState);
  private idle?: ReturnType<typeof idleTimer>;
  readonly token = input.required<string>();
  readonly tablet = input(false);
  readonly rack = signal<Rack | null>(null);
  readonly found = signal<Garment[]>([]);
  readonly error = signal('');
  readonly price = rupees;
  readonly sections = computed(() =>
    SECTIONS.map((s) => ({ ...s, items: (this.rack()?.items ?? []).filter((g) => g.spec.shape === s.shape) })).filter((s) => s.items.length),
  );

  ngOnInit() {
    if (this.tablet()) {
      this.api.tabletMode.set(true);
      // After a minute untouched, forget the last customer.
      this.idle = idleTimer(60_000, () => {
        this.state.clearVisit();
        this.found.set([]);
        window.scrollTo(0, 0);
      });
    }
    this.racks.rack(this.token(), true).then(
      (r) => this.rack.set(r),
      (e) => this.error.set(e.status === 404 ? 'This code no longer works. Ask the shop for its new code.' : e.message),
    );
  }

  ngOnDestroy() {
    this.idle?.stop();
  }

  open(g: Garment) {
    const base = this.tablet() ? '/tablet' : '/r';
    void this.router.navigate([base, this.token(), 'try', g.id]);
  }
}
