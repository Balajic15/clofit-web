import { Injectable, inject, signal } from '@angular/core';
import type { GarmentSpec } from '../shared/garment-spec';
import { MIRROR_BACKEND, type BodyStatus, type LaunchParams } from './mirror-backend';

export type MirrorProblem = 'not_set_up' | 'camera_blocked' | 'no_camera' | 'no_body' | 'slow_phone' | 'lens_failed';

/** Plain words for each problem, shown over the mirror. */
export const PROBLEM_TEXT: Record<MirrorProblem, string> = {
  not_set_up: 'The mirror is not set up yet: the Snap Camera Kit token and Lens group are missing.',
  camera_blocked: 'The camera is blocked. Allow the camera for this site in your browser settings, then try again.',
  no_camera: 'No camera was found. Try photo mode with a full-body photo instead.',
  no_body: 'Step back so your whole body shows.',
  slow_phone: 'This phone is running the mirror slowly. Photo mode will look smoother.',
  lens_failed: 'The clothes could not be shown. Try again, or pick another item.',
};

/** Below this many frames a second for a few seconds, the slow-phone message shows. */
const SLOW_FPS = 15;

export class MirrorError extends Error {
  constructor(readonly problem: MirrorProblem) {
    super(PROBLEM_TEXT[problem]);
  }
}

/** Launch data for a garment (lens/contract.md). */
export function launchParams(spec: GarmentSpec, extra: { tileCm?: number } = {}): LaunchParams {
  return {
    shape: spec.shape,
    sleeve: spec.sleeve,
    length: spec.length,
    leg: spec.leg ?? 'straight',
    baseColor: spec.baseColor,
    surface: spec.surface,
    tileCm: Math.round((extra.tileCm ?? 0) * 10) / 10,
  };
}

/**
 * The live mirror. Rules live here; MirrorBackend only draws.
 * Nothing it sees leaves the phone: camera frames and photos stay with the drawing engine on the device.
 */
@Injectable({ providedIn: 'root' })
export class MirrorService {
  private backend = inject(MIRROR_BACKEND);

  readonly problem = signal<MirrorProblem | null>(null);
  readonly running = signal(false);
  readonly fps = signal(0);
  /** The engine's credit line, shown on the mirror (Snap requires one). */
  readonly credit = this.backend.credit ?? null;

  private stream?: MediaStream;
  private cloth: { blob: Blob; gen: number } | null = null;
  private gen = 0;
  private fpsTimer?: ReturnType<typeof setInterval>;
  private slowTicks = 0;

  /** Opens the mirror on the live camera, or on one uploaded full-body photo. */
  async start(canvas: HTMLCanvasElement, source: 'camera' | Blob): Promise<void> {
    if (this.running()) await this.stopAsync();
    this.problem.set(null);
    if (!this.backend.configured) return this.fail('not_set_up');

    let input: MediaStream | HTMLImageElement;
    if (source === 'camera') {
      if (!navigator.mediaDevices?.getUserMedia) return this.fail('no_camera');
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (e) {
        const name = (e as DOMException).name;
        return this.fail(name === 'NotAllowedError' || name === 'SecurityError' ? 'camera_blocked' : 'no_camera');
      }
      input = this.stream;
    } else {
      input = await loadImage(source);
    }

    await this.backend.start(canvas, input, {
      getCloth: () => this.currentCloth(),
      reportStatus: (body) => this.onBodyStatus(body),
    });
    this.running.set(true);
    this.slowTicks = 0;
    if (source === 'camera') this.fpsTimer = setInterval(() => this.checkSpeed(), 1000);
  }

  /** Puts a garment on. The Lens then asks for the cloth through get_cloth. */
  async wear(spec: GarmentSpec, cloth: Blob, extra: { tileCm?: number } = {}): Promise<void> {
    if (!this.running()) throw new Error('Start the mirror before wearing a garment');
    const gen = ++this.gen;
    this.cloth = { blob: cloth, gen };
    if (this.problem() === 'lens_failed') this.problem.set(null);
    try {
      await this.backend.applyLens(spec.shape, launchParams(spec, extra));
    } catch (e) {
      // Only the latest wear call may report a failure.
      if (gen === this.gen) this.problem.set('lens_failed');
      throw e;
    }
  }

  /**
   * Answers get_cloth with the fabric of the latest wear call, never an older one,
   * even when wear is called again while the picture is being read.
   */
  async currentCloth(): Promise<{ data: ArrayBuffer; mime: string } | null> {
    for (;;) {
      const c = this.cloth;
      if (!c) return null;
      const data = await c.blob.arrayBuffer();
      if (this.cloth === c) return { data, mime: c.blob.type || 'image/webp' };
    }
  }

  /** The live camera, for the raised-hand watcher on shop tablets. */
  cameraStream(): MediaStream | undefined {
    return this.stream;
  }

  /** Turns off every camera track and the Lens. */
  stop(): void {
    void this.stopAsync();
  }

  private async stopAsync(): Promise<void> {
    clearInterval(this.fpsTimer);
    this.fpsTimer = undefined;
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = undefined;
    this.cloth = null;
    this.running.set(false);
    this.fps.set(0);
    await this.backend.stop();
  }

  private onBodyStatus(body: BodyStatus) {
    if (body === 'full') {
      if (this.problem() === 'no_body') this.problem.set(null);
    } else if (!this.problem()) {
      this.problem.set('no_body');
    }
  }

  private checkSpeed() {
    const fps = this.backend.fps();
    this.fps.set(Math.round(fps));
    // Give the Lens a few seconds to warm up, then look for a steady slow rate.
    this.slowTicks = fps > 0 && fps < SLOW_FPS ? this.slowTicks + 1 : 0;
    if (this.slowTicks >= 5 && !this.problem()) this.problem.set('slow_phone');
  }

  private fail(problem: MirrorProblem): never {
    this.problem.set(problem);
    throw new MirrorError(problem);
  }
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This photo could not be opened'));
    };
    img.src = url;
  });
}
