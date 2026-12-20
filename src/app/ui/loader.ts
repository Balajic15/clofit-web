import { Component, computed, input } from '@angular/core';

/**
 * CloFit's own loaders, in the app's rail-and-hanger world instead of a generic spinner.
 *
 * - `<app-stitch>`: a small running stitch with a needle, for buttons and lists. Takes the text
 *   colour (currentColor), so it works on light and dark screens.
 * - `<app-hanger-loader>`: a hanger on the steel rail while the garment's outline is stitched
 *   round and round; for the try-on wait.
 * - `<app-tape>`: a tailor's measuring tape that unrolls as the work moves on.
 *
 * With reduced motion the stitch and hanger keep still and the tape still shows progress.
 */
@Component({
  selector: 'app-stitch',
  template: `
    <svg [attr.width]="size() * 2" [attr.height]="size()" viewBox="0 0 40 20" aria-hidden="true">
      <path class="thread" d="M2 13 H34" />
      <g class="needle"><path d="M30 13 L39 10" /><circle cx="31.5" cy="12.4" r="1.1" /></g>
    </svg>
    @if (label()) { <span class="sr-only">{{ label() }}</span> }
  `,
  styles: `
    :host { display: inline-flex; align-items: center; color: inherit; vertical-align: middle; }
    svg { display: block; overflow: visible; }
    .thread { fill: none; stroke: currentColor; stroke-width: 3.2; stroke-linecap: round; stroke-dasharray: 5 4; animation: run .7s linear infinite; }
    .needle path { stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; }
    .needle circle { fill: none; stroke: currentColor; stroke-width: .9; }
    .needle { transform-origin: 34px 12px; animation: dip .7s ease-in-out infinite; }
    @keyframes run { to { stroke-dashoffset: -9; } }
    @keyframes dip { 50% { transform: translateY(2.5px) rotate(-8deg); } }
    @media (prefers-reduced-motion: reduce) { .thread, .needle { animation: none; } }
  `,
  host: { role: 'status' },
})
export class Stitch {
  readonly size = input(14);
  /** Read out by screen readers; leave empty when visible text already says what is happening. */
  readonly label = input('Loading');
}

/** The garment outline the needle follows (a long top with sleeves), in the SVG's own units. */
const GARMENT = 'M64 58 L46 66 L30 104 L44 110 L54 88 L52 168 L108 168 L106 88 L116 110 L130 104 L114 66 L96 58 C92 68 68 68 64 58 Z';

@Component({
  selector: 'app-hanger-loader',
  template: `
    <svg viewBox="0 0 160 184" aria-hidden="true">
      <defs>
        <linearGradient id="rail" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#eef3f6" /><stop offset=".6" stop-color="#7f8c97" /><stop offset="1" stop-color="#56626d" />
        </linearGradient>
      </defs>
      <rect x="8" y="6" width="144" height="7" rx="3.5" fill="url(#rail)" />
      <g class="swing">
        <path d="M80 10 c-9 0 -9 12 0 12 v8" fill="none" stroke="#b98a3c" stroke-width="3.5" stroke-linecap="round" />
        <path d="M80 30 L40 56 H120 Z" fill="none" stroke="#b98a3c" stroke-width="4" stroke-linejoin="round" />
        <path class="cloth" [attr.d]="garment" />
        <path class="seam" [attr.d]="garment" pathLength="100" />
        <g class="needle" [style.offset-path]="offsetPath">
          <path d="M-8 0 H8" stroke="#1a1d3a" stroke-width="2.4" stroke-linecap="round" />
          <circle cx="-5" cy="0" r="1.4" fill="none" stroke="#1a1d3a" stroke-width="1" />
        </g>
      </g>
    </svg>
  `,
  styles: `
    :host { display: block; max-width: 100%; }
    svg { display: block; overflow: visible; width: 100%; height: auto; }
    .swing { transform-origin: 80px 10px; animation: swing 3.2s ease-in-out infinite; }
    .cloth { fill: var(--loader-cloth, #fff3d6); stroke: none; opacity: .92; }
    .seam { fill: none; stroke: var(--loader-thread, #1a1d3a); stroke-width: 3; stroke-linecap: round; stroke-linejoin: round;
            stroke-dasharray: 2.2 1.6; animation: sew 2.6s linear infinite; }
    .needle { offset-rotate: auto; animation: travel 2.6s linear infinite; }
    @keyframes swing { 0%, 100% { transform: rotate(-3deg); } 50% { transform: rotate(3deg); } }
    @keyframes sew { to { stroke-dashoffset: -100; } }
    @keyframes travel { from { offset-distance: 0%; } to { offset-distance: 100%; } }
    @media (prefers-reduced-motion: reduce) { .swing, .seam, .needle { animation: none; } .needle { display: none; } }
  `,
  host: { '[style.width.px]': 'size()' },
})
export class HangerLoader {
  readonly size = input(150);
  readonly garment = GARMENT;
  readonly offsetPath = `path('${GARMENT}')`;
}

@Component({
  selector: 'app-tape',
  template: `
    <div class="tape" role="progressbar" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="whole()" [attr.aria-label]="label()">
      <div class="roll" [style.width.%]="whole()"><span class="end">{{ whole() }}</span></div>
    </div>
  `,
  styles: `
    :host { display: block; width: 100%; }
    .tape { position: relative; height: 26px; border-radius: 5px; background: rgba(255,255,255,.12); overflow: hidden; }
    .roll {
      position: relative; height: 100%; min-width: 34px; border-radius: 5px; transition: width .6s cubic-bezier(.2,.7,.3,1);
      background:
        repeating-linear-gradient(90deg, transparent 0 19px, rgba(26,29,58,.85) 19px 21px) bottom / 100% 11px no-repeat,
        repeating-linear-gradient(90deg, transparent 0 3px, rgba(26,29,58,.55) 3px 4px) bottom / 100% 6px no-repeat,
        var(--amber);
    }
    .end {
      position: absolute; right: 6px; top: 1px; font-family: var(--tag); font-weight: 700; font-size: 17px; line-height: 1;
      color: var(--navy);
    }
    @media (prefers-reduced-motion: reduce) { .roll { transition: none; } }
  `,
})
export class Tape {
  /** 0 to 100. */
  readonly value = input(0);
  readonly label = input('Progress');
  readonly whole = computed(() => Math.max(0, Math.min(100, Math.round(this.value()))));
}
