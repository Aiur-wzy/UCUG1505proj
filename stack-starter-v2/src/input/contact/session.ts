import { contactSnapshotMaxAgeMs, contactTapMaxMs } from './timing';
import { ContactClassifier, type ContactSignal } from './contactClassifier';
import { LineDecoder, parseLine } from './protocol';
import { bridgeTransport, VirtualTransport, type Transport } from './transport';
import { InputHost } from '../inputHost';
import './style.css';
export interface PlayerAction { id: string; label: string; run(): void; }
export class ContactSession {
  readonly root = document.createElement('section');
  mode: 'two-step' | 'direct' = 'two-step';
  private transport: Transport | null = null;
  private decoder = new LineDecoder();
  private nonce = ''; private generation = 0; private handshake = false; private helloAt = 0; private helloSent = 0;
  private classifier: ContactClassifier;
  private timer: ReturnType<typeof setInterval>;
  private actions: PlayerAction[] = []; private focused = ''; private revision = '';
  private gesture: { id: string; identity: string; target: string; captured: boolean } | null = null;
  private sequence = 0; private armedAt = 0; private lastPhase = '';
  private signal = new AbortController(); private status = 'Choose real Arduino or a virtual device.';
  private connectingAt = 0; private awaitingOpen = false; private pressAt = 0;
  private closing: Promise<void> = Promise.resolve();
  private surfaceAbort: AbortController | null = null;
  setSurface(surface: Window | null): void {
    this.surfaceAbort?.abort(); this.surfaceAbort = null;
    if (this.pending) this.abortTouch();
    if (!surface) return;
    const controller = new AbortController(); this.surfaceAbort = controller;
    surface.addEventListener('blur', () => { if (this.virtual && this.pending) this.abortTouch(); }, { signal: controller.signal });
    surface.document.addEventListener('visibilitychange', () => { if (surface.document.hidden && this.active) this.fail('Player controls hidden. Reconnect to discard buffered input.'); }, { signal: controller.signal });
    surface.addEventListener('pagehide', () => this.abortTouch(), { signal: controller.signal });
  }
  constructor(private host: InputHost, mount: HTMLElement, private options: () => PlayerAction[], private back: () => void) {
    this.root.className = 'contact-panel'; this.root.id = 'contact-panel';
    this.root.innerHTML = `
      <div class="contact-row"><select id="contact-source" aria-label="Contact device"><option value="virtual">Virtual contact</option><option value="real">Real Arduino (local bridge)</option></select><button id="contact-connect">Connect virtual device</button><button id="contact-disconnect">Disconnect</button></div>
      <div class="contact-row"><select id="contact-port" aria-label="Serial port"><option value="">Choose a port</option></select><button id="contact-refresh">Refresh ports</button><button id="contact-open">Open selected port</button></div>
      <p id="contact-status" role="status"></p><label>Confirmation <select id="contact-mode"><option value="two-step">Two-step: lock, then launch</option><option value="direct">Direct: lock and launch</option></select></label>
      <progress id="contact-progress" max="1" value="0" aria-label="Three second hold"></progress>
      <div id="calibration-complete" class="calibration-complete" role="status" aria-live="polite" hidden><p data-calibrated-player="A" hidden></p><p data-calibrated-player="B" hidden></p></div>
      `;
    mount.append(this.root);
    this.classifier = new ContactClassifier(s => this.event(s), reason => this.fail(reason));
    const on = (el: EventTarget, type: string, fn: EventListener) => el.addEventListener(type, fn, { signal: this.signal.signal });
    on(this.el('#contact-source'), 'change', () => { this.wantsContact = true; this.disconnect(); this.el('#contact-connect').textContent = this.virtual ? 'Connect virtual device' : 'Connect local bridge'; this.paint(); });
    on(this.el('#contact-connect'), 'click', () => this.connect());
    on(this.el('#contact-disconnect'), 'click', () => this.useKeyboardConfirmation());
    on(this.el('#contact-refresh'), 'click', () => this.transport?.send({ method: 'list', data: {} }));
    on(this.el('#contact-open'), 'click', () => this.open());
    on(this.el('#contact-mode'), 'change', () => this.setMode(this.el<HTMLSelectElement>('#contact-mode').value as typeof this.mode));
    on(window, 'blur', () => { if (this.virtual && this.pending) this.abortTouch(); });
    on(document, 'visibilitychange', () => { if (document.hidden) { this.abortTouch(); if (this.transport) this.fail('Page hidden. Reconnect the device to discard buffered input.'); } });
    this.timer = setInterval(() => this.tick(), 30);
    this.paint();
  }
  private el<T extends HTMLElement = HTMLElement>(q: string): T { return this.root.querySelector<T>(q)!; }
  private wantsContact = false;
  get preparation() {
    return { active: this.active, requested: this.wantsContact, virtual: this.virtual, testing: false,
      setupTarget: !this.transport ? '#contact-connect' : !this.virtual && !this.handshake && !this.awaitingOpen && !this.connectingAt && !this.helloAt ? this.el<HTMLSelectElement>('#contact-port').value ? '#contact-open' : '#contact-port' : '',
      ready: this.handshake && this.classifier.ready, mode: this.mode, pending: this.pending,
      long: this.pending && performance.now() - this.pressAt > contactTapMaxMs, status: this.status };
  }
  useKeyboardConfirmation(): void { this.disconnect(); this.wantsContact = false; }
  get virtual(): boolean { return this.el<HTMLSelectElement>('#contact-source').value === 'virtual'; }
  get active(): boolean { return this.transport !== null; }
  get pending(): boolean { return this.classifier.pressed; }
  setMode(mode: 'two-step' | 'direct'): void {
    const c = this.host.getContext();
    if (this.pending || c.phase === 'armed' || c.phase === 'resolving' || c.scene === 'calibration') return;
    this.mode = mode; this.el<HTMLSelectElement>('#contact-mode').value = mode; this.invalidate();
  }
  private identity(): string { const c = this.host.getContext(); return `${c.sessionId}/${c.contextId}/${this.revision}/${this.mode}`; }
  private invalidate(): void { this.gesture = null; this.host.clearContactCandidate(); }
  private event(signal: ContactSignal): void {
    if (signal === 'clear') { this.invalidate(); return; }
    const c = this.host.getContext();
    if (signal === 'down') {
      const id = `contact-${this.generation}-${++this.sequence}`;
      this.pressAt = performance.now();
      this.gesture = { id, identity: this.identity(), target: this.focused, captured: (c.phase !== 'armed' || performance.now() - this.armedAt >= 350) && this.host.captureContact(id, this.classifier.downAt) }; return;
    }
    const g = this.gesture;
    if (!g || g.identity !== this.identity()) return;
    if (c.phase === 'resolving') { this.invalidate(); return; }
    if (signal === 'hold') { this.invalidate(); this.back(); return; }
    if (c.scene === 'play' && !this.host.getSnapshot().paused && ['adjust', 'armed'].includes(c.phase)) {
      if (!g.captured || (c.phase === 'armed' && performance.now() - this.armedAt < 350)) return;
      const command = c.phase === 'armed' ? this.host.command('FIRE', {}, 'contact') : this.mode === 'direct' ? this.host.command('COMMIT_SHOT', { snapshotId: g.id }, 'contact') : this.host.command('ARM_SHOT', { snapshotId: g.id }, 'contact');
      command.commandId = g.id;
      try { const result = this.host.submit(command); this.status = result.accepted ? 'Contact accepted.' : `Not accepted: ${result.reason}`; }
      catch { this.status = 'Launch failed. No bird was used. Restart the round.'; }
    } else if (g.target === this.focused) {
      if (c.scene === 'play' && c.phase === 'select' && g.target.startsWith('bird-')) this.host.submit(this.host.command('SELECT_BALL', { ballTypeId: g.target.slice(5) }, 'contact'));
      else this.actions.find(a => a.id === g.target)?.run();
    }
    this.invalidate();
  }
  point(x: number, y: number, at: number): void {
    if (performance.now() - at > 250 || this.classifier.pressed) return;
    if (this.host.getContext().phase === 'select' && !this.host.getSnapshot().paused) {
      const bird = this.host.getBirdSelectionTargets?.().find(b => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom);
      if (bird) { this.focused = `bird-${bird.id}`; return; }
    }
  }
  async connect(): Promise<void> {
    this.wantsContact = true; this.disconnect(); const generation = this.generation;
    await this.closing; if (generation !== this.generation) return;
    this.connectingAt = performance.now();
    const receive = (m: unknown) => { if (generation === this.generation) this.receive(m); };
    if (this.virtual) { this.transport = new VirtualTransport(receive); this.transport.send({ method: 'list', data: {} }); this.open('VIRTUAL'); }
    else { this.status = 'Connecting to local bridge...'; this.transport = bridgeTransport(receive, r => { if (generation === this.generation) this.fail(r); }, () => { if (generation === this.generation) { this.connectingAt = 0; this.status = 'Bridge ready. Choose the UNO port.'; this.transport?.send({ method: 'list', data: {} }); } }); }
  }
  private open(port = this.el<HTMLSelectElement>('#contact-port').value): void {
    if (!port || this.handshake || this.awaitingOpen || !this.transport) return;
    this.awaitingOpen = true; this.connectingAt = performance.now();
    this.nonce = crypto.randomUUID(); this.helloAt = 0; this.decoder.reset(); this.classifier.reset();
    this.transport?.send({ method: 'openserial', data: { serialport: port, serialoptions: { baudRate: 9600 } } });
  }
  private receive(raw: unknown): void {
    if (!raw || typeof raw !== 'object' || !('method' in raw) || !('data' in raw)) return;
    const m = raw as { method: string; data: unknown };
    if (m.method === 'list' && Array.isArray(m.data)) { const select = this.el<HTMLSelectElement>('#contact-port'); const previousPort = select.value;
      const placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = 'Choose a port';
      select.replaceChildren(placeholder, ...m.data.filter((p): p is string => typeof p === 'string').map(p => { const o = document.createElement('option'); o.value = p; o.textContent = p; return o; }));
      if (m.data.includes(previousPort)) select.value = previousPort;
    }
    if (m.method === 'openserial' && this.awaitingOpen) { this.awaitingOpen = false; this.connectingAt = 0; this.helloAt = performance.now(); this.hello(); }
    if (m.method === 'data') {
      try {
        const line = this.decoder.byte(m.data); if (line === null) return;
        const p = parseLine(line); if (!p || p.nonce !== this.nonce) return;
        if (p.kind === 'READY') { if (this.handshake) return; this.handshake = true; this.status = 'Device protocol ready. Separate the contacts to rearm.'; }
        if (this.handshake) this.classifier.packet(p, performance.now());
      } catch { this.fail('Invalid bridge data. Reconnect.'); }
    }
    if (m.method === 'error' || m.method === 'close') this.fail(`Serial ${m.method}: ${String(m.data)}`);
  }
  private hello(): void { this.helloSent = performance.now(); this.transport?.send({ method: 'write', data: `CC1 HELLO ${this.nonce}\n` }); }
  simulateContact(value: boolean): void { if (this.transport instanceof VirtualTransport) this.transport.touch(value); }
  private abortTouch(): void { this.classifier.abortGesture(); this.host.setContactReady(false); this.simulateContact(false); }
  private fail(reason: string): void { this.disconnect(); this.status = reason; }
  disconnect(): void { this.generation++; const old = this.transport; this.transport = null; if (old) this.closing = Promise.resolve(old.close()); this.handshake = false; this.helloAt = 0; this.connectingAt = 0; this.awaitingOpen = false; this.decoder.reset(); this.classifier.reset(); this.abortTouch(); this.host.setContactReady(false); this.status = 'Disconnected.'; }
  private tick(): void {
    const now = performance.now(); this.classifier.tick(now);
    if (this.connectingAt && now - this.connectingAt > 5000) this.fail('Bridge or serial open timed out. Check the local server and selected port.');
    if (this.gesture && now - this.pressAt > contactSnapshotMaxAgeMs && this.host.getContext().phase === 'adjust') this.host.clearContactCandidate();
    if (this.transport && this.helloAt && !this.handshake) { if (now - this.helloAt > 5000) this.fail('No CC1 firmware response. Upload the contact sketch and reconnect.'); else if (now - this.helloSent > 750) this.hello(); }
    this.host.setContactReady(this.handshake && this.classifier.ready);
    const c = this.host.getContext(); if (c.phase === 'armed' && this.lastPhase !== 'armed') this.armedAt = now; this.lastPhase = c.phase;
    const next = this.options(), revision = next.map(a => a.id).join('|'); this.actions = next;
    if (revision !== this.revision) {
      this.revision = revision; this.invalidate(); this.focused = next[0]?.id ?? '';
    }
    if (this.gesture && this.gesture.identity !== this.identity()) { this.invalidate(); this.classifier.abortGesture(); }
    this.paint();
  }
  private paint(): void {
    this.el('#contact-status').textContent = `${this.virtual ? 'SIMULATED INPUT · ' : ''}${this.status}${this.classifier.ready ? ' Contact ready.' : ''}`;
    this.el<HTMLProgressElement>('#contact-progress').value = this.classifier.progress;
    this.el('#contact-port').parentElement!.hidden = this.virtual;
    this.el<HTMLButtonElement>('#contact-open').disabled = !this.transport || !this.el<HTMLSelectElement>('#contact-port').value || this.awaitingOpen || this.handshake;
    const c = this.host.getContext(); this.el<HTMLSelectElement>('#contact-mode').disabled = this.pending || c.phase === 'armed' || c.phase === 'resolving' || c.scene === 'calibration';
    const guide = this.root.parentElement?.querySelector<HTMLButtonElement>('#landing-preview'); if (guide) guide.disabled = this.pending;
  }
  destroy(): void { this.disconnect(); this.surfaceAbort?.abort(); clearInterval(this.timer); this.signal.abort(); this.root.remove(); }
}
