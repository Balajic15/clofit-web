import { Injectable, inject, signal } from '@angular/core';
import type { CutOut } from '../cloth/cut-out';
import type { GarmentSpec } from '../shared/garment-spec';
import { ApiService } from './api.service';
import type { CustomerOrder } from './models';

const CONSENT_KEY = 'clofit.consent';
const ORDERS_KEY = 'clofit.orders';

/** A garment ready to try on: details, its fabric picture and its cut-out. */
export interface Wearable {
  name: string;
  spec: GarmentSpec;
  cloth: Blob;
  tileCm: number;
  /** The cut-out of the whole garment, for dressing the photo. */
  photo?: Blob;
  /** Set once saved, or for a shop item. */
  garmentId?: string;
}

/** What the app holds in memory between screens. Photos and cut-outs never leave this. */
@Injectable({ providedIn: 'root' })
export class AppState {
  private api = inject(ApiService);

  /** The photo consent screen was accepted in this browser session. */
  readonly consented = signal(sessionStorage.getItem(CONSENT_KEY) === '1');

  /** The photo flow at home: cut-out, then the agent's reading, then the cloth. */
  readonly ownCut = signal<CutOut | null>(null);
  readonly ownSpec = signal<GarmentSpec | null>(null);
  readonly ownWearable = signal<Wearable | null>(null);
  /** The shopper's full-body photo for this visit, so each garment needs no new photo. Never stored. */
  readonly myPhoto = signal<Blob | null>(null);

  /** Order requests sent from this phone, so "My requests" can show the answers. */
  readonly sentOrders = signal<{ id: string; key: string }[]>(this.api.tabletMode() ? [] : readOrders());
  /** Name and phone for order requests, held for this visit only. */
  readonly customer = signal<{ name: string; phone: string } | null>(null);
  /** Last order the customer saw, keyed by garment and size, to show "Request sent". */
  readonly lastOrder = signal<CustomerOrder | null>(null);

  consent() {
    this.consented.set(true);
    if (!this.api.tabletMode()) sessionStorage.setItem(CONSENT_KEY, '1');
  }

  rememberOrder(id: string, key: string) {
    const list = [{ id, key }, ...this.sentOrders().filter((o) => o.id !== id)].slice(0, 30);
    this.sentOrders.set(list);
    if (!this.api.tabletMode()) localStorage.setItem(ORDERS_KEY, JSON.stringify(list));
  }

  /** Shop tablet reset: forget everything about the last customer. */
  clearVisit() {
    this.consented.set(false);
    sessionStorage.removeItem(CONSENT_KEY);
    this.customer.set(null);
    this.lastOrder.set(null);
    this.sentOrders.set([]);
    this.ownCut.set(null);
    this.ownSpec.set(null);
    this.ownWearable.set(null);
    this.myPhoto.set(null);
  }
}

function readOrders(): { id: string; key: string }[] {
  try {
    const v = JSON.parse(localStorage.getItem(ORDERS_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((o) => typeof o?.id === 'string' && typeof o?.key === 'string') : [];
  } catch {
    return [];
  }
}
