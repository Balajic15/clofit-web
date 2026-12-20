import { Injectable, computed, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { ApiHosts } from './api-hosts';
import type { GarmentSpec } from '../shared/garment-spec';
import type { AgentEvent, CustomerOrder, Garment, Look, Rack, ReadResult, Role, Shop, ShopOrder, Size, TryOnJob, User } from './models';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const TOKEN_KEY = 'clofit.token';
const USER_KEY = 'clofit.user';

/** Talks to the Express API. The Gemini key and the database stay on the server. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  /** Shop tablets keep no login and nothing about customers. */
  readonly tabletMode = signal(false);
  /** AWS first, Render when AWS is unreachable (see api-hosts.ts). */
  private readonly hosts = new ApiHosts(environment.apiBases);
  private readonly token = signal<string | null>(localStorage.getItem(TOKEN_KEY));
  readonly user = signal<User | null>(readUser());
  readonly loggedIn = computed(() => !!this.token() && !!this.user());

  /** Tablet mode sends no login, even if the owner logged in on this device. */
  private authToken(): string | null {
    return this.tabletMode() ? null : this.token();
  }

  url(path: string): string {
    return path.startsWith('http') ? path : this.hosts.current() + path;
  }

  /** `safeToRepeat`: may be sent to the other server when the first fails. Reads always are. */
  private async req<T>(method: string, path: string, body?: unknown, safeToRepeat = false): Promise<T> {
    const headers: Record<string, string> = {};
    const t = this.authToken();
    if (t) headers['Authorization'] = `Bearer ${t}`;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    let res: Response;
    try {
      res = await this.hosts.fetch(path, { method, headers, body: payload }, { retry: method === 'GET' || safeToRepeat, timeoutMs: path === '/garments/read' ? 60_000 : undefined });
    } catch {
      throw new ApiError(0, 'offline', 'Could not reach the server. Check your internet and try again.');
    }
    if (res.status === 401 && t) this.forget();
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new ApiError(res.status, err.error ?? 'error', err.message ?? 'Something went wrong. Please try again.');
    }
    if (res.status === 204) return undefined as T;
    return res.json() as Promise<T>;
  }

  // ---- Accounts ----

  async register(email: string, password: string, role: Role) {
    const out = await this.req<{ token: string; user: User }>('POST', '/auth/register', {
      email,
      password,
      role,
      consentVersion: environment.consentVersion,
      adult: true,
    });
    this.remember(out.token, out.user);
    return out.user;
  }

  async login(email: string, password: string) {
    const out = await this.req<{ token: string; user: User }>('POST', '/auth/login', { email, password }, true);
    this.remember(out.token, out.user);
    return out.user;
  }

  logout() {
    this.forget();
  }

  async deleteAccount() {
    await this.req('DELETE', '/me');
    this.forget();
  }

  private remember(token: string, user: User) {
    this.token.set(token);
    this.user.set(user);
    if (!this.tabletMode()) {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    }
  }

  private forget() {
    this.token.set(null);
    this.user.set(null);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  // ---- Garments ----

  /** Sends the clothing cut-out only. The server does not keep it. */
  readGarment(cutout: Blob) {
    const f = new FormData();
    f.append('cutout', cutout, 'cutout.png');
    return this.req<ReadResult>('POST', '/garments/read', f, true);
  }

  createGarment(input: { name: string; spec: GarmentSpec; tileCm: number; fabric: Blob; photo?: Blob; shop?: { price: number; rack: string; sizes: Size[]; tags: string[] } }) {
    const f = new FormData();
    f.append('data', JSON.stringify({ name: input.name, spec: input.spec, tileCm: input.tileCm, ...(input.shop ? { forShop: true, ...input.shop } : {}) }));
    f.append('fabric', input.fabric, input.fabric.type === 'image/webp' ? 'fabric.webp' : 'fabric.jpg');
    if (input.photo) f.append('photo', input.photo, 'photo.png');
    return this.req<Garment>('POST', '/garments', f);
  }

  listGarments(shop = false) {
    return this.req<Garment[]>('GET', `/garments${shop ? '?shop=1' : ''}`);
  }

  updateGarment(id: string, patch: Partial<Pick<Garment, 'name' | 'spec' | 'price' | 'rack' | 'sizes' | 'tags'>>) {
    return this.req<Garment>('PATCH', `/garments/${id}`, patch);
  }

  deleteGarment(id: string) {
    return this.req<void>('DELETE', `/garments/${id}`);
  }

  // ---- Try-on jobs: the AI runs on the server; the app uploads once, then asks how it is going ----

  private async jobReq<T>(method: string, path: string, opts: { key?: string; idem?: string; body?: FormData; blob?: boolean } = {}): Promise<T> {
    const headers: Record<string, string> = {};
    const t = this.authToken();
    if (t) headers['Authorization'] = `Bearer ${t}`;
    if (opts.key) headers['X-Job-Key'] = opts.key;
    if (opts.idem) headers['Idempotency-Key'] = opts.idem;
    let res: Response;
    try {
      // Every job call is safe to repeat on the other server: starts carry an Idempotency-Key,
      // and jobs live in the shared database.
      res = await this.hosts.fetch(path, { method, headers, body: opts.body }, { retry: true, timeoutMs: opts.body ? 30_000 : undefined });
    } catch {
      throw new ApiError(0, 'offline', 'Could not reach the server. Check your internet and try again.');
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new ApiError(res.status, err.error ?? 'error', err.message ?? 'Something went wrong. Please try again.');
    }
    if (res.status === 204) return undefined as T;
    return (opts.blob ? res.blob() : res.json()) as Promise<T>;
  }

  /** Starts dressing `person` in a shop item (garmentId + the shop's code) or in the user's own cut-out cloth. */
  startTryOn(input: { person: Blob; garmentId?: string; token?: string; garment?: Blob; spec?: GarmentSpec }, idem: string): Promise<TryOnJob> {
    const f = new FormData();
    f.append('person', input.person, 'me.jpg');
    if (input.garmentId) f.append('garmentId', input.garmentId);
    if (input.token) f.append('token', input.token);
    if (input.garment) f.append('garment', input.garment, 'garment.png');
    if (input.spec) f.append('spec', JSON.stringify(input.spec));
    if (this.tabletMode()) f.append('tablet', '1');
    return this.jobReq('POST', '/v1/tryon/jobs', { body: f, idem });
  }

  /** What the server's AI can do now: dressing a photo, and making a 3D preview. Fails closed. */
  async aiStatus(): Promise<{ dress: boolean; model: boolean }> {
    try {
      const s = await this.jobReq<{ dress?: boolean; model?: boolean }>('GET', '/v1/tryon/status');
      return { dress: !!s.dress, model: !!s.model };
    } catch {
      return { dress: false, model: false };
    }
  }

  /** Starts the 3D model of a finished dressed picture (`cutout`: the dressed person, background removed). */
  startModel(dressed: { id: string; key: string }, cutout: Blob): Promise<TryOnJob> {
    const f = new FormData();
    f.append('cutout', cutout, 'cut.png');
    return this.jobReq('POST', `/v1/tryon/jobs/${dressed.id}/model`, { body: f, key: dressed.key });
  }

  job(j: { id: string; key: string }): Promise<TryOnJob> {
    return this.jobReq('GET', `/v1/tryon/jobs/${j.id}`, { key: j.key });
  }

  jobResult(j: { id: string; key: string }): Promise<Blob> {
    return this.jobReq('GET', `/v1/tryon/jobs/${j.id}/result`, { key: j.key, blob: true });
  }

  /** Cancels a job and deletes it and its pictures from the server now. */
  async forgetJob(j: { id: string; key: string }): Promise<void> {
    try {
      await this.jobReq('DELETE', `/v1/tryon/jobs/${j.id}`, { key: j.key });
    } catch (e) {
      // Already gone is fine: the server deletes expired jobs itself.
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    }
  }

  /** The whole-garment picture (shown in saved looks). */
  async garmentPhoto(g: Garment): Promise<Blob> {
    if (!g.photoUrl) throw new ApiError(404, 'no_photo', 'This item has no garment photo yet.');
    const headers: Record<string, string> = {};
    const t = this.authToken();
    if (t) headers['Authorization'] = `Bearer ${t}`;
    let res: Response;
    try {
      res = await this.hosts.fetch(g.photoUrl, { headers }, { retry: true });
    } catch {
      throw new ApiError(0, 'offline', 'The garment photo could not be loaded.');
    }
    if (!res.ok) throw new ApiError(res.status, 'photo', 'The garment photo could not be loaded.');
    return res.blob();
  }

  /** The fabric picture as a Blob. */
  async fabric(g: Garment): Promise<Blob> {
    const headers: Record<string, string> = {};
    const t = this.authToken();
    if (t) headers['Authorization'] = `Bearer ${t}`;
    let res: Response;
    try {
      res = await this.hosts.fetch(g.fabricUrl, { headers }, { retry: true });
    } catch {
      throw new ApiError(0, 'offline', 'The cloth picture could not be loaded.');
    }
    if (!res.ok) throw new ApiError(res.status, 'fabric', 'The cloth picture could not be loaded.');
    return res.blob();
  }

  // ---- Looks ----

  listLooks() {
    return this.req<Look[]>('GET', '/looks');
  }

  saveLook(name: string, garmentIds: string[], rackToken?: string) {
    return this.req<{ id: string }>('POST', '/looks', { name, garmentIds, rackToken });
  }

  deleteLook(id: string) {
    return this.req<void>('DELETE', `/looks/${id}`);
  }

  // ---- Shops ----

  rack(token: string) {
    return this.req<Rack>('GET', `/rack/${encodeURIComponent(token)}`);
  }

  createShop(name: string) {
    return this.req<Shop>('POST', '/shops', { name });
  }

  myShop() {
    return this.req<Shop>('GET', '/shops/me');
  }

  replaceQr() {
    return this.req<Shop>('POST', '/shops/me/qr');
  }

  shopOrders(shopId: string) {
    return this.req<ShopOrder[]>('GET', `/shops/${shopId}/orders`);
  }

  answerOrder(id: string, status: 'accepted' | 'declined' | 'collected') {
    return this.req<ShopOrder>('PATCH', `/orders/${id}`, { status });
  }

  sendOrder(input: { token: string; garmentId: string; size: Size; customerName: string; customerPhone: string; requestId: string }) {
    // Safe to repeat: the requestId makes a second send return the same order.
    return this.req<CustomerOrder & { key: string }>('POST', '/orders', input, true);
  }

  getOrder(id: string, key: string) {
    return this.req<CustomerOrder>('GET', `/orders/${id}?key=${encodeURIComponent(key)}`);
  }

  cancelOrder(id: string, key: string) {
    return this.req<CustomerOrder>('PATCH', `/orders/${id}`, { status: 'cancelled', key });
  }

  // ---- Agent ----

  /** Streams the agent's events as they arrive. */
  async *agent(body: { message?: string; rackToken?: string; attachment?: { data: string }; confirm?: { id: string; yes: boolean } }): AsyncGenerator<AgentEvent> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const t = this.authToken();
    if (t) headers['Authorization'] = `Bearer ${t}`;
    let res: Response;
    try {
      res = await this.hosts.fetch('/agent/messages', { method: 'POST', headers, body: JSON.stringify(body) }, { retry: false, timeoutMs: 30_000 });
    } catch {
      yield { type: 'error', message: 'Could not reach the server. Try again.' };
      return;
    }
    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => ({}));
      yield { type: 'error', message: err.message ?? 'The helper is not answering right now.' };
      return;
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) yield JSON.parse(line) as AgentEvent;
      }
    }
  }
}

function readUser(): User | null {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null');
  } catch {
    return null;
  }
}
