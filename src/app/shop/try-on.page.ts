import { Component, OnDestroy, computed, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { rupees, type Garment, type Rack, type Size } from '../core/models';
import { RackService } from '../core/rack.service';
import { AppState } from '../core/state';
import { idleTimer, watchForRaisedHand } from '../gesture/hand-raise';
import { MirrorService } from '../mirror/mirror.service';
import { AskBox } from '../ui/ask-box';
import { Icon } from '../ui/icons';
import { MirrorView, saveToPhone } from '../ui/mirror-view';

/** Shop tablets clear everything after this long without anyone using them. */
const TABLET_IDLE_MS = 60_000;

/** A shop item on the live mirror, with sizes and "Send order request". */
@Component({
  selector: 'app-try-on',
  imports: [FormsModule, AskBox, Icon, MirrorView],
  template: `
    <main class="mirror-screen" [class.split]="pinned()">
      @if (pinned()) {
        <figure class="pinned"><img [src]="pinned()" alt="The outfit you pinned to compare" /><figcaption>Pinned</figcaption></figure>
      }
      <div class="live">
        @if (mode() === 'live' || photo()) {
          <app-mirror-view #view [source]="mode() === 'live' ? 'camera' : photo()" (ready)="onReady()" (failed)="onMirrorFailed()" />
        } @else {
          <div class="choose">
            <p class="lead" style="color:#fff">Use a full-body photo of yourself. It stays on this phone.</p>
            <label class="btn btn-light" style="cursor:pointer">Take a photo
              <input type="file" accept="image/*" capture="user" class="sr-only" (change)="pickPhoto($event)" />
            </label>
            <label class="btn btn-outline btn-on-dark" style="cursor:pointer">Choose from my photos
              <input type="file" accept="image/*" class="sr-only" (change)="pickPhoto($event)" />
            </label>
            @if (!cameraFailed()) {
              <button class="btn-link" type="button" style="color:#fff" (click)="setMode('live')">Use the live camera instead</button>
            }
          </div>
        }
      </div>

      <div class="strip" role="group" aria-label="Other clothes on the rack">
        <button class="icon-btn" type="button" (click)="back()" aria-label="Back to the clothes list"><app-icon name="back" /></button>
        <div class="strip-items">
          @for (g of rack()?.items ?? []; track g.id) {
            <button type="button" class="chip-item" [attr.aria-pressed]="g.id === current()?.id" (click)="select(g)" [attr.aria-label]="g.name">
              <span class="dot" [style.background]="g.spec.baseColor"></span><span class="chip-name">{{ g.name }}</span>
            </button>
          }
        </div>
      </div>
      <div class="tools">
        <button class="pill" type="button" (click)="pin()" [attr.aria-pressed]="!!pinned()"><app-icon name="split" [size]="18" />{{ pinned() ? 'Unpin' : 'Compare' }}</button>
        @if (!tablet() && current()) { <button class="pill pill-hot" type="button" (click)="spin()"><app-icon name="cycle" [size]="18" />360° real look</button> }
        @if (!tablet()) { <button class="pill" type="button" (click)="snap()"><app-icon name="download" [size]="18" />Snapshot</button> }
        @if (!tablet() && mode() === 'live') { <button class="pill" type="button" (click)="setMode('photo')">Use a photo</button> }
        @if (!tablet() && mode() === 'photo' && photo()) { <button class="pill" type="button" (click)="photo.set(null)">New photo</button> }
        @if (!tablet() && mode() === 'photo' && !cameraFailed()) { <button class="pill" type="button" (click)="setMode('live')">Live camera</button> }
        @if (tablet()) { <span class="pill" aria-hidden="true"><app-icon name="hand" [size]="18" />Raise a hand: next</span> }
      </div>

      @if (current(); as g) {
        <section class="ticket sheet" aria-label="This item">
          <div class="row" style="justify-content:space-between;align-items:baseline">
            <h1 class="h-m">{{ g.name }}</h1>
            <span class="price">{{ price(g.price) }}</span>
          </div>
          @if (sent(); as o) {
            <p class="body" role="status" style="font-weight:600">Request sent for size {{ o.size }}.
              {{ tablet() ? 'Tell the shop your name at the counter: ' + o.customerName + '.' : 'Keep trying, or check the answer.' }}</p>
            @if (!tablet()) { <button class="btn" type="button" (click)="router.navigateByUrl('/requests')">See my requests</button> }
            <button class="btn btn-outline" type="button" (click)="sent.set(null)">Choose another size</button>
          } @else {
            <div class="sizes" role="group" aria-label="Size">
              @for (z of g.sizes ?? []; track z) {
                <button type="button" class="size" [attr.aria-pressed]="size() === z" (click)="pickSize(z)">{{ z }}</button>
              }
            </div>
            @if (askDetails()) {
              <div class="row">
                <label class="field grow">Your name <input name="cname" [(ngModel)]="customerName" autocomplete="name" maxlength="60" /></label>
                <label class="field grow">Phone <input name="cphone" [(ngModel)]="customerPhone" type="tel" autocomplete="tel" maxlength="20" /></label>
              </div>
            }
            @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
            <button class="btn" type="button" [disabled]="sending() || !size()" (click)="send()">{{ size() ? 'Send order request' : 'Choose a size' }}</button>
          }
          <app-ask-box [rackToken]="token()" placeholder="Ask: something blue for a wedding" (wear)="select($event)" />
        </section>
      }
    </main>
  `,
  styles: `
    .mirror-screen { position: relative; height: 100dvh; overflow: hidden; background: #0b0f1e; display: flex; }
    .live { position: relative; flex: 1; }
    .split .live, .pinned { flex: 1 1 50%; }
    .pinned { margin: 0; position: relative; }
    .pinned img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .pinned figcaption { position: absolute; left: 10px; top: 76px; background: #fff3d6; border-radius: 10px; padding: 4px 8px; font-weight: 700; }
    .strip { position: absolute; left: 0; right: 0; top: 0; padding: 12px; display: flex; gap: 8px; align-items: center;
      background: linear-gradient(rgba(11,15,30,.7), transparent); }
    .strip-items { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; flex: 1; }
    .chip-item { flex: none; min-height: 44px; border: 0; border-radius: 22px; padding: 0 14px 0 8px; background: rgba(255,255,255,.85);
      display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 15px; cursor: pointer; color: var(--navy); }
    .chip-item[aria-pressed='true'] { background: var(--ticket); box-shadow: inset 0 0 0 3px var(--navy); }
    .dot { width: 26px; height: 26px; border-radius: 13px; border: 2px solid var(--navy); }
    .chip-name { white-space: nowrap; }
    .tools { position: absolute; right: 12px; top: 72px; display: flex; flex-direction: column; gap: 8px; align-items: flex-end; }
    .sheet { position: absolute; left: 12px; right: 12px; bottom: 12px; max-width: 456px; margin: 0 auto; max-height: 62dvh; overflow-y: auto; }
    .choose { position: absolute; inset: 0; display: grid; place-content: center; gap: 14px; padding: 24px; padding-bottom: 40dvh; text-align: center; }
    .btn-on-dark { color: #fff; border-color: #fff; }
    .pill-hot { background: var(--amber); color: var(--navy); }
  `,
})
export class TryOnPage implements OnDestroy {
  readonly router = inject(Router);
  private route = inject(ActivatedRoute);
  private api = inject(ApiService);
  private racks = inject(RackService);
  private state = inject(AppState);
  private mirror = inject(MirrorService);
  private view = viewChild<MirrorView>('view');

  readonly token = input.required<string>();
  readonly garmentId = input.required<string>();
  readonly tablet = input(false);

  readonly rack = signal<Rack | null>(null);
  readonly current = signal<Garment | null>(null);
  readonly size = signal<Size | null>(null);
  readonly sent = signal<{ size: Size; customerName: string } | null>(null);
  readonly sending = signal(false);
  readonly error = signal('');
  readonly pinned = signal<string | null>(null);
  /** Live camera, or a full-body photo that never leaves the phone. Tablets are always live. */
  readonly mode = signal<'live' | 'photo'>(this.route.snapshot.queryParamMap.get('mode') === 'photo' ? 'photo' : 'live');
  readonly photo = signal<Blob | null>(null);
  readonly cameraFailed = signal(false);
  readonly price = rupees;
  readonly askDetails = computed(() => !this.state.customer());
  customerName = '';
  customerPhone = '';

  /** One id per item and size, so a double tap or a retry makes one order. */
  private requestId = crypto.randomUUID();
  private ready = false;
  private stopHand?: () => void;
  private idle?: ReturnType<typeof idleTimer>;

  async ngOnInit() {
    if (this.tablet()) {
      this.mode.set('live');
      this.api.tabletMode.set(true);
      this.idle = idleTimer(TABLET_IDLE_MS, () => this.resetTablet());
    }
    try {
      const r = await this.racks.rack(this.token());
      this.rack.set(r);
      const g = r.items.find((i) => i.id === this.garmentId()) ?? r.items[0] ?? null;
      if (g) this.select(g);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async onReady() {
    this.ready = true;
    const g = this.current();
    if (g) await this.wear(g);
    const stream = this.mirror.cameraStream();
    if (this.tablet() && stream) {
      this.stopHand = await watchForRaisedHand(stream, () => {
        this.idle?.poke();
        this.next();
      }).catch(() => undefined);
    }
  }

  select(g: Garment) {
    if (g.id !== this.current()?.id) {
      this.current.set(g);
      this.size.set(null);
      this.sent.set(null);
      this.error.set('');
      this.requestId = crypto.randomUUID();
      void this.router.navigate([this.tablet() ? '/tablet' : '/r', this.token(), 'try', g.id], {
        replaceUrl: true,
        queryParams: this.mode() === 'photo' ? { mode: 'photo' } : {},
      });
    }
    if (this.ready) void this.wear(g);
  }

  private async wear(g: Garment) {
    try {
      const cloth = await this.racks.fabric(g);
      if (this.current()?.id === g.id) await this.mirror.wear(g.spec, cloth, { tileCm: g.tileCm });
    } catch {
      // The mirror shows its own message.
    }
  }

  next() {
    const items = this.rack()?.items ?? [];
    if (!items.length) return;
    const i = items.findIndex((x) => x.id === this.current()?.id);
    this.select(items[(i + 1) % items.length]!);
  }

  pickSize(z: Size) {
    if (z !== this.size()) this.requestId = crypto.randomUUID();
    this.size.set(z);
  }

  async send() {
    const g = this.current();
    const size = this.size();
    if (!g || !size) return;
    const who = this.state.customer() ?? { name: this.customerName.trim(), phone: this.customerPhone.trim() };
    if (!who.name || !/^\+?[0-9 ()-]{6,20}$/.test(who.phone)) {
      this.error.set('Add your name and phone number so the shop can find you.');
      return;
    }
    this.sending.set(true);
    this.error.set('');
    try {
      const o = await this.api.sendOrder({ token: this.token(), garmentId: g.id, size, customerName: who.name, customerPhone: who.phone, requestId: this.requestId });
      this.state.customer.set(who);
      if (!this.tablet()) this.state.rememberOrder(o.id, o.key);
      this.sent.set({ size, customerName: who.name });
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.sending.set(false);
    }
  }

  setMode(mode: 'live' | 'photo') {
    if (this.tablet() || mode === this.mode()) return;
    this.ready = false;
    this.photo.set(null);
    this.mode.set(mode);
    void this.router.navigate([], { queryParams: mode === 'photo' ? { mode: 'photo' } : {}, replaceUrl: true });
  }

  pickPhoto(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    this.ready = false;
    this.photo.set(f);
  }

  /** No camera, or the camera is blocked: offer a photo instead (not on shop tablets). */
  onMirrorFailed() {
    if (this.tablet() || this.mode() !== 'live') return;
    const p = this.mirror.problem();
    if (p === 'camera_blocked' || p === 'no_camera') {
      this.cameraFailed.set(true);
      this.setMode('photo');
    }
  }

  /** The 360° try-on: photos dressed by the image AI. */
  spin() {
    const g = this.current();
    if (g) void this.router.navigate(['/r', this.token(), 'spin', g.id]);
  }

  async snap() {
    const b = await this.view()?.snapshot();
    if (b) saveToPhone(b, `clofit-${Date.now()}.jpg`);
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
    void this.router.navigate([this.tablet() ? '/tablet' : '/r', this.token()]);
  }

  /** Tablet: forget the customer and go back to the start. */
  private resetTablet() {
    this.state.clearVisit();
    this.racks.clear();
    void this.router.navigate(['/tablet', this.token()]);
  }

  ngOnDestroy() {
    this.stopHand?.();
    this.idle?.stop();
    if (this.pinned()) URL.revokeObjectURL(this.pinned()!);
  }
}
