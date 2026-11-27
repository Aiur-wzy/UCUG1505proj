import { contactTapMaxMs } from './timing';
import type { Packet } from './protocol';
export type ContactSignal = 'down' | 'tap' | 'hold' | 'clear';
/** Device timestamps measure duration; host time handles liveness and progress. */
export class ContactClassifier {
  ready = false; progress = 0; pressed = false;
  downAt = 0;
  private seq = 0; private ms = -1; private offset = 0; private seen = -Infinity;
  private openSince = -Infinity; private started = 0; private startedHost = 0; private held = false;
  private suppressed = false;
  constructor(private emit: (signal: ContactSignal) => void, private fault: (message: string) => void) {}
  reset(): void { this.ready = false; this.seq = 0; this.ms = -1; this.seen = -Infinity; this.openSince = -Infinity; this.clear(); }
  clear(): void { this.pressed = false; this.progress = 0; this.held = false; this.suppressed = true; this.emit('clear'); }
  packet(p: Packet, now: number): void {
    if (p.kind === 'READY') { this.reset(); this.offset = now - p.ms; this.ms = p.ms; this.seen = now; return; }
    if (p.seq <= this.seq) return;
    if (p.seq !== this.seq + 1 || p.ms < this.ms || now - (p.ms + this.offset) > 250 || now - (p.ms + this.offset) < -100) {
      this.reset(); this.fault('Contact stream expired or reset. Reconnect.'); return;
    }
    this.seq = p.seq; this.ms = p.ms; this.seen = now;
    this.offset = Math.min(this.offset, now - p.ms);
    if (p.kind === 'STATE' && this.pressed && !p.down) {
      this.reset(); this.fault('Contact state changed without an edge. Reconnect.'); return;
    }
    if (!p.down) {
      if (this.pressed) {
        const elapsed = p.ms - this.started;
        this.pressed = false;
        if (!this.suppressed && !this.held) {
          if (elapsed >= 3000) { this.held = true; this.emit('hold'); }
          else if (elapsed >= 8 && elapsed <= contactTapMaxMs) this.emit('tap');
        }
        this.clear(); this.openSince = now;
      }
      if (!Number.isFinite(this.openSince)) this.openSince = now;
      if (now - this.openSince >= 100) { this.ready = true; this.suppressed = false; }
      return;
    }
    if (p.kind === 'EDGE' && !this.pressed) {
      if (!this.ready || now - this.openSince < 100) { this.suppressed = true; return; }
      this.pressed = true; this.started = p.ms; this.startedHost = now; this.downAt = p.ms + this.offset; this.held = false; this.emit('down');
    } else if (!this.pressed) { this.ready = false; this.suppressed = true; }
    this.openSince = -Infinity;
  }
  tick(now: number): void {
    if (now - this.seen > 1500 && Number.isFinite(this.seen)) { this.reset(); this.fault('Contact heartbeat lost. Reconnect.'); return; }
    if (!this.pressed && Number.isFinite(this.openSince) && now - this.openSince >= 100 && now - this.seen <= 650) { this.ready = true; this.suppressed = false; }
    if (!this.pressed || this.suppressed) return;
    this.progress = Math.min(1, (now - this.startedHost) / 3000);
    if (!this.held && now - this.startedHost >= 3000 && now - this.seen <= 650) { this.held = true; this.emit('hold'); }
  }
  abortGesture(): void { this.clear(); this.ready = false; this.openSince = -Infinity; }
}
