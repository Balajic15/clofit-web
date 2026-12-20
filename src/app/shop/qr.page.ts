import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import QRCode from 'qrcode';
import { ApiService } from '../core/api.service';
import type { Shop } from '../core/models';
import { Icon } from '../ui/icons';

/** The shop's printable QR code. Replacing it stops the old printed code working. */
@Component({
  selector: 'app-qr',
  imports: [RouterLink, Icon],
  template: `
    <main class="screen bg-steel">
      <div class="row no-print">
        <a class="icon-btn" routerLink="/shop" aria-label="Back"><app-icon name="back" /></a>
        <h1 class="h-m grow" style="font-size:30px">Your shop’s code</h1>
      </div>
      @if (shop(); as s) {
        <section class="print">
          <h2 class="h-l">{{ s.name }}</h2>
          <p class="lead">Scan to try our clothes on with your photo</p>
          @if (qr()) { <img [src]="qr()" [alt]="'QR code that opens the clothes list of ' + s.name" width="320" height="320" /> }
        </section>
        <p class="small no-print" style="word-break:break-all">{{ link() }}</p>
        <div class="push stack no-print">
          <button class="btn" type="button" (click)="print()">Print the code</button>
          <button class="btn btn-outline" type="button" (click)="replace()">{{ confirm() ? 'Tap again: the old code stops working' : 'Make a new code' }}</button>
        </div>
      }
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    </main>
  `,
  styles: `
    .print { background: #fff; border-radius: 18px; padding: 24px; display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; }
    .print img { width: 100%; max-width: 320px; height: auto; }
    @media print { .no-print { display: none !important; } :host .screen { background: #fff; } }
  `,
})
export class QrPage implements OnInit {
  private api = inject(ApiService);
  readonly shop = signal<Shop | null>(null);
  readonly qr = signal('');
  readonly link = signal('');
  readonly confirm = signal(false);
  readonly error = signal('');

  async ngOnInit() {
    try {
      await this.show(await this.api.myShop());
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  private async show(s: Shop) {
    this.shop.set(s);
    const link = `${location.origin}/r/${s.qrToken}`;
    this.link.set(link);
    this.qr.set(await QRCode.toDataURL(link, { width: 640, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#1a1d3a', light: '#ffffff' } }));
  }

  async replace() {
    if (!this.confirm()) {
      this.confirm.set(true);
      return;
    }
    this.confirm.set(false);
    try {
      await this.show(await this.api.replaceQr());
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  print() {
    window.print();
  }
}
