import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ClothError, makeClothDetailed } from '../cloth/cloth-maker';
import { CutOutError, cutOutPixels, cutOutPng, decode, mediapipeSegmenter, type CutOut } from '../cloth/cut-out';
import { ApiService } from '../core/api.service';
import { SIZES, type Size } from '../core/models';
import { suggestName } from '../core/rack.service';
import type { GarmentSpec } from '../shared/garment-spec';
import { Icon } from '../ui/icons';
import { Stitch } from '../ui/loader';
import { SpecEditor } from '../ui/spec-editor';

/** The owner photographs an item once; the agent fills in the details; the owner checks them and adds price, sizes and rack. */
@Component({
  selector: 'app-add-item',
  imports: [FormsModule, RouterLink, Icon, SpecEditor, Stitch],
  template: `
    <main class="screen bg-steel">
      <div class="row">
        <a class="icon-btn" routerLink="/shop" aria-label="Back"><app-icon name="back" /></a>
        <h1 class="h-m grow" style="font-size:30px">Add an item</h1>
      </div>

      @if (!spec()) {
        <p class="lead">Hang the item flat in good light, or lay it on a plain sheet, and take one photo.</p>
        @if (working()) {
          <div class="row"><app-stitch [size]="18" label="" /><span class="body" role="status">{{ working() }}</span></div>
        } @else {
          <label class="btn" style="cursor:pointer"><app-icon name="camera" />Take a photo
            <input type="file" accept="image/*" capture="environment" class="sr-only" (change)="picked($event)" />
          </label>
          <label class="btn btn-outline" style="cursor:pointer">Choose a saved photo
            <input type="file" accept="image/*" class="sr-only" (change)="picked($event)" />
          </label>
        }
        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      } @else {
        <div class="cut"><img [src]="cutUrl()" alt="The item, cut out of your photo" /></div>
        @if (couldNotRead()) {
          <p class="body">Our AI couldn’t read this photo just now (it is busy at times). Set the marked details yourself, or read it again.</p>
          <button class="btn btn-outline" type="button" [disabled]="!!working()" (click)="readAgain()">{{ working() || 'Read it again' }}</button>
        } @else {
          <p class="body">We filled in what we could see. Check it, then add the price, sizes and rack.</p>
        }
        <app-spec-editor [spec]="spec()!" (changed)="spec.set($event)" />
        <form class="stack" (submit)="$event.preventDefault(); save()">
          <label class="field">Name <input name="name" [(ngModel)]="name" maxlength="80" required /></label>
          <div class="row">
            <label class="field grow">Price (₹) <input name="price" [(ngModel)]="price" type="number" inputmode="numeric" min="0" step="1" required /></label>
            <label class="field grow">Rack number <input name="rack" [(ngModel)]="rack" maxlength="20" required /></label>
          </div>
          <div class="stack" style="gap:6px">
            <span class="field">Sizes in stock</span>
            <div class="sizes" role="group" aria-label="Sizes in stock">
              @for (z of allSizes; track z) {
                <button type="button" class="size" [attr.aria-pressed]="sizes().includes(z)" (click)="toggle(z)">{{ z }}</button>
              }
            </div>
          </div>
          <label class="field">Good for (words customers might ask for, with commas)
            <input name="tags" [(ngModel)]="tags" placeholder="wedding, festival, office" maxlength="200" />
          </label>
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          <button class="btn" type="submit" [disabled]="saving()">{{ saving() ? 'Adding…' : 'Put it on the rail' }}</button>
        </form>
      }
    </main>
  `,
  styles: `
    .cut { display: grid; place-items: center; background: #fff; border-radius: 18px; padding: 10px; min-height: 160px; }
    .cut img { max-width: 100%; max-height: 28dvh; }
  `,
})
export class AddItemPage {
  private api = inject(ApiService);
  private router = inject(Router);
  readonly allSizes = SIZES;
  readonly spec = signal<GarmentSpec | null>(null);
  readonly couldNotRead = signal(false);
  private png?: Blob;
  readonly sizes = signal<Size[]>(['S', 'M', 'L']);
  readonly cutUrl = signal('');
  readonly working = signal('');
  readonly error = signal('');
  readonly saving = signal(false);
  name = '';
  price: number | null = null;
  rack = '';
  tags = '';
  private cut?: CutOut;

  async picked(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.error.set('');
    this.working.set('Cutting out the item…');
    try {
      const img = await decode(file);
      // Worn by someone, or on a hanger: try the person first, then the middle of the photo.
      try {
        this.cut = await cutOutPixels(img, undefined, mediapipeSegmenter);
      } catch (e) {
        if (!(e instanceof CutOutError)) throw e;
        const inset = { x: img.width * 0.05, y: img.height * 0.05, width: img.width * 0.9, height: img.height * 0.9 };
        this.cut = await cutOutPixels(img, inset, mediapipeSegmenter);
      }
      const png = await cutOutPng(this.cut);
      this.png = png;
      this.cutUrl.set(URL.createObjectURL(png));
      await this.read(png);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.working.set('');
    }
  }

  /** Asks the AI what the item is. */
  private async read(png: Blob) {
    this.working.set('Reading the details…');
    const out = await this.api.readGarment(png);
    if ('notSupported' in out) {
      this.error.set(out.message);
      return;
    }
    this.couldNotRead.set(!!out.couldNotRead);
    this.spec.set(out.spec);
    if (!out.couldNotRead || !this.name) this.name = suggestName(out.spec.baseColor, out.spec.shape);
  }

  /** The AI was busy: ask it again with the same cut-out. */
  async readAgain() {
    if (!this.png) return;
    this.error.set('');
    try {
      await this.read(this.png);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.working.set('');
    }
  }

  toggle(z: Size) {
    this.sizes.update((s) => (s.includes(z) ? s.filter((x) => x !== z) : SIZES.filter((x) => x === z || s.includes(x))));
  }

  async save() {
    const spec = this.spec();
    if (!spec || !this.cut) return;
    if (!this.name.trim() || this.price === null || this.price < 0 || !this.rack.trim() || !this.sizes().length) {
      this.error.set('Add a name, price, rack number and at least one size.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      const { blob, tileCm } = await makeClothDetailed(this.cut, spec);
      // The whole garment, for realistic try-on. Skipped if it comes out too big to send.
      const photo = await cutOutPng(this.cut, 900).catch(() => undefined);
      await this.api.createGarment({
        name: this.name.trim(),
        spec,
        tileCm,
        fabric: blob,
        photo: photo && photo.size < 1_400_000 ? photo : undefined,
        shop: {
          price: Math.round(this.price),
          rack: this.rack.trim(),
          sizes: this.sizes(),
          tags: this.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12),
        },
      });
      void this.router.navigateByUrl('/shop');
    } catch (e) {
      this.error.set(e instanceof ClothError ? `${e.message} Or set the surface to Plain.` : (e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }
}
