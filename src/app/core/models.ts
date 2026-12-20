import type { GarmentSpec } from '../shared/garment-spec';

export type Role = 'user' | 'shop';
export type Size = 'XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL';
export const SIZES: Size[] = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

export interface User {
  id: string;
  email: string;
  role: Role;
}

export interface Garment {
  id: string;
  name: string;
  spec: GarmentSpec;
  tileCm: number;
  fabricUrl: string;
  /** The shop kept the whole-garment picture, for realistic try-on. */
  hasPhoto?: boolean;
  /** Where to fetch that picture (for a shop visitor, with the shop's code in it). */
  photoUrl?: string;
  shopId?: string;
  price?: number;
  rack?: string;
  sizes?: Size[];
  tags?: string[];
}

export interface Rack {
  shop: { id: string; name: string };
  items: Garment[];
}

export interface Shop {
  id: string;
  name: string;
  qrToken: string;
}

export type OrderStatus = 'sent' | 'accepted' | 'declined' | 'collected' | 'cancelled';

export interface CustomerOrder {
  id: string;
  garmentId: string;
  name: string;
  size: Size;
  price: number;
  rack: string;
  status: OrderStatus;
  shopName: string;
  createdAt: string;
  key?: string;
}

export interface ShopOrder {
  id: string;
  garmentId: string;
  name: string;
  size: Size;
  price: number;
  rack: string;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  createdAt: string;
}

export interface Look {
  id: string;
  name: string;
  createdAt: string;
  garments: Garment[];
}

/** couldNotRead: the AI was busy or failed, so `spec` is a blank for the user to fill in. */
export type ReadResult = { spec: GarmentSpec; needsConfirmation: boolean; couldNotRead?: boolean } | { notSupported: string; message: string };

export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string }
  | { type: 'items'; items: Garment[] }
  | { type: 'wear'; garment: Garment }
  | { type: 'spec'; spec: GarmentSpec }
  | { type: 'not_supported'; code: string }
  | { type: 'confirm'; id: string; tool: 'save_look'; name: string; garmentIds: string[] }
  | { type: 'saved'; lookId: string }
  | { type: 'error'; message: string }
  | { type: 'done' };

export function rupees(n: number | undefined): string {
  return n === undefined ? '' : '₹' + n.toLocaleString('en-IN');
}

/** A try-on step running on the server (see the API's jobs/routes.ts). `key` comes only when it is started. */
export interface TryOnJob {
  id: string;
  key?: string;
  kind: 'dress' | 'model';
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  stage: 'waiting' | 'dressing' | 'modelling' | 'retrying' | 'done';
  /** Place in the queue while waiting (1 = next). */
  position?: number;
  error?: { code: string; message: string };
  result?: { url: string; mime: string; provider: string };
  expiresAt: string;
}
