import type * as THREE_NS from 'three';

/** How the model turns: where it faces, and how fast it is still turning after a flick. */
export interface Spin {
  yaw: number;
  /** Radians a second. */
  speed: number;
}

/** After the finger lifts, the turn slows smoothly to a stop. */
export function coast(s: Spin, dt: number, slowing = 3.5): Spin {
  const speed = s.speed * Math.exp(-slowing * dt);
  const yaw = s.yaw + ((s.speed - speed) / slowing || 0);
  return { yaw, speed: Math.abs(speed) < 0.03 ? 0 : speed };
}

/** One finger-width of drag turns the model this far: a full turn across about 1.2 screen widths. */
export function radiansPerPixel(width: number): number {
  return (2 * Math.PI) / Math.max(200, width * 1.2);
}

const MAX_TILT = 0.3;
const MIN_ZOOM = 0.7;
const MAX_ZOOM = 2.2;

/**
 * Shows a 3D model (GLB) that turns all the way round under the finger, smoothly,
 * keeps gliding a little after a flick, and stops. No turning on its own.
 */
export class ModelViewer {
  private THREE!: typeof THREE_NS;
  private renderer?: THREE_NS.WebGLRenderer;
  private scene?: THREE_NS.Scene;
  private camera?: THREE_NS.PerspectiveCamera;
  private pivot?: THREE_NS.Group;
  private dist = 3;
  private spin: Spin = { yaw: 0, speed: 0 };
  private tilt = 0;
  private zoom = 1;
  private pointers = new Map<number, { x: number; y: number }>();
  private drag: { x: number; y: number; yaw: number; tilt: number; t: number; lastX: number; lastT: number; speed: number } | null = null;
  private pinch: { d: number; zoom: number } | null = null;
  private raf = 0;
  private last = 0;
  private dirty = true;
  private resize?: ResizeObserver;
  private off: (() => void)[] = [];

  constructor(private canvas: HTMLCanvasElement) {}

  async load(glb: Blob): Promise<void> {
    this.THREE = await import('three');
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const T = this.THREE;
    this.renderer = new T.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.scene = new T.Scene();
    this.scene.add(new T.HemisphereLight(0xffffff, 0x8a8f99, 2.4));
    const key = new T.DirectionalLight(0xffffff, 1.1);
    key.position.set(1, 2, 3);
    this.scene.add(key);
    this.camera = new T.PerspectiveCamera(30, 1, 0.01, 100);

    const url = URL.createObjectURL(glb);
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      const model = gltf.scene;
      const box = new T.Box3().setFromObject(model);
      const size = box.getSize(new T.Vector3());
      model.position.sub(box.getCenter(new T.Vector3()));
      this.pivot = new T.Group();
      this.pivot.add(model);
      this.scene.add(this.pivot);
      this.dist = Math.max(size.y, size.x * 1.3) * 2.3;
      // Image-to-3D models usually face away from +Z: start facing the camera.
      this.spin = { yaw: Math.PI, speed: 0 };
    } finally {
      URL.revokeObjectURL(url);
    }
    this.fit();
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(this.canvas);
    this.listen();
    this.raf = requestAnimationFrame(this.frame);
  }

  private fit() {
    if (!this.renderer || !this.camera) return;
    const w = this.canvas.clientWidth || 300, h = this.canvas.clientHeight || 400;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  private listen() {
    const c = this.canvas;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      c.addEventListener(type, fn as EventListener, opts);
      this.off.push(() => c.removeEventListener(type, fn as EventListener));
    };
    on('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        const t = performance.now();
        this.spin.speed = 0;
        this.drag = { x: e.clientX, y: e.clientY, yaw: this.spin.yaw, tilt: this.tilt, t, lastX: e.clientX, lastT: t, speed: 0 };
      } else if (this.pointers.size === 2) {
        this.drag = null;
        this.pinch = { d: this.spread(), zoom: this.zoom };
      }
    });
    on('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch && this.pointers.size === 2) {
        this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (this.pinch.zoom * this.spread()) / Math.max(1, this.pinch.d)));
      } else if (this.drag) {
        const k = radiansPerPixel(c.clientWidth);
        this.spin.yaw = this.drag.yaw + (e.clientX - this.drag.x) * k;
        this.tilt = Math.min(MAX_TILT, Math.max(-MAX_TILT, this.drag.tilt + (e.clientY - this.drag.y) * k * 0.5));
        const t = performance.now();
        const dt = (t - this.drag.lastT) / 1000;
        if (dt > 0.008) {
          // Smoothed finger speed, so a flick keeps the model gliding.
          this.drag.speed = 0.7 * ((e.clientX - this.drag.lastX) * k) / dt + 0.3 * this.drag.speed;
          this.drag.lastX = e.clientX;
          this.drag.lastT = t;
        }
      }
      this.dirty = true;
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.drag && this.pointers.size === 0) {
        const still = performance.now() - this.drag.lastT > 80;
        this.spin.speed = still ? 0 : Math.max(-12, Math.min(12, this.drag.speed));
      }
      this.drag = null;
      if (this.pointers.size < 2) this.pinch = null;
    };
    on('pointerup', up);
    on('pointercancel', up);
    on('wheel', (e) => {
      e.preventDefault();
      this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * Math.exp(-e.deltaY * 0.0015)));
      this.dirty = true;
    }, { passive: false });
  }

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 1;
  }

  /** Turns by a step, for the buttons and the keyboard. */
  nudge(radians: number) {
    this.spin = { yaw: this.spin.yaw + radians, speed: 0 };
    this.dirty = true;
  }

  private frame = (now: number) => {
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    if (!this.drag && this.spin.speed) {
      this.spin = coast(this.spin, dt);
      this.dirty = true;
    }
    if (this.dirty && this.renderer && this.scene && this.camera && this.pivot) {
      this.pivot.rotation.set(this.tilt, this.spin.yaw, 0);
      const d = this.dist / this.zoom;
      this.camera.position.set(0, 0, d);
      this.camera.lookAt(0, 0, 0);
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  /** The current view as a picture, on white. */
  async snapshot(): Promise<Blob | null> {
    if (!this.renderer) return null;
    const src = this.canvas;
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0);
    return new Promise((res) => out.toBlob(res, 'image/jpeg', 0.92));
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resize?.disconnect();
    this.off.forEach((f) => f());
    this.scene?.traverse((o) => {
      const m = o as THREE_NS.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if ((v as THREE_NS.Texture)?.isTexture) (v as THREE_NS.Texture).dispose();
        mat.dispose();
      }
    });
    this.renderer?.dispose();
  }
}
