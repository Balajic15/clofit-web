import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { rupees, type CustomerOrder } from '../core/models';
import { AppState } from '../core/state';
import { Icon } from '../ui/icons';
import { Stitch } from '../ui/loader';

const HEAD: Record<CustomerOrder['status'], string> = {
  sent: 'Waiting for the shop',
  accepted: 'It is ready for you',
  declined: 'Not available right now',
  collected: 'Collected',
  cancelled: 'Cancelled',
};

/** The customer's order requests and the shop's answers. */
@Component({
  selector: 'app-requests',
  imports: [Icon, Stitch],
  template: `
    <main class="screen bg-pink">
      <div class="row">
        <button class="icon-btn" type="button" (click)="back()" aria-label="Back"><app-icon name="back" /></button>
        <h1 class="h-l grow">My requests</h1>
      </div>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      @if (orders() === null) { <app-stitch [size]="18" label="Loading your requests" style="margin:24px auto" /> }
      @else if (!orders()!.length) {
        <div style="margin-top:90px">
          <h2 class="h-l">Nothing here yet</h2>
          <p class="lead" style="margin-top:10px">Try something on. If you like it, send the shop an order request.</p>
        </div>
      }
      <ul class="list" aria-live="polite">
        @for (o of orders() ?? []; track o.id) {
          <li class="ticket">
            <div>
              <h2 class="h-s" style="font-size:23px">{{ o.name }}</h2>
              <p class="body" style="font-weight:600;margin:6px 0 10px">Size {{ o.size }}</p>
              <span class="price">{{ price(o.price) }}</span>
            </div>
            <div class="rule">
              <p class="h-s">{{ head[o.status] }}</p>
              <p class="body" style="margin-top:6px">{{ text(o) }}</p>
            </div>
            @if (o.status === 'sent') {
              <button class="btn btn-outline" type="button" (click)="cancel(o)">Cancel this request</button>
            }
          </li>
        }
      </ul>
      <button class="btn push" type="button" (click)="back()">Keep trying clothes</button>
    </main>
  `,
  styles: `.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }`,
})
export class RequestsPage implements OnInit, OnDestroy {
  private api = inject(ApiService);
  private state = inject(AppState);
  private router = inject(Router);
  readonly orders = signal<CustomerOrder[] | null>(null);
  readonly error = signal('');
  readonly head = HEAD;
  readonly price = rupees;
  private timer?: ReturnType<typeof setInterval>;

  ngOnInit() {
    void this.load();
    // Check for the shop's answer every 15 seconds.
    this.timer = setInterval(() => void this.load(), 15_000);
  }

  private async load() {
    const sent = this.state.sentOrders();
    const results = await Promise.allSettled(sent.map((s) => this.api.getOrder(s.id, s.key).then((o) => ({ ...o, key: s.key }))));
    this.orders.set(results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])));
  }

  text(o: CustomerOrder): string {
    switch (o.status) {
      case 'sent': return `${o.shopName} will accept it or tell you it is not available.`;
      case 'accepted': return `Collect it at ${o.shopName}${o.rack ? `, rack ${o.rack}` : ''}. Pay at the shop.`;
      case 'declined': return `${o.shopName} does not have this size today. Try another one.`;
      case 'collected': return 'Enjoy it.';
      default: return 'You cancelled this request.';
    }
  }

  async cancel(o: CustomerOrder) {
    try {
      const updated = await this.api.cancelOrder(o.id, o.key!);
      this.orders.update((list) => (list ?? []).map((x) => (x.id === o.id ? { ...updated, key: o.key } : x)));
    } catch (e) {
      this.error.set((e as Error).message);
      void this.load();
    }
  }

  back() {
    history.length > 1 ? history.back() : void this.router.navigateByUrl('/');
  }

  ngOnDestroy() {
    clearInterval(this.timer);
  }
}
