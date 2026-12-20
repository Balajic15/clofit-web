import { describe, expect, it } from 'vitest';
import { HfQuotaError, HfSpace, jobError, readMessages } from './hf-space';
import { cutPerson, fashnCategory } from './look3d';

describe('Hugging Face demo client', () => {
  it('reads server-sent events, keeping an unfinished one for later', () => {
    const { messages, rest } = readMessages('data: {"msg":"estimation","rank":2}\n\ndata: {"msg":"heartbeat"}\n\ndata: {"msg":"process_');
    expect(messages.map((m) => m.msg)).toEqual(['estimation', 'heartbeat']);
    expect(rest).toBe('data: {"msg":"process_');
  });

  it('tells a used-up free allowance from other failures', () => {
    expect(jobError({ msg: 'process_completed', output: { title: 'ZeroGPU quota exceeded', error: 'You have exceeded your ZeroGPU runs limit.' } })).toBeInstanceOf(HfQuotaError);
    expect(jobError({ msg: 'process_completed', output: { error: 'CUDA out of memory' } })).not.toBeInstanceOf(HfQuotaError);
  });

  it('uploads, joins the queue in one session, and returns the finished data', async () => {
    const calls: string[] = [];
    const sse = (s: string) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(s)); c.close(); } }));
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url.replace('https://x.hf.space', '')}`);
      if (url.endsWith('/config')) return Response.json({ api_prefix: '/gradio_api', dependencies: [{ api_name: 'other' }, { api_name: 'try_on' }] });
      if (url.endsWith('/upload')) return Response.json(['/tmp/a.png']);
      if (url.endsWith('/queue/join')) {
        const body = JSON.parse(String(init!.body));
        expect(body.fn_index).toBe(1);
        return Response.json({ event_id: 'e1' });
      }
      return sse('data: {"msg":"process_completed","event_id":"other","success":true,"output":{"data":["no"]}}\n\ndata: {"msg":"process_completed","event_id":"e1","success":true,"output":{"data":[{"path":"/tmp/out.webp"}]}}\n\n');
    }) as typeof fetch;
    const s = new HfSpace('https://x.hf.space', fake);
    await s.connect();
    const f = await s.upload(new Blob(['x']), 'a.png');
    const out = await s.run('try_on', [f]);
    expect(out).toEqual([{ path: '/tmp/out.webp' }]);
    expect(calls).toEqual(['GET /config', 'POST /gradio_api/upload', 'POST /gradio_api/queue/join', `GET /gradio_api/queue/data?session_hash=${s.session}`]);
  });
});

describe('360° look pieces', () => {
  it('dresses kurtas past the hip, dresses and trousers as the right kind', () => {
    expect(fashnCategory({ shape: 'shirt', length: 'hip' })).toBe('tops');
    expect(fashnCategory({ shape: 'kurta', length: 'hip' })).toBe('tops');
    expect(fashnCategory({ shape: 'kurta', length: 'knee' })).toBe('one-pieces');
    expect(fashnCategory({ shape: 'dress', length: 'ankle' })).toBe('one-pieces');
    expect(fashnCategory({ shape: 'trousers', length: 'ankle' })).toBe('bottoms');
  });

  it('cuts the person out onto transparency and crops to them', () => {
    const w = 50, h = 50;
    const p = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(200) };
    const labels = new Uint8Array(w * h);
    for (let y = 10; y < 40; y++) for (let x = 20; x < 30; x++) labels[y * w + x] = 2;
    const c = cutPerson(p, labels);
    expect(c.width).toBeLessThan(20);
    expect(c.height).toBeGreaterThanOrEqual(30);
    expect(c.data[3]).toBe(0); // corner: background, now clear
    const mid = ((c.height >> 1) * c.width + (c.width >> 1)) * 4;
    expect(c.data[mid + 3]).toBe(255);
  });
});
