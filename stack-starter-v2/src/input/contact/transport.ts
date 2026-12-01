import { DebounceModel } from './debounceModel';
export type VirtualFault = 'gap' | 'stale' | 'duplicate' | 'heartbeat' | 'reset' | 'disconnect' | 'bounce' | 'overflow';
export interface Transport { send(message: object): void; close(): void | Promise<void>; }
interface DesktopSerial {
  isBackground(): boolean;
  command(id: string, method: string, data?: string): Promise<void>;
  subscribe(id: string, receive: (packet: { method: string; data: unknown }) => void): () => void;
}
declare global { interface Window { flockSerial?: DesktopSerial; } }
export function realTransport(receive: (data: unknown) => void, closed: (reason: string) => void, opened: () => void): Transport {
  const desktop = window.flockSerial;
  if (!desktop) return bridgeTransport(receive, closed, opened);
  const id = crypto.randomUUID();
  let active = true;
  const error = (reason: unknown) => { if (active) closed(`Serial error: ${String(reason)}`); };
  const unsubscribe = desktop.subscribe(id, packet => {
    if (!active) return;
    if (packet.method === 'bytes' && Array.isArray(packet.data)) {
      for (const data of packet.data) { if (active) receive({ method: 'data', data }); }
    } else receive(packet);
  });
  void desktop.command(id, 'connect').then(() => { if (active) opened(); }).catch(error);
  return {
    send(message: { method?: string; data?: { serialport?: string } | string }) {
      const { method, data } = message;
      if (method) void desktop.command(id, method, typeof data === 'string' ? data : data?.serialport).catch(error);
    },
    async close() { active = false; unsubscribe(); await desktop.command(id, 'close').catch(() => {}); },
  };
}
export function bridgeTransport(receive: (data: unknown) => void, closed: (reason: string) => void, opened: () => void): Transport {
  const socket = new WebSocket('ws://127.0.0.1:8081');
  socket.onopen = opened;
  socket.onmessage = e => { try { if (typeof e.data !== 'string' || e.data.length > 8192) throw Error(); receive(JSON.parse(e.data)); } catch { closed('Malformed bridge message'); } };
  socket.onerror = () => closed('Local bridge unavailable. Start the serial server.');
  socket.onclose = () => closed('Bridge disconnected');
  return { send: data => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data)); },
    close: () => new Promise<void>(resolve => {
      socket.onopen = null; socket.onerror = null; socket.onclose = null;
      const done = () => { clearTimeout(timeout); socket.onmessage = null; socket.onclose = null; socket.close(); resolve(); };
      const timeout = setTimeout(done, 500);
      if (socket.readyState !== WebSocket.OPEN) { done(); return; }
      socket.onclose = done;
      socket.onmessage = e => { try { if (JSON.parse(e.data).method === 'close') done(); } catch { done(); } };
      socket.send(JSON.stringify({ method: 'close', data: {} }));
    }) };
}
/** Mimics the installed bridge envelope and CC1 device, without sockets or hardware. */
export class VirtualTransport implements Transport {
  private nonce = ''; private seq = [0, 0]; private start = performance.now(); private down = [false, false]; private alive = true;
  private timer: ReturnType<typeof setInterval>;
  private tasks: ReturnType<typeof setTimeout>[] = [];
  constructor(private receive: (data: unknown) => void) { this.timer = setInterval(() => this.state(), 500); }
  private ms(): number { return Math.floor(performance.now() - this.start); }
  private line(value: string): void { if (this.alive) for (const byte of new TextEncoder().encode(value + '\n')) this.receive({ method: 'data', data: byte }); }
  send(message: { method?: string; data?: unknown }): void {
    if (!this.alive) return;
    if (message.method === 'list') this.receive({ method: 'list', data: ['VIRTUAL'] });
    if (message.method === 'openserial') this.receive({ method: 'openserial', data: {} });
    if (message.method === 'write' && typeof message.data === 'string') {
      const nonce = /^CC1 HELLO ([a-zA-Z0-9-]+)\s*$/.exec(message.data)?.[1];
      if (nonce) {
        clearInterval(this.timer); this.timer = setInterval(() => this.state(), 500);
        this.nonce = nonce; this.seq.fill(0); this.line(`CC1 READY ${nonce} 2 ${this.ms()}`); this.state();
      }
    }
  }
  state(): void {
    if (!this.nonce) return;
    for (const channel of [0, 1]) this.line(`CC1 STATE ${this.nonce} ${++this.seq[channel]} ${this.ms()} ${channel} ${this.down[channel] ? 1 : 0}`);
  }
  touch(down: boolean, channel = 0): void {
    if (down === this.down[channel] || !this.nonce) return;
    this.down[channel] = down;
    this.line(`CC1 EDGE ${this.nonce} ${++this.seq[channel]} ${this.ms()} ${channel} ${down ? 'DOWN' : 'UP'}`);
  }
  inject(kind: VirtualFault): void {
    if (kind === 'disconnect') { this.receive({ method: 'close', data: 'VIRTUAL' }); this.close(); return; }
    if (kind === 'reset') { clearInterval(this.timer); this.seq.fill(0); this.start = performance.now(); this.nonce = ''; return; }
    if (kind === 'overflow') { this.line('x'.repeat(129)); this.state(); return; }
    if (kind === 'bounce') {
      const model = new DebounceModel();
      for (let t = 0; t < 400; t++) {
        const raw = (t >= 110 && t < 114) || (t >= 116 && t < 118) || (t >= 120 && t < 200) || (t >= 205 && t < 208);
        const edge = model.sample(raw, t); if (edge !== null) this.tasks.push(setTimeout(() => this.touch(edge), t));
      }
      return;
    }
    if (kind === 'heartbeat') { clearInterval(this.timer); return; }
    if (kind === 'gap') this.seq[0]++;
    if (kind === 'stale') { this.tasks.push(setTimeout(() => this.line(`CC1 STATE ${this.nonce} ${++this.seq[0]} 0 0 0`), 300)); return; }
    if (kind === 'duplicate') { this.line(`CC1 STATE ${this.nonce} ${this.seq[0]} ${this.ms()} 0 0`); return; }
    this.state();
  }
  close(): void { this.alive = false; clearInterval(this.timer); this.tasks.forEach(clearTimeout); this.tasks = []; }
}
