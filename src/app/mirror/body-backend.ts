import { Injectable } from '@angular/core';
import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import { environment } from '../../environments/environment';
import type { Shape } from '../shared/garment-spec';
import { bodyStatus, garmentParts, type GarmentLook, type GarmentParts, type Landmark } from './garment-shape';
import type { BodyStatus, LaunchParams, LensRequests, MirrorBackend } from './mirror-backend';

/** Longest side of the mirror picture. Bigger camera frames are drawn smaller. */
const MAX_SIDE = 1280;
/** Pose checks at most this often; drawing still runs every frame. */
const DETECT_MS = 33;
/** How far each new pose moves the drawn one (0–1). Lower is smoother but lags more. */
const SMOOTH = 0.55;
/** A pose not seen for this long is dropped, so the garment doesn't hang in the air. */
const LOST_MS = 400;
/** The light-and-shadow copy is this many times smaller than the picture, which also blurs it. */
const SHADE_SHRINK = 8;
/** How strongly real folds and lighting show through the cloth (0–1). */
const SHADE_STRENGTH = 0.7;

let landmarkerPromise: Promise<PoseLandmarker> | null = null;

/** One pose model for the whole app, loaded the first time the mirror opens. */
export function loadLandmarker(): Promise<PoseLandmarker> {
  landmarkerPromise ??= (async () => {
    const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(environment.mediapipe.wasmPath);
    return PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: environment.mediapipe.poseModel, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
    });
  })().catch((e) => {
    landmarkerPromise = null;
    throw e;
  });
  return landmarkerPromise;
}

/**
 * The mirror without Snap: MediaPipe finds the body on the phone and the garment is painted
 * over it in the shop's cloth. Flat compared with a 3D Lens (no folds or swing), but it needs
 * no Lens Studio and no Snap approval. Camera frames never leave the phone.
 */
@Injectable()
export class BodyBackend implements MirrorBackend {
  readonly configured = true;

  private canvas?: HTMLCanvasElement;
  private ctx?: CanvasRenderingContext2D;
  private layer = document.createElement('canvas');
  private lctx = this.layer.getContext('2d')!;
  private shade = document.createElement('canvas');
  private sctx = this.shade.getContext('2d', { willReadFrequently: true })!;

  private landmarker?: PoseLandmarker;
  private video?: HTMLVideoElement;
  private image?: HTMLImageElement;
  private mirrored = false;
  private requests?: LensRequests;

  private look: GarmentLook | null = null;
  private launch: LaunchParams = {};
  private cloth: { bitmap: ImageBitmap; pattern: CanvasPattern | null } | null = null;
  private wearGen = 0;

  private pose: Landmark[] | null = null;
  private poseAt = 0;
  private lastDetect = 0;
  private lastStatus: BodyStatus | null = null;

  private raf = 0;
  private running = false;
  private frames = 0;
  private framesSince = performance.now();

  async start(canvas: HTMLCanvasElement, source: MediaStream | HTMLImageElement, requests: LensRequests): Promise<void> {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.requests = requests;
    this.landmarker = await loadLandmarker();
    this.running = true;
    this.lastStatus = null;

    if (source instanceof MediaStream) {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = source;
      await video.play();
      this.video = video;
      this.mirrored = true;
      this.size(video.videoWidth, video.videoHeight);
      await this.landmarker.setOptions({ runningMode: 'VIDEO' });
      this.frames = 0;
      this.framesSince = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    } else {
      this.image = source;
      this.mirrored = false;
      this.size(source.naturalWidth, source.naturalHeight);
      await this.landmarker.setOptions({ runningMode: 'IMAGE' });
      const res = this.landmarker.detect(source);
      this.pose = res.landmarks[0] ? res.landmarks[0].map((p) => ({ x: p.x, y: p.y, visibility: p.visibility })) : null;
      this.draw();
    }
  }

