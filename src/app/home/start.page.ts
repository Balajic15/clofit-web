import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import type { GarmentSpec } from '../shared/garment-spec';
import { GarmentArt } from '../ui/garment-art';

@Component({
  selector: 'app-start',
  imports: [RouterLink, GarmentArt],
  template: `
    <main class="screen bg-amber">
      <div class="rail" aria-hidden="true">
        <div class="hanger"><app-garment-art [spec]="kurta" /></div>
        <div class="hanger"><app-garment-art [spec]="dress" /></div>
        <div class="hanger"><app-garment-art [spec]="shirt" /></div>
      </div>
      <div class="push stack">
        <div style="margin-bottom:10px">
          <h1 class="h-xl">Try clothes on with one photo</h1>
          <p class="lead" style="margin-top:12px">One photo of you, dressed by AI in the clothes you pick, with a rough 3D preview to turn.</p>
        </div>
        <a class="btn" routerLink="/scan">Scan a shop’s code</a>
        <a class="btn btn-light" routerLink="/own">Try my own cloth</a>
        <div class="row" style="justify-content:center">
          @if (api.user()?.role === 'shop') {
            <a class="btn-link" routerLink="/shop">My shop</a>
          } @else {
            <a class="btn-link" routerLink="/shop">I own a shop</a>
          }
          @if (api.user()?.role === 'user') {
            <a class="btn-link" routerLink="/looks">Saved looks</a>
          }
        </div>
        <a class="btn-link small" style="text-align:center" routerLink="/privacy">Privacy policy</a>
      </div>
    </main>
  `,
})
export class StartPage {
  readonly api = inject(ApiService);
  readonly kurta: GarmentSpec = { shape: 'kurta', sleeve: 'full', length: 'knee', baseColor: '#33407a', surface: 'plain', confidence: 1, unsure: [] };
  readonly dress: GarmentSpec = { shape: 'dress', sleeve: 'short', length: 'knee', baseColor: '#7a1f2b', surface: 'plain', confidence: 1, unsure: [] };
  readonly shirt: GarmentSpec = { shape: 'shirt', sleeve: 'short', length: 'hip', baseColor: '#bcd7ee', surface: 'plain', confidence: 1, unsure: [] };
}
