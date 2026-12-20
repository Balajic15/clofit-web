import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiError, ApiService } from '../core/api.service';
import { rupees, type Garment, type Shop, type ShopOrder } from '../core/models';
import { GarmentArt } from '../ui/garment-art';
import { Icon } from '../ui/icons';

const STATUS_WORD: Record<ShopOrder['status'], string> = {
  sent: 'New', accepted: 'Accepted', declined: 'Not available', collected: 'Collected', cancelled: 'Cancelled by customer',
};

/** The shop's order requests (new first), its rail of items, and shop setup. */
@Component({
  selector: 'app-orders',
  imports: [FormsModule, RouterLink, GarmentArt, Icon],
  template: `
    <main class="screen bg-steel">
      <div class="row">
        <a class="icon-btn" routerLink="/" aria-label="Back"><app-icon name="back" /></a>
        <div class="grow">
          <h1 class="h-m" style="font-size:30px">{{ shop() ? 'Order requests' : 'Your shop' }}</h1>
          @if (shop()) { <p class="small">{{ shop()!.name }}</p> }
        </div>
      </div>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

      @if (needsShop()) {
        <form class="stack" (submit)="$event.preventDefault(); create()">
          <p class="lead">Name your shop. Customers see it at the top of your clothes list.</p>
          <label class="field">Shop name <input name="shopName" [(ngModel)]="shopName" maxlength="80" required /></label>
          <button class="btn" type="submit" [disabled]="!shopName.trim()">Create my shop</button>
        </form>
      }

      @if (shop()) {
        @if (!newOrders().length) { <p class="lead" style="margin-top:8px">No new requests right now.</p> }
        <ul class="list" aria-live="polite">
          @for (o of newOrders(); track o.id) {
            <li class="ticket amber">
              <p class="body" style="font-weight:700">{{ o.customerName }} · <a [href]="'tel:' + o.customerPhone">{{ o.customerPhone }}</a></p>
              <h2 class="h-s" style="font-size:23px">{{ o.name }}</h2>
              <p class="body" style="font-weight:600">Size {{ o.size }}, rack {{ o.rack || '–' }}, {{ price(o.price) }}</p>
              <div class="two">
                <button class="btn" type="button" (click)="answer(o, 'accepted')">Accept</button>
                <button class="btn btn-outline" type="button" (click)="answer(o, 'declined')">Not available</button>
              </div>
            </li>
          }
        </ul>
        @if (otherOrders().length) {
          <h2 class="h-s" style="margin-top:12px">Earlier</h2>
          <ul class="list">
            @for (o of otherOrders(); track o.id) {
              <li class="line">
                <div class="grow">
                  <p class="body" style="font-weight:700">{{ o.name }}, {{ o.size }}</p>
                  <p class="small">{{ o.customerName }}, rack {{ o.rack || '–' }}</p>
                </div>
                @if (o.status === 'accepted') {
                  <button class="pill" type="button" style="background:var(--navy);color:#fff" (click)="answer(o, 'collected')">Mark collected</button>
                } @else {
                  <span class="small" [style.color]="o.status === 'collected' ? 'var(--muted)' : 'var(--ok)'">{{ words[o.status] }}</span>
                }
              </li>
            }
          </ul>
        }

        <h2 class="h-s" style="margin-top:16px">On your rail</h2>
        @if (!items().length) { <p class="body">Nothing yet. Add your first item.</p> }
        <div class="rail" style="margin:0 -20px;padding-left:20px">
          @for (g of items(); track g.id) {
            <div class="hanger">
              <app-garment-art [spec]="g.spec" [fabric]="fabricUrls()[g.id] ?? null" [tileCm]="g.tileCm" />
              <span class="tag" aria-hidden="true">{{ price(g.price) }}</span>
              <span class="hanger-name">{{ g.name }} · rack {{ g.rack }}</span>
              <button class="btn-link" type="button" (click)="remove(g)">{{ confirmDelete() === g.id ? 'Tap again to remove' : 'Remove' }}</button>
            </div>
          }
        </div>

        <div class="push stack">
          <a class="btn" routerLink="/shop/add">Add an item</a>
          <div class="row">
            <a class="btn btn-outline grow" routerLink="/shop/qr"><app-icon name="qr" [size]="20" />Shop code</a>
            <a class="btn btn-outline grow" [routerLink]="['/tablet', shop()!.qrToken]"><app-icon name="tablet" [size]="20" />Shop tablet</a>
          </div>
          <button class="btn-link" type="button" (click)="api.logout(); router.navigateByUrl('/')">Log out</button>
        </div>
      }
    </main>
  `,
  styles: `
    .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .two .btn { min-height: 54px; font-size: 18px; }
    .line { border-radius: 18px; background: #fff; padding: 12px 16px; display: flex; align-items: center; gap: 14px; }
  `,
})
export class OrdersPage implements OnInit, OnDestroy {
  readonly api = inject(ApiService);
  readonly router = inject(Router);
  readonly shop = signal<Shop | null>(null);
  readonly needsShop = signal(false);
  readonly orders = signal<ShopOrder[]>([]);
  readonly items = signal<Garment[]>([]);
  readonly fabricUrls = signal<Record<string, string>>({});
  readonly error = signal('');
  readonly confirmDelete = signal<string | null>(null);
  readonly price = rupees;
  readonly words = STATUS_WORD;
  readonly newOrders = computed(() => this.orders().filter((o) => o.status === 'sent'));
  readonly otherOrders = computed(() => this.orders().filter((o) => o.status !== 'sent').slice(0, 30));
  shopName = '';
  private timer?: ReturnType<typeof setInterval>;

  async ngOnInit() {
    try {
      this.shop.set(await this.api.myShop());
      await Promise.all([this.loadOrders(), this.loadItems()]);
      // New requests show up without a refresh.
      this.timer = setInterval(() => void this.loadOrders(), 10_000);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) this.needsShop.set(true);
      else this.error.set((e as Error).message);
    }
  }

  async create() {
    try {
      this.shop.set(await this.api.createShop(this.shopName.trim()));
      this.needsShop.set(false);
      this.timer = setInterval(() => void this.loadOrders(), 10_000);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  private async loadOrders() {
    const s = this.shop();
    if (s) this.orders.set(await this.api.shopOrders(s.id).catch(() => this.orders()));
  }

  private async loadItems() {
    const items = await this.api.listGarments(true);
    this.items.set(items);
    for (const g of items) {
      this.api.fabric(g).then((b) => this.fabricUrls.update((u) => ({ ...u, [g.id]: URL.createObjectURL(b) })), () => undefined);
    }
  }

  async answer(o: ShopOrder, status: 'accepted' | 'declined' | 'collected') {
    try {
      const updated = await this.api.answerOrder(o.id, status);
      this.orders.update((list) => list.map((x) => (x.id === o.id ? updated : x)));
    } catch (e) {
      this.error.set((e as Error).message);
      void this.loadOrders();
    }
  }

  async remove(g: Garment) {
    if (this.confirmDelete() !== g.id) {
      this.confirmDelete.set(g.id);
      return;
    }
    this.confirmDelete.set(null);
    await this.api.deleteGarment(g.id);
    this.items.update((list) => list.filter((x) => x.id !== g.id));
  }

  ngOnDestroy() {
    clearInterval(this.timer);
    for (const u of Object.values(this.fabricUrls())) URL.revokeObjectURL(u);
  }
}