  async applyLens(shape: Shape, launch: LaunchParams): Promise<void> {
    if (!this.running) throw new Error('Mirror is not started');
    const gen = ++this.wearGen;
    this.look = { shape, sleeve: String(launch['sleeve'] ?? 'full'), length: String(launch['length'] ?? 'hip'), leg: String(launch['leg'] ?? 'straight') };
    this.launch = launch;
    this.lastStatus = null;
    this.setCloth(null);
    this.redrawPhoto();

    // Ask for the cloth the same way a Lens does. Without it the garment stays in its base colour.
    const c = await this.requests?.getCloth();
    if (!c || gen !== this.wearGen) return;
    try {
      const bitmap = await createImageBitmap(new Blob([c.data], { type: c.mime }));
      if (gen !== this.wearGen || !this.running) {
        bitmap.close();
        return;
      }
      this.setCloth(bitmap);
      this.redrawPhoto();
    } catch {
      // A picture the browser can't read: keep the base colour.
    }
  }

  fps(): number {
    const now = performance.now();
    const secs = (now - this.framesSince) / 1000;
    const fps = secs > 0 ? this.frames / secs : 0;
    this.frames = 0;
    this.framesSince = now;
    return fps;
  }

  async stop(): Promise<void> {
    this.running = false;
    cancelAnimationFrame(this.raf);
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
    }
    this.video = undefined;
    this.image = undefined;
    this.requests = undefined;
    this.look = null;
    this.pose = null;
    this.wearGen++;
    this.setCloth(null);
  }

  private size(w: number, h: number) {
    const k = Math.min(1, MAX_SIDE / Math.max(w, h, 1));
    const W = Math.max(1, Math.round(w * k));
    const H = Math.max(1, Math.round(h * k));
    this.canvas!.width = this.layer.width = W;
    this.canvas!.height = this.layer.height = H;
    this.shade.width = Math.max(1, Math.round(W / SHADE_SHRINK));
    this.shade.height = Math.max(1, Math.round(H / SHADE_SHRINK));
  }

  private setCloth(bitmap: ImageBitmap | null) {
    this.cloth?.bitmap.close();
    this.cloth = bitmap ? { bitmap, pattern: this.lctx.createPattern(bitmap, 'repeat') } : null;
  }

  private redrawPhoto() {
    if (this.image) this.draw();
  }

  private tick = () => {
    if (!this.running || !this.video) return;
    this.raf = requestAnimationFrame(this.tick);
    if (this.video.readyState < 2) return;
    const now = performance.now();
    if (now - this.lastDetect >= DETECT_MS) {
      this.lastDetect = now;
      const res = this.landmarker!.detectForVideo(this.video, now);
      const found = res.landmarks[0];
      if (found) {
        this.pose = found.map((p, i) => {
          const prev = this.pose?.[i];
          const x = this.mirrored ? 1 - p.x : p.x;
          if (!prev) return { x, y: p.y, visibility: p.visibility };
          return { x: prev.x + (x - prev.x) * SMOOTH, y: prev.y + (p.y - prev.y) * SMOOTH, visibility: p.visibility };
        });
        this.poseAt = now;
      } else if (now - this.poseAt > LOST_MS) {
        this.pose = null;
      }
      this.report();
    }
    this.draw();
    this.frames++;
  };

  private report() {
    const status = bodyStatus(this.pose, this.look);
    if (status !== this.lastStatus) {
      this.lastStatus = status;
      this.requests?.reportStatus(status);
    }
  }

  /** The camera frame or photo, flipped like a mirror for the selfie camera. */
  private drawSource(ctx: CanvasRenderingContext2D, W = this.canvas!.width, H = this.canvas!.height) {
    const src = this.video ?? this.image;
    if (!src) return;
    ctx.save();
    if (this.mirrored) {
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(src, 0, 0, W, H);
    ctx.restore();
  }

  private draw() {
    const ctx = this.ctx;
    if (!ctx || !this.canvas) return;
    this.drawSource(ctx);
    if (this.image) this.report();
    if (!this.pose || !this.look) return;
    const parts = garmentParts(this.pose, this.canvas.width, this.canvas.height, this.look);
    this.paintGarment(parts);
    ctx.drawImage(this.layer, 0, 0);
  }

  private paintGarment(parts: GarmentParts) {
    const l = this.lctx;
    const { width: W, height: H } = this.layer;
    const surface = String(this.launch['surface'] ?? 'plain');
    const base = String(this.launch['baseColor'] ?? '#808080');
    const tileCm = Number(this.launch['tileCm'] ?? 0);
    const unitPx = parts.pxPerCm * 36; // about one shoulder width

    const path = new Path2D();
    for (const poly of parts.polygons) {
      poly.forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
      path.closePath();
    }

    l.save();
    l.clearRect(0, 0, W, H);

    // 1. The cloth: a repeating pattern at real size, or the base colour.
    l.fillStyle = base;
    if (this.cloth?.pattern && surface !== 'graphic') {
      const bw = this.cloth.bitmap.width || 1;
      // A pattern tile covers tileCm of real cloth; a plain swatch just repeats at about a third of the shoulders.
      const tilePx = tileCm > 0 ? tileCm * parts.pxPerCm : unitPx / 3;
      this.cloth.pattern.setTransform(
        new DOMMatrix().translate(parts.origin.x, parts.origin.y).rotate((parts.angle * 180) / Math.PI).scale(tilePx / bw),
      );
      l.fillStyle = this.cloth.pattern;
    }
    l.fill(path);

    // 2. A chest print, once, on top of the base colour.
    l.globalCompositeOperation = 'source-atop';
    if (this.cloth && surface === 'graphic') {
      const b = this.cloth.bitmap;
      const w = parts.chest.width;
      const h = (w * b.height) / Math.max(1, b.width);
      l.save();
      l.translate(parts.chest.centre.x, parts.chest.centre.y);
      l.rotate(parts.chest.angle);
      l.drawImage(b, -w / 2, -h / 2, w, h);
      l.restore();
    }
    if (parts.placket) {
      l.strokeStyle = 'rgba(0,0,0,0.14)';
      l.lineWidth = Math.max(1, unitPx * 0.012);
      l.beginPath();
      l.moveTo(parts.placket[0].x, parts.placket[0].y);
      l.lineTo(parts.placket[1].x, parts.placket[1].y);
      l.stroke();
    }

    // 3. Light and shadow from the real picture, so folds and lighting show through the cloth.
    l.globalCompositeOperation = 'soft-light';
    l.globalAlpha = SHADE_STRENGTH;
    l.imageSmoothingEnabled = true;
    l.drawImage(this.shadeMap(parts), 0, 0, W, H);
    l.globalAlpha = 1;
    // Soft light also painted outside the garment: cut back to the outline.
    l.globalCompositeOperation = 'destination-in';
    l.fill(path);

    // 4. Darker edges, so the garment looks rounded instead of flat.
    l.globalCompositeOperation = 'source-atop';
    l.lineJoin = 'round';
    l.strokeStyle = 'rgba(0,0,0,0.22)';
    l.lineWidth = Math.max(2, unitPx * 0.07);
    l.stroke(path);
    l.restore();
  }

  /**
   * A small, blurred, grey copy of the picture, balanced so the garment area averages mid-grey.
   * Soft light with mid-grey changes nothing, so only folds and shadows show, not the brightness,
   * colour or prints of what the person is really wearing.
   */
  private shadeMap(parts: GarmentParts): HTMLCanvasElement {
    const s = this.sctx;
    const { width: w, height: h } = this.shade;
    this.drawSource(s, w, h);
    const img = s.getImageData(0, 0, w, h);
    const d = img.data;
    const k = w / this.canvas!.width;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (const poly of parts.polygons) {
      for (const p of poly) {
        x0 = Math.min(x0, p.x * k); y0 = Math.min(y0, p.y * k);
        x1 = Math.max(x1, p.x * k); y1 = Math.max(y1, p.y * k);
      }
    }
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(w - 1, Math.ceil(x1)); y1 = Math.min(h - 1, Math.ceil(y1));
    let sum = 0, n = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = (y * w + x) * 4;
        sum += 0.3 * d[i]! + 0.59 * d[i + 1]! + 0.11 * d[i + 2]!;
        n++;
      }
    }
    const mean = n ? sum / n : 128;
    for (let i = 0; i < d.length; i += 4) {
      const g = 128 + (0.3 * d[i]! + 0.59 * d[i + 1]! + 0.11 * d[i + 2]! - mean) * 1.3;
      d[i] = d[i + 1] = d[i + 2] = g < 0 ? 0 : g > 255 ? 255 : g;
    }
    s.putImageData(img, 0, 0);
    return this.shade;
  }
}
