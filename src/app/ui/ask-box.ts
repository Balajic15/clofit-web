import { Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import type { Garment } from '../core/models';
import { Icon } from './icons';
import { Stitch } from './loader';

/** "Show me something blue for a wedding": asks the agent, which picks from the shop's rack. */
@Component({
  selector: 'app-ask-box',
  imports: [FormsModule, Icon, Stitch],
  template: `
    <form class="ask" (submit)="$event.preventDefault(); send()">
      <label class="sr-only" for="ask">Ask for a colour or occasion</label>
      <input id="ask" name="ask" [(ngModel)]="text" [placeholder]="placeholder()" autocomplete="off" maxlength="300" />
      <button type="submit" class="icon-btn" [disabled]="busy() || !text.trim()" aria-label="Ask">
        @if (busy()) { <app-stitch [size]="11" label="Thinking" /> }
        @else { <app-icon name="send" /> }
      </button>
    </form>
    @if (reply()) {
      <p class="reply" role="status">{{ reply() }}</p>
    }
    @if (confirmId()) {
      <div class="row">
        <button type="button" class="btn" (click)="answer(true)">Yes, save it</button>
        <button type="button" class="btn btn-outline" (click)="answer(false)">No</button>
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 8px; }
    .ask { display: flex; gap: 8px; background: #fff; border-radius: 26px; padding: 4px 4px 4px 16px; align-items: center; }
    .ask input { flex: 1; min-width: 0; border: 0; background: none; font-size: 17px; font-weight: 600; min-height: 44px; }
    .ask input:focus-visible { outline: none; }
    .ask:focus-within { outline: 3px solid #1a1d3a; outline-offset: 2px; }
    .reply { background: rgba(255,255,255,.85); border-radius: 14px; padding: 10px 14px; font-size: 16px; line-height: 1.35; font-weight: 600; }
  `,
})
export class AskBox {
  private api = inject(ApiService);
  readonly rackToken = input<string | undefined>(undefined);
  readonly placeholder = input('Ask: something blue for a wedding');
  readonly items = output<Garment[]>();
  readonly wear = output<Garment>();
  readonly saved = output<string>();
  text = '';
  readonly busy = signal(false);
  readonly reply = signal('');
  readonly confirmId = signal<string | null>(null);

  async send() {
    const message = this.text.trim();
    if (!message) return;
    this.text = '';
    await this.run({ message, rackToken: this.rackToken() });
  }

  async answer(yes: boolean) {
    const id = this.confirmId();
    this.confirmId.set(null);
    if (id) await this.run({ confirm: { id, yes }, rackToken: this.rackToken() });
  }

  private async run(body: Parameters<ApiService['agent']>[0]) {
    this.busy.set(true);
    this.reply.set('');
    try {
      for await (const ev of this.api.agent(body)) {
        if (ev.type === 'text') this.reply.set(ev.text);
        else if (ev.type === 'error') this.reply.set(ev.message);
        else if (ev.type === 'items') this.items.emit(ev.items);
        else if (ev.type === 'wear') this.wear.emit(ev.garment);
        else if (ev.type === 'confirm') this.confirmId.set(ev.id);
        else if (ev.type === 'saved') this.saved.emit(ev.lookId);
      }
    } finally {
      this.busy.set(false);
    }
  }
}
