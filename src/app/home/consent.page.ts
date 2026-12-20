import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AppState } from '../core/state';
import { Icon } from '../ui/icons';

/** Shown before the first try-on: the shopper's photo goes to AI demos to be dressed and made 3D. */
@Component({
  selector: 'app-consent',
  imports: [FormsModule, RouterLink, Icon],
  template: `
    <main class="screen bg-mint">
      <div class="row"><button class="icon-btn" type="button" (click)="back()" aria-label="Back"><app-icon name="back" /></button></div>
      <figure class="example" aria-label="Example: a person in a fitted T-shirt and leggings">
        <svg viewBox="0 0 120 170" width="96" aria-hidden="true">
          <circle cx="60" cy="22" r="14" fill="#8c5433" />
          <path d="M40 42h40l6 52H34z" fill="#1a1d3a" />
          <path d="M36 94h48l-4 70H66l-6-52-6 52H40z" fill="#38415a" />
          <path d="M40 44l-12 44M80 44l12 44" stroke="#8c5433" stroke-width="9" stroke-linecap="round" />
        </svg>
        <figcaption class="small">Fitted clothes, like this, work best</figcaption>
      </figure>
      <h1 class="h-l">Before your photo</h1>
      <ul class="body list">
        <li>Take or choose one full-body photo: standing straight, facing the camera</li>
        <li>Fitted clothes, like this, work best</li>
        <li>An AI dresses you in the garment and makes you 3D, so you can turn yourself all the way round</li>
        <li>Your photo goes through CloFit’s server, which doesn’t keep it, to free AI demos on Hugging Face (FASHN and Stability AI). If our server is busy, your phone sends it to them directly</li>
        <li>There is no live camera: the app never films you</li>
      </ul>
      <label class="check"><input type="checkbox" name="adult" [(ngModel)]="adult" /> I am 18 or older, will use a photo of myself, and agree to send it to these AI demos</label>
      <div class="push stack">
        <button class="btn" type="button" [disabled]="!adult" (click)="agree()">Agree</button>
        <a class="btn-link" style="text-align:center;display:grid;place-items:center" routerLink="/privacy">Our privacy policy</a>
      </div>
    </main>
  `,
  styles: `
    .example { margin: 8px 0 0; display: flex; align-items: center; gap: 12px; background: rgba(255,255,255,.6); border-radius: 18px; padding: 10px 14px; }
    .list { margin: 4px 0 0; padding-left: 22px; display: flex; flex-direction: column; gap: 8px; }
  `,
})
export class ConsentPage {
  private state = inject(AppState);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  adult = false;
  readonly busy = signal(false);

  private next(): string {
    const n = this.route.snapshot.queryParamMap.get('next') ?? '/';
    // Only paths inside this app.
    return n.startsWith('/') && !n.startsWith('//') ? n : '/';
  }

  agree() {
    this.state.consent();
    void this.router.navigateByUrl(this.next());
  }

  back() {
    history.length > 1 ? history.back() : void this.router.navigateByUrl('/');
  }
}
