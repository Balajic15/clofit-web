import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { ShowcaseRack } from './showcase-rack';
import { slugOf, type ShowcaseGarment } from './rack-data';

@Component({
  selector: 'app-start',
  imports: [RouterLink, ShowcaseRack],
  template: `
    <main class="screen bg-amber">
      <app-showcase-rack style="margin: -20px -20px 0" (pick)="tryOn($event)" />
      <div class="push stack">
        <div style="margin-bottom:10px">
          <h1 class="h-xl">Try clothes on with one photo</h1>
          <p class="lead" style="margin-top:12px">One photo of you, dressed by AI in the clothes you pick.</p>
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
  private router = inject(Router);

  /** A garment on the rail was tapped: try it on (after logging in and agreeing, if not yet). */
  tryOn(g: ShowcaseGarment) {
    void this.router.navigate(['/own'], { queryParams: { rack: slugOf(g) } });
  }
}
