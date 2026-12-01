import { contactTapMaxMs } from './timing';
import type { Packet } from './protocol';
export type ContactSignal = 'down' | 'tap' | 'hold' | 'clear';
/** Device timestamps measure duration; host time handles liveness and progress. */
export class ContactClassifier {
  ready = false; progress = 0; pressed = false;
  // Last accepted electrical level, independent of whether this press can become a gesture.
  contactDown: boolean | null = null;
  downAt = 0;
  private seq = 0; private ms = -1; private offset = 0; private seen = -Infinity;
  private openSince = -Infinity; private started = 0; private startedHost = 0; private held = false;
  private suppressed = false;
  constructor(private emit: (signal: ContactSignal) => void, private fault: (message: string) => void) {}
  reset(): void { this.contactDown = null; this.ready = false; this.seq = 0; this.ms = -1; this.seen = -Infinity; this.openSince = -Infinity; this.clear(); }
  clear(): void { this.pressed = false; this.progress = 0; this.held = false; this.suppressed = true; this.emit('clear'); }
  packet(p: Packet, now: number, monitorOnly = false): void {
    if (p.kind === 'READY') { this.reset(); this.offset = now - p.ms; this.ms = p.ms; this.seen = now; return; }
    if (p.seq <= this.seq) return;
    const offsetSample = now - p.ms;
    const age = offsetSample - this.offset;
    const missing = !monitorOnly && p.seq !== this.seq + 1;
    if (missing || p.ms < this.ms || age > 250 || age < -100) {
      const message = missing ? 'Contact sequence gap.' : p.ms < this.ms || age < -100 ? 'Contact clock changed.' : 'A contact packet arrived late.';
      this.reset();
      if (!monitorOnly) this.fault(message);
      return;
    }
    // Allow gradual clock drift on fresh heartbeats; a delayed burst cannot move the baseline by its full delay.
    const drift = p.kind === 'STATE' ? Math.min(5, Math.max(0, p.ms - this.ms) * 0.005) : 0;
    this.offset = Math.min(this.offset + drift, offsetSample);
    this.seq = p.seq; this.ms = p.ms; this.seen = now;
    // Follow the level and sequence for a later duel, without starting a gesture.
    if (monitorOnly && this.pressed) this.abortGesture();
    if (p.kind === 'STATE' && this.pressed && !p.down) {
      this.reset(); this.fault('Contact state changed without an edge.'); return;
    }
    this.contactDown = p.down;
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
    if (!monitorOnly && p.kind === 'EDGE' && !this.pressed) {
      if (!this.ready || now - this.openSince < 100) { this.suppressed = true; return; }
      this.pressed = true; this.started = p.ms; this.startedHost = now; this.downAt = p.ms + this.offset; this.held = false; this.emit('down');
    } else if (!this.pressed) { this.ready = false; this.suppressed = true; }
    this.openSince = -Infinity;
  }
  tick(now: number, monitorOnly = false): void {
    if (now - this.seen > 1500 && Number.isFinite(this.seen)) {
      this.reset();
      if (!monitorOnly) this.fault('Contact heartbeat lost.');
      return;
    }
    if (monitorOnly && this.pressed) this.abortGesture();
    if (!this.pressed && Number.isFinite(this.openSince) && now - this.openSince >= 100 && now - this.seen <= 650) { this.ready = true; this.suppressed = false; }
    if (!this.pressed || this.suppressed) return;
    this.progress = Math.min(1, (now - this.startedHost) / 3000);
    if (!this.held && now - this.startedHost >= 3000 && now - this.seen <= 650) { this.held = true; this.emit('hold'); }
  }
  abortGesture(): void { this.clear(); this.ready = false; this.openSince = -Infinity; }
}
