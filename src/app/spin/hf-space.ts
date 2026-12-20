/**
 * A small client for a public Hugging Face demo (a Gradio app), called straight from the phone.
 * Each phone gets its own free GPU allowance from Hugging Face this way, rather than every
 * shopper sharing one server's. Works with Gradio 4 and later.
 */

export interface FileData {
  path: string;
  url?: string;
  orig_name?: string;
  meta: { _type: 'gradio.FileData' };
}

/** Hugging Face's free daily GPU allowance for this phone (or network) is used up. */
export class HfQuotaError extends Error {}
/** The demo failed or could not be reached. */
export class HfError extends Error {}

export interface QueueMessage {
  msg: string;
  event_id?: string;
  rank?: number;
  success?: boolean;
  output?: { data?: unknown[]; error?: string | null; title?: string };
}

/** Splits server-sent events into messages; returns what's left of the last, unfinished one. */
export function readMessages(buffer: string): { messages: QueueMessage[]; rest: string } {
  const messages: QueueMessage[] = [];
  const blocks = buffer.split(/\r?\n\r?\n/);
  const rest = blocks.pop() ?? '';
  for (const block of blocks) {
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .join('\n');
    if (!data) continue;
    try {
      messages.push(JSON.parse(data) as QueueMessage);
    } catch {
      // Not JSON (a comment or keep-alive): skip.
    }
  }
  return { messages, rest };
}

/** The error a finished job reports, as the right kind of error. */
export function jobError(m: QueueMessage): Error {
  const text = [m.output?.title, m.output?.error].filter(Boolean).join(': ') || 'The AI demo could not finish.';
  return /ZeroGPU|GPU quota|quota exceeded|runs limit/i.test(text) ? new HfQuotaError(text) : new HfError(text);
}

export class HfSpace {
  readonly session = Math.random().toString(36).slice(2, 13);
  private prefix = '';
  private deps: { api_name?: string | false }[] = [];

  constructor(
    readonly base: string,
    private fetchFn: typeof fetch = (u, i) => fetch(u, i),
  ) {}

  async connect(): Promise<void> {
    const r = await this.fetchFn(`${this.base}/config`).catch(() => null);
    if (!r?.ok) throw new HfError('The AI demo is not reachable right now. Please try again in a little while.');
    const cfg = (await r.json()) as { api_prefix?: string; dependencies: { api_name?: string | false }[] };
    this.prefix = cfg.api_prefix ?? '';
    this.deps = cfg.dependencies ?? [];
  }

  private api(path: string): string {
    return `${this.base}${this.prefix}${path}`;
  }

  /** The number Gradio uses for one of the demo's functions. */
  fnIndex(apiName: string): number {
    const i = this.deps.findIndex((d) => d.api_name === apiName);
    if (i < 0) throw new HfError(`The AI demo has changed (no "${apiName}"). Please tell the shop.`);
    return i;
  }

  async upload(blob: Blob, name: string): Promise<FileData> {
    const f = new FormData();
    f.append('files', blob, name);
    const r = await this.fetchFn(this.api('/upload'), { method: 'POST', body: f });
    if (!r.ok) throw new HfError('The photo could not be sent to the AI demo.');
    const [path] = (await r.json()) as string[];
    return { path: path!, orig_name: name, meta: { _type: 'gradio.FileData' } };
  }

  /** Runs one of the demo's functions and waits for its answer. Calls in one HfSpace share a session. */
  async run(apiName: string, data: unknown[], onQueue?: (place: number) => void): Promise<unknown[]> {
    const join = await this.fetchFn(this.api('/queue/join'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data, fn_index: this.fnIndex(apiName), trigger_id: null, session_hash: this.session, event_data: null }),
    });
    if (!join.ok) throw new HfError('The AI demo is busy or down. Please try again in a little while.');
    const { event_id } = (await join.json()) as { event_id: string };
    const stream = await this.fetchFn(this.api(`/queue/data?session_hash=${this.session}`));
    if (!stream.ok || !stream.body) throw new HfError('The AI demo stopped answering.');
    const reader = stream.body.getReader();
    const text = new TextDecoder();
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw new HfError('The AI demo stopped answering.');
        const out = readMessages(buf + text.decode(value, { stream: true }));
        buf = out.rest;
        for (const m of out.messages) {
          if (m.event_id && m.event_id !== event_id) continue;
          if (m.msg === 'estimation' && typeof m.rank === 'number') onQueue?.(m.rank);
          if (m.msg === 'process_completed') {
            if (!m.success || !m.output?.data) throw jobError(m);
            return m.output.data;
          }
        }
      }
    } finally {
      void reader.cancel().catch(() => undefined);
    }
  }

  /** Downloads a file the demo made. */
  async download(file: FileData | { value?: FileData }): Promise<Blob> {
    const f = ('path' in file ? file : file.value) as FileData | undefined;
    if (!f?.path) throw new HfError('The AI demo sent nothing back.');
    const url = f.url ?? this.api(`/file=${f.path}`);
    const r = await this.fetchFn(url);
    if (!r.ok) throw new HfError('The result could not be downloaded.');
    return r.blob();
  }
}
