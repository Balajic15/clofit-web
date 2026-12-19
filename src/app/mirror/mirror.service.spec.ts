import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GarmentSpec } from '../shared/garment-spec';
import { MIRROR_BACKEND, type LensRequests, type MirrorBackend } from './mirror-backend';
import { MirrorService } from './mirror.service';

const SPEC: GarmentSpec = { shape: 'kurta', sleeve: 'full', length: 'knee', baseColor: '#1f3a5f', surface: 'pattern', confidence: 0.9, unsure: [] };

class FakeBackend implements MirrorBackend {
  configured = true;
  requests?: LensRequests;
  applied: { shape: string; launch: Record<string, string | number> }[] = [];
  stopped = 0;
  async start(_c: HTMLCanvasElement, _s: MediaStream | HTMLImageElement, requests: LensRequests) {
    this.requests = requests;
  }
  async applyLens(shape: string, launch: Record<string, string | number>) {
    this.applied.push({ shape, launch });
  }
  fps() {
    return 30;
  }
  async stop() {
    this.stopped++;
  }
}

function fakeStream() {
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  return { stream: { getTracks: () => tracks } as unknown as MediaStream, tracks };
}

const text = async (b: ArrayBuffer | undefined) => new TextDecoder().decode(b);

describe('MirrorService', () => {
  let backend: FakeBackend;
  let mirror: MirrorService;
  const canvas = document.createElement('canvas');

  beforeEach(() => {
    backend = new FakeBackend();
    TestBed.configureTestingModule({ providers: [{ provide: MIRROR_BACKEND, useValue: backend }] });
    mirror = TestBed.inject(MirrorService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('refuses wear before start', async () => {
    await expect(mirror.wear(SPEC, new Blob(['a']))).rejects.toThrow(/Start the mirror/);
    expect(backend.applied).toEqual([]);
  });

  it('get_cloth returns the fabric given to the latest wear call, never an older one', async () => {
    const { stream } = fakeStream();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) } });
    await mirror.start(canvas, 'camera');

    await mirror.wear(SPEC, new Blob(['first'], { type: 'image/webp' }));
    await mirror.wear({ ...SPEC, shape: 'dress', length: 'ankle' }, new Blob(['second'], { type: 'image/webp' }));
    expect(await text((await backend.requests!.getCloth())?.data)).toBe('second');

    // A wear that lands while the older picture is still being read still wins.
    let release!: () => void;
    const slow = new Blob(['slow'], { type: 'image/webp' });
    const gate = new Promise<void>((r) => (release = r));
    const realRead = slow.arrayBuffer.bind(slow);
    vi.spyOn(slow, 'arrayBuffer').mockImplementation(async () => {
      await gate;
      return realRead();
    });
    await mirror.wear(SPEC, slow);
    const pending = backend.requests!.getCloth();
    await mirror.wear(SPEC, new Blob(['newest'], { type: 'image/webp' }));
    release();
    expect(await text((await pending)?.data)).toBe('newest');
    expect(backend.applied.at(-1)!.launch).toMatchObject({ shape: 'kurta', sleeve: 'full', length: 'knee', baseColor: '#1f3a5f', surface: 'pattern' });
  });

  it('stop turns off every camera track', async () => {
    const { stream, tracks } = fakeStream();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) } });
    await mirror.start(canvas, 'camera');
    mirror.stop();
    await Promise.resolve();
    for (const t of tracks) expect(t.stop).toHaveBeenCalledOnce();
    expect(mirror.running()).toBe(false);
    expect(backend.stopped).toBe(1);
    // And nothing answers get_cloth any more.
    expect(await backend.requests!.getCloth()).toBeNull();
  });

  it('names a blocked camera clearly', async () => {
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' })) },
    });
    await expect(mirror.start(canvas, 'camera')).rejects.toThrow(/camera is blocked/);
    expect(mirror.problem()).toBe('camera_blocked');
  });

  it('says when nobody is in view, and clears it when a body shows', async () => {
    const { stream } = fakeStream();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) } });
    await mirror.start(canvas, 'camera');
    backend.requests!.reportStatus('partial');
    expect(mirror.problem()).toBe('no_body');
    backend.requests!.reportStatus('full');
    expect(mirror.problem()).toBeNull();
  });

  it('explains when Camera Kit is not set up', async () => {
    backend.configured = false;
    await expect(mirror.start(canvas, 'camera')).rejects.toThrow(/not set up/);
  });
});
