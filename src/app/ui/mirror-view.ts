import { Component, ElementRef, OnDestroy, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { MirrorError, MirrorService, PROBLEM_TEXT } from '../mirror/mirror.service';

/**
 * The live mirror canvas with its messages. Camera frames and photos stay on this device.
 * Shows the engine's credit line when it has one (Snap's attribution, when Camera Kit is used).
 */
@Component({
  selector: 'app-mirror-view',
  template: `
    <canvas #canvas class="canvas" aria-label="Mirror"></canvas>
    @if (starting()) {
      <div class="center"><div class="spinner" style="border-color:rgba(255,255,255,.3);border-top-color:#fff"></div></div>
    }
    @if (mirror.problem(); as p) {
      <p class="problem" role="status">{{ text[p] }}</p>
    }
    @if (showFps()) {
      <span class="fps">{{ mirror.fps() }} fps</span>
    }
    @if (mirror.credit; as credit) {
      <span class="snap">{{ credit }}</span>
    }
  `,
  styles: `
    :host { position: absolute; inset: 0; background: #0b0f1e; overflow: hidden; display: block; }
    .canvas { width: 100%; height: 100%; object-fit: cover; display: block; }
    .center { position: absolute; inset: 0; display: grid; place-items: center; }
    .problem { position: absolute; left: 16px; right: 16px; top: 45%; transform: translateY(-50%); background: #fff3d6;
      color: #1a1d3a; border-radius: 18px; padding: 16px 18px; font-size: 18px; line-height: 1.35; font-weight: 700; text-align: center; }
    .fps { position: absolute; left: 12px; bottom: 8px; color: #fff; font: 700 13px/1 var(--sans); background: rgba(0,0,0,.5); padding: 4px 6px; border-radius: 6px; }
    .snap { position: absolute; right: 10px; bottom: 8px; color: #fff; font: 600 12px/1 var(--sans); background: rgba(0,0,0,.45); padding: 4px 7px; border-radius: 6px; }
  `,
})
export class MirrorView implements OnDestroy {
  readonly mirror = inject(MirrorService);
  readonly source = input<'camera' | Blob | null>('camera');
  readonly showFps = input(new URLSearchParams(location.search).has('fps'));
  readonly ready = output<void>();
  readonly failed = output<string>();
  readonly text = PROBLEM_TEXT;
  readonly starting = signal(false);
  private canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    effect(() => {
      const src = this.source();
      const canvas = this.canvasRef().nativeElement;
      if (!src) return;
      untracked(() => void this.open(canvas, src));
    });
  }

  private async open(canvas: HTMLCanvasElement, src: 'camera' | Blob) {
    this.starting.set(true);
    try {
      await this.mirror.start(canvas, src);
      this.ready.emit();
    } catch (e) {
      this.failed.emit(e instanceof MirrorError ? e.message : 'The mirror could not start.');
      if (!(e instanceof MirrorError)) console.error(e);
    } finally {
      this.starting.set(false);
    }
  }

  /** A picture of the mirror, saved only to this phone. */
  snapshot(): Promise<Blob | null> {
    return new Promise((resolve) => this.canvasRef().nativeElement.toBlob(resolve, 'image/jpeg', 0.9));
  }

  ngOnDestroy() {
    this.mirror.stop();
  }
}

/** Saves a picture to the phone's downloads. Nothing is uploaded or shared. */
export function saveToPhone(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
