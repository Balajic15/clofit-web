import { Injectable } from '@angular/core';
import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type * as THREE from 'three';
import type { Shape } from '../shared/garment-spec';
import { loadLandmarker } from './body-backend';
import { garmentMesh, newMemory, tubeIndices, type BodyMemory, type GarmentMesh, type Joint, type SwingState } from './garment-3d';
import { bodyStatus, SHOULDER_CM, type GarmentLook, type Landmark } from './garment-shape';
import type { BodyStatus, LaunchParams, LensRequests, MirrorBackend } from './mirror-backend';

/** Longest side of the mirror picture. */
const MAX_SIDE = 1280;
/** Pose checks at most this often; the garment is drawn every frame. */
const DETECT_MS = 33;
/** How far each new pose moves the drawn one (0–1): across the picture, and in depth (noisier). */
const SMOOTH = 0.55;
const SMOOTH_Z = 0.3;
/** A pose not seen for this long is dropped. */
const LOST_MS = 400;
/** How often the room's brightness is measured, to light the garment like the person. */
const LIGHT_MS = 500;

/** True when this browser can draw 3D. */
export function canDraw3d(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

interface PieceView {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  rings: number;
}

/**
 * The 3D mirror: MediaPipe finds the body in 3D on the phone, and a 3D garment is built around it
 * every frame, wrapped in the shop's cloth and lit. When the person turns, the garment turns with
 * them, front, sides and back; the skirt and hem swing. Camera frames never leave the phone.
 */
@Injectable()
export class Body3dBackend implements MirrorBackend {
  readonly configured = true;

  private T!: typeof THREE;
  private canvas?: HTMLCanvasElement;
  private ctx?: CanvasRenderingContext2D;
  private renderer?: THREE.WebGLRenderer;
  private scene?: THREE.Scene;
  private camera?: THREE.OrthographicCamera;
  private hemi?: THREE.HemisphereLight;
  private sun?: THREE.DirectionalLight;
  private clothMat?: THREE.MeshStandardMaterial;
  private sleeveMat?: THREE.MeshStandardMaterial;
  private hiddenMat?: THREE.MeshBasicMaterial;
  private pieces = new Map<string, PieceView>();
  private texture: THREE.Texture | null = null;
  private bitmap: ImageBitmap | null = null;

  private landmarker?: PoseLandmarker;
  private video?: HTMLVideoElement;
  private image?: HTMLImageElement;
  private mirrored = false;
  private requests?: LensRequests;

  private look: GarmentLook | null = null;
  private launch: LaunchParams = {};
  private wearGen = 0;

  private pose: (Landmark & { z: number })[] | null = null;
  private poseAt = 0;
  private lastDetect = 0;
  private lastStatus: BodyStatus | null = null;
  private memory: BodyMemory = newMemory();
  private swing: SwingState = { key: '', at: [], speed: [] };
  private lastFrame = 0;

  private probe = document.createElement('canvas');
  private pctx = this.probe.getContext('2d', { willReadFrequently: true })!;
  private lightAt = 0;
  private brightness = 1;

  private raf = 0;
  private running = false;
  private frames = 0;
  private framesSince = performance.now();

  async start(canvas: HTMLCanvasElement, source: MediaStream | HTMLImageElement, requests: LensRequests): Promise<void> {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.requests = requests;
    const [T, landmarker] = await Promise.all([import('three'), loadLandmarker()]);
    this.T = T;
    this.landmarker = landmarker;
    this.setUp3d();
    this.running = true;
    this.lastStatus = null;
    this.probe.width = this.probe.height = 24;

    if (source instanceof MediaStream) {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = source;
      await video.play();
      this.video = video;
      this.mirrored = true;
      this.size(video.videoWidth, video.videoHeight);
      await landmarker.setOptions({ runningMode: 'VIDEO' });
      this.frames = 0;
      this.framesSince = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    } else {
      this.image = source;
      this.mirrored = false;
      this.size(source.naturalWidth, source.naturalHeight);
      await landmarker.setOptions({ runningMode: 'IMAGE' });
      const res = landmarker.detect(source);
      const found = res.landmarks[0];
      this.pose = found ? found.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility })) : null;
      this.measureLight();
      this.draw();
    }
  }

  async applyLens(shape: Shape, launch: LaunchParams): Promise<void> {
    if (!this.running) throw new Error('Mirror is not started');
    const gen = ++this.wearGen;
    this.look = { shape, sleeve: String(launch['sleeve'] ?? 'full'), length: String(launch['length'] ?? 'hip'), leg: String(launch['leg'] ?? 'straight') };
    this.launch = launch;
    this.lastStatus = null;
    this.swing = { key: '', at: [], speed: [] };
    this.clearPieces();
    this.setCloth(null);
    this.redrawPhoto();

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
    this.memory = newMemory();
    this.wearGen++;
    this.setCloth(null);
    this.clearPieces();
    this.clothMat?.dispose();
    this.sleeveMat?.dispose();
    this.hiddenMat?.dispose();
    this.renderer?.dispose();
    this.renderer = undefined;
  }

  // ---- 3D set-up ----

  private setUp3d() {
    const T = this.T;
    const gl = document.createElement('canvas');
    this.renderer = new T.WebGLRenderer({ canvas: gl, alpha: true, antialias: true, preserveDrawingBuffer: false });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.scene = new T.Scene();
    // Light from above and in front, like a room; the sky light keeps the shadow side from going black.
    this.hemi = new T.HemisphereLight(0xffffff, 0x8a8a8a, 1.5);
    this.sun = new T.DirectionalLight(0xffffff, 1.6);
    this.sun.position.set(0.25, 0.6, 1);
    this.scene.add(this.hemi, this.sun);
    this.clothMat = new T.MeshStandardMaterial({ color: 0x808080, roughness: 0.92, metalness: 0, side: T.DoubleSide });
    this.sleeveMat = this.clothMat;
    // Bare arms in front of the body: draw nothing, but hide the cloth behind them.
    this.hiddenMat = new T.MeshBasicMaterial({ colorWrite: false });
  }

  private size(w: number, h: number) {
    const k = Math.min(1, MAX_SIDE / Math.max(w, h, 1));
    const W = Math.max(1, Math.round(w * k));
    const H = Math.max(1, Math.round(h * k));
    this.canvas!.width = W;
    this.canvas!.height = H;
    this.renderer!.setPixelRatio(1);
    this.renderer!.setSize(W, H, false);
    // Picture pixels straight through: x right, y down (flipped for three.js), depth in pixels too.
    this.camera = new this.T.OrthographicCamera(0, W, 0, -H, -10 * Math.max(W, H), 10 * Math.max(W, H));
    this.camera.position.set(0, 0, 0);
  }

  private clearPieces() {
    for (const p of this.pieces.values()) {
      this.scene?.remove(p.mesh);
      p.geometry.dispose();
    }
    this.pieces.clear();
  }

  private setCloth(bitmap: ImageBitmap | null) {
    this.texture?.dispose();
    this.texture = null;
    this.bitmap?.close();
    this.bitmap = bitmap;
    if (this.sleeveMat && this.sleeveMat !== this.clothMat) this.sleeveMat.dispose();
    this.sleeveMat = this.clothMat;
    if (!this.clothMat) return;
    const T = this.T;
    const base = new T.Color(String(this.launch['baseColor'] ?? '#808080'));
    const surface = String(this.launch['surface'] ?? 'plain');
    this.clothMat.map = null;
    this.clothMat.color = base;
    if (bitmap && surface === 'graphic') {
      // The torso is mapped once round: the print goes on the chest, the rest is the base colour.
      const c = document.createElement('canvas');
      c.width = c.height = 1024;
      this.texture = new T.CanvasTexture(c);
      this.texture.colorSpace = T.SRGBColorSpace;
      this.clothMat.map = this.texture;
      this.clothMat.color = new T.Color(0xffffff);
      this.sleeveMat = new T.MeshStandardMaterial({ color: base, roughness: 0.92, metalness: 0, side: T.DoubleSide });
      this.printAt = null;
    } else if (bitmap) {
      this.texture = new T.Texture(bitmap as unknown as HTMLImageElement);
      this.texture.wrapS = this.texture.wrapT = T.RepeatWrapping;
      this.texture.colorSpace = T.SRGBColorSpace;
      this.texture.anisotropy = 4;
      this.texture.needsUpdate = true;
      this.clothMat.map = this.texture;
      this.clothMat.color = new T.Color(0xffffff);
    }
    this.clothMat.needsUpdate = true;
    const sleeve = this.sleeveMat;
    if (sleeve) for (const p of this.pieces.values()) if (p.mesh.name.startsWith('sleeve')) p.mesh.material = sleeve;
  }

  /** Where the chest print was last painted (it moves only when the body's proportions do). */
  private printAt: { around: number; length: number } | null = null;

  private paintPrint(m: GarmentMesh) {
    if (!m.torso || !this.bitmap || !(this.texture instanceof this.T.CanvasTexture)) return;
    const t = m.torso;
    if (this.printAt && Math.abs(this.printAt.around - t.around) / t.around < 0.08 && Math.abs(this.printAt.length - t.length) / t.length < 0.08) return;
    this.printAt = { around: t.around, length: t.length };
    const c = this.texture.image as HTMLCanvasElement;
    const g = c.getContext('2d')!;
    g.fillStyle = String(this.launch['baseColor'] ?? '#808080');
    g.fillRect(0, 0, c.width, c.height);
    // Front of the torso is a quarter of the way round (see garment-3d.ts: front = 90°).
    const w = (t.chestWidth / t.around) * c.width;
    const h = (w * this.bitmap.height) / Math.max(1, this.bitmap.width);
    const sy = c.height / c.width / (t.length / t.around);
    const cx = 0.25 * c.width;
    const cy = t.chestV * c.height + (h * sy) / 2;
    g.save();
    g.translate(cx, cy);
    g.scale(1, sy);
    // The texture's u runs the other way round from the picture on the front.
    g.scale(-1, 1);
    g.drawImage(this.bitmap, -w / 2, -h / 2, w, h);
    g.restore();
    this.texture.needsUpdate = true;
  }

  // ---- Every frame ----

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
          if (!prev) return { x, y: p.y, z: p.z, visibility: p.visibility };
          return {
            x: prev.x + (x - prev.x) * SMOOTH,
            y: prev.y + (p.y - prev.y) * SMOOTH,
            z: prev.z + (p.z - prev.z) * SMOOTH_Z,
            visibility: p.visibility,
          };
        });
        this.poseAt = now;
      } else if (now - this.poseAt > LOST_MS) {
        this.pose = null;
        this.memory = newMemory();
      }
      this.report();
    }
    if (now - this.lightAt > LIGHT_MS) {
      this.lightAt = now;
      this.measureLight();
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

  /** The room's brightness, so the garment isn't lit brighter or darker than the person. */
  private measureLight() {
    const src = this.video ?? this.image;
    if (!src) return;
    this.pctx.drawImage(src, 0, 0, this.probe.width, this.probe.height);
    const d = this.pctx.getImageData(0, 0, this.probe.width, this.probe.height).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.3 * d[i]! + 0.59 * d[i + 1]! + 0.11 * d[i + 2]!;
    const mean = sum / (d.length / 4);
    this.brightness = Math.min(1.15, Math.max(0.55, 0.45 + mean / 220));
  }

  private drawSource(ctx: CanvasRenderingContext2D) {
    const src = this.video ?? this.image;
    if (!src || !this.canvas) return;
    const { width: W, height: H } = this.canvas;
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
    if (!ctx || !this.canvas || !this.renderer || !this.scene || !this.camera) return;
    this.drawSource(ctx);
    if (this.image) this.report();
    if (!this.pose || !this.look || bodyStatus(this.pose, this.look) === 'none') return;

    const { width: W, height: H } = this.canvas;
    const joints: Joint[] = this.pose.map((p) => ({ x: p.x * W, y: p.y * H, z: p.z * W, visibility: p.visibility ?? 0 }));
    const now = performance.now();
    const dt = this.image ? 0 : Math.min(0.05, Math.max(0.001, (now - (this.lastFrame || now)) / 1000));
    this.lastFrame = now;

    const shoulderGuess = 2 * Math.hypot(joints[11]!.x - joints[12]!.x, joints[11]!.y - joints[12]!.y);
    const surface = String(this.launch['surface'] ?? 'plain');
    const tileCm = Number(this.launch['tileCm'] ?? 0);
    // First pass sizes the tile from last frame's shoulders; good enough, they barely change.
    const shoulderPx = this.lastShoulderPx || shoulderGuess || W / 4;
    const pxPerCm = shoulderPx / 2 / (SHOULDER_CM / 2);
    const tilePx = tileCm > 0 ? tileCm * pxPerCm : shoulderPx / 3;
    const mesh = garmentMesh(joints, this.look, { tilePx, unwrap: surface === 'graphic' && !!this.bitmap }, this.image ? null : this.swing, dt || 1 / 60, this.memory);
    this.lastShoulderPx = mesh.shoulderPx;
    this.paintPrint(mesh);

    for (const piece of mesh.pieces) {
      let view = this.pieces.get(piece.name);
      if (view && view.rings !== piece.rings) {
        this.scene.remove(view.mesh);
        view.geometry.dispose();
        view = undefined;
      }
      if (!view) {
        const geometry = new this.T.BufferGeometry();
        geometry.setAttribute('position', new this.T.BufferAttribute(new Float32Array(piece.positions.length), 3));
        geometry.setAttribute('uv', new this.T.BufferAttribute(new Float32Array(piece.uvs.length), 2));
        geometry.setIndex(new this.T.BufferAttribute(tubeIndices(piece.rings, piece.segments), 1));
        const material = piece.kind === 'hidden' ? this.hiddenMat! : piece.name.startsWith('sleeve') ? this.sleeveMat! : this.clothMat!;
        const m = new this.T.Mesh(geometry, material);
        m.name = piece.name;
        m.frustumCulled = false;
        m.renderOrder = piece.kind === 'hidden' ? -1 : 0;
        this.scene.add(m);
        view = { mesh: m, geometry, rings: piece.rings };
        this.pieces.set(piece.name, view);
      }
      const pos = view.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < piece.positions.length; i += 3) {
        arr[i] = piece.positions[i]!;
        arr[i + 1] = -piece.positions[i + 1]!;
        arr[i + 2] = -piece.positions[i + 2]!;
      }
      pos.needsUpdate = true;
      const uv = view.geometry.getAttribute('uv') as THREE.BufferAttribute;
      (uv.array as Float32Array).set(piece.uvs);
      uv.needsUpdate = true;
      if (piece.kind === 'cloth') view.geometry.computeVertexNormals();
    }
    // Pieces this look no longer has (a different sleeve length).
    for (const [name, view] of this.pieces) {
      if (!mesh.pieces.some((p) => p.name === name)) {
        this.scene.remove(view.mesh);
        view.geometry.dispose();
        this.pieces.delete(name);
      }
    }

    this.hemi!.intensity = 1.5 * this.brightness;
    this.sun!.intensity = 1.6 * this.brightness;
    this.renderer.render(this.scene, this.camera);
    ctx.drawImage(this.renderer.domElement, 0, 0, W, H);
  }

  private lastShoulderPx = 0;
}
