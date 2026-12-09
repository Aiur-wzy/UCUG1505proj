import { contactSnapshotMaxAgeMs, contactTapMaxMs } from './timing';
import { ContactClassifier, type ContactSignal } from './contactClassifier';
import { LineDecoder, parseLine } from './protocol';
import { realTransport, VirtualTransport, type Transport } from './transport';
import { InputHost } from '../inputHost';
import './style.css';
export interface PlayerAction { id: string; label: string; run(): void; }
export class ContactSession {
  readonly root = document.createElement('section');
  mode: 'two-step' | 'direct' = 'two-step';
  private transport: Transport | null = null;
  private decoder = new LineDecoder();
  private nonce = ''; private generation = 0; private handshake = false; private helloAt = 0; private helloSent = 0;
  private classifiers: ContactClassifier[];
  private channels = 0;
  private lastOwner = 0;
  private ownerSince = -Infinity;
  private get classifier(): ContactClassifier { return this.classifiers[this.owner()]; }
  private owner(): number {
    const state = this.host.getSnapshot();
    const player = state.context.scene === 'calibration' ? this.calibratingPlayer() : state.context.activePlayerId;
    return state.mode === 'duel' && player === 'B' ? 1 : 0;
  }
  private syncOwner(): void {
    const owner = this.owner();
    if (this.lastOwner === owner) return;
    this.lastOwner = owner;
    this.ownerSince = performance.now();
    this.invalidate();
    if (this.classifiers[owner].pressed) this.classifiers[owner].abortGesture();
  }
  private supportsMode(): boolean { return this.channels === 2 || this.host.getSnapshot().mode === 'solo'; }
  private monitorOnly(channel: number): boolean { return channel === 1 && this.host.getSnapshot().mode === 'solo'; }
  private timer: ReturnType<typeof setInterval>;
  private actions: PlayerAction[] = []; private revision = '';
  private gesture: { id: string; identity: string; target: string; captured: boolean } | null = null;
  private sequence = 0; private armedAt = 0; private lastPhase = '';
  private signal = new AbortController(); private status = 'Choose real Arduino or a virtual device.';
  private paintedStatus = '';
  private connectingAt = 0; private awaitingOpen = false; private pressAt = 0;
  private closing: Promise<void> = Promise.resolve();
  private desiredPort = '';
  private confirmedPort = '';
  private retryAt = 0;
  private retryDelay = 500;
  private suspended = false;
  private surfaceAbort: AbortController | null = null;
  setSurface(surface: Window | null): void {
    this.surfaceAbort?.abort(); this.surfaceAbort = null;
    if (this.virtual && this.pending) this.abortTouch();
    if (!surface) return;
    const controller = new AbortController(); this.surfaceAbort = controller;
    surface.addEventListener('blur', () => { if (this.virtual && this.pending) this.abortTouch(); }, { signal: controller.signal });
    surface.addEventListener('pagehide', () => { if (this.virtual && this.pending) this.abortTouch(); }, { signal: controller.signal });
  }
  constructor(private host: InputHost, mount: HTMLElement, private options: () => PlayerAction[], private back: () => void, private calibratingPlayer: () => 'A' | 'B' | undefined) {
    this.root.className = 'contact-panel'; this.root.id = 'contact-panel';
    this.root.innerHTML = `
      <div class="contact-row"><select id="contact-source" aria-label="Contact device"><option value="virtual">Virtual contact</option><option value="real">Real Arduino (local bridge)</option></select><button id="contact-connect">Connect virtual device</button><button id="contact-disconnect">Disconnect</button></div>
      <div class="contact-row"><select id="contact-port" aria-label="Serial port"><option value="">Choose a port</option></select><button id="contact-refresh">Refresh ports</button><button id="contact-open">Open selected port</button></div>
      <p id="contact-status" role="status"></p>
      <p id="contact-last-issue" hidden></p>
      <dl id="contact-levels" aria-label="Copper contacts on one UNO">
        ${['1P · A · D2', '2P · B · D3'].map((label, channel) => `<div data-contact-channel="${channel}"><dt>${label}${channel === 1 ? '<small data-monitor-only>Monitor only</small>' : ''}</dt><dd role="status"></dd></div>`).join('')}
      </dl>
      <label>Confirmation <select id="contact-mode"><option value="two-step">Two-step: lock, then launch</option><option value="direct">Direct: lock and launch</option></select></label>
      <progress id="contact-progress" max="1" value="0" aria-label="Three second hold"></progress>
      <div id="calibration-complete" class="calibration-complete" role="status" aria-live="polite" hidden><p data-calibrated-player="A" hidden></p><p data-calibrated-player="B" hidden></p></div>
      `;
    mount.append(this.root);
    if (window.flockSerial) {
      const source = this.el<HTMLSelectElement>('#contact-source');
      source.value = 'real';
      source.selectedOptions[0].textContent = 'Real Arduino (desktop USB)';
      this.el('#contact-connect').textContent = 'Connect desktop USB';
    }
    this.classifiers = [0, 1].map(channel => new ContactClassifier(signal => {
      if (!this.suspended && channel === this.owner() && this.supportsMode()) this.event(signal);
    }, reason => { this.noteIssue(reason); this.resync(reason); }));
    const on = (el: EventTarget, type: string, fn: EventListener) => el.addEventListener(type, fn, { signal: this.signal.signal });
    on(this.el('#contact-source'), 'change', () => { this.wantsContact = true; this.disconnect(); this.el('#contact-connect').textContent = this.virtual ? 'Connect virtual device' : window.flockSerial ? 'Connect desktop USB' : 'Connect local bridge'; this.paint(); });
    on(this.el('#contact-connect'), 'click', () => this.connect());
    on(this.el('#contact-disconnect'), 'click', () => this.useKeyboardConfirmation());
    on(this.el('#contact-refresh'), 'click', () => this.transport?.send({ method: 'list', data: {} }));
    on(this.el('#contact-open'), 'click', () => this.open());
    on(this.el('#contact-mode'), 'change', () => this.setMode(this.el<HTMLSelectElement>('#contact-mode').value as typeof this.mode));
    on(window, 'blur', () => { if (this.virtual && this.pending) this.abortTouch(); });
    on(document, 'visibilitychange', () => this.visibilityChanged());
    on(window, 'flock-window-visibility', () => this.visibilityChanged());
    this.visibilityChanged();
    this.timer = setInterval(() => this.tick(), 30);
    this.paint();
  }
  private el<T extends HTMLElement = HTMLElement>(q: string): T { return this.root.querySelector<T>(q)!; }
  private wantsContact = false;
  get preparation() {
    return { active: this.active, requested: this.wantsContact, virtual: this.virtual, testing: false,
      setupTarget: !this.transport ? '#contact-connect' : !this.virtual && !this.handshake && !this.awaitingOpen && !this.connectingAt && !this.helloAt ? this.el<HTMLSelectElement>('#contact-port').value ? '#contact-open' : '#contact-port' : '',
      ready: !this.suspended && this.handshake && this.supportsMode() && this.classifier.ready, mode: this.mode, pending: this.pending,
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
      if (this.classifier.downAt < this.ownerSince) return;
      this.pressAt = performance.now();
      if (c.previewSource === 'motion' && c.inputEnabled && (c.phase === 'select' || c.phase === 'adjust')) {
        const feedback = this.host.getSnapshot().feedback;
        if (feedback?.selectionPoint && feedback.focusedBallId) {
          // Consume the closing edge. Its release must never lock or launch a newly selected bird.
          this.invalidate();
          this.host.submit(this.host.command('SELECT_BALL', { ballTypeId: feedback.focusedBallId }, 'contact'));
          return;
        }
      }
      this.gesture = { id, identity: this.identity(), target: this.currentTarget(), captured: (c.phase !== 'armed' || performance.now() - this.armedAt >= 350) && this.host.captureContact(id, this.classifier.downAt) }; return;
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
    } else if (g.target === this.currentTarget()) {
      if (c.scene === 'play' && c.phase === 'select' && g.target.startsWith('bird-')) this.host.submit(this.host.command('SELECT_BALL', { ballTypeId: g.target.slice(5) }, 'contact'));
      else this.actions.find(a => a.id === g.target)?.run();
    }
    this.invalidate();
  }
  private currentTarget(): string {
    const { context, paused } = this.host.getSnapshot();
    if (!paused && context.scene === 'play' && context.phase === 'select' && context.previewSource === 'motion') {
      return '';
    }
    return this.actions[0]?.id ?? '';
  }
  async connect(): Promise<void> {
    if (this.active || this.retryAt) return;
    this.wantsContact = true;
    await this.startTransport();
  }
  private async startTransport(): Promise<void> {
    const generation = ++this.generation;
    await this.closing; if (generation !== this.generation) return;
    this.connectingAt = performance.now();
    const receive = (m: unknown) => { if (generation === this.generation) this.receive(m); };
    if (this.virtual) { this.transport = new VirtualTransport(receive); this.transport.send({ method: 'list', data: {} }); this.open('VIRTUAL'); }
    else {
      this.status = window.flockSerial ? 'Connecting to desktop USB...' : 'Connecting to local bridge...';
      this.transport = realTransport(receive, r => { if (generation === this.generation) this.fail(r); }, () => {
        if (generation !== this.generation) return;
        this.connectingAt = performance.now();
        this.status = window.flockSerial ? 'Choose the UNO port.' : 'Bridge ready. Choose the UNO port.';
        this.transport?.send({ method: 'list', data: {} });
      });
    }
  }
  private open(port = this.el<HTMLSelectElement>('#contact-port').value): void {
    if (!port || this.handshake || this.awaitingOpen || this.helloAt || !this.transport) return;
    this.desiredPort = port;
    this.awaitingOpen = true; this.connectingAt = performance.now();
    this.decoder.reset(); this.classifiers.forEach(c => c.reset());
    this.transport?.send({ method: 'openserial', data: { serialport: port, serialoptions: { baudRate: 9600 } } });
  }
  private receive(raw: unknown): void {
    if (!raw || typeof raw !== 'object' || !('method' in raw) || !('data' in raw)) return;
    const m = raw as { method: string; data: unknown };
    if (m.method === 'list' && Array.isArray(m.data)) { const select = this.el<HTMLSelectElement>('#contact-port'); const previousPort = select.value;
      if (!this.awaitingOpen) this.connectingAt = 0;
      const placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = 'Choose a port';
      select.replaceChildren(placeholder, ...m.data.filter((p): p is string => typeof p === 'string').map(p => { const o = document.createElement('option'); o.value = p; o.textContent = p; return o; }));
      if (m.data.includes(previousPort)) select.value = previousPort;
      if (this.desiredPort && !this.handshake && !this.helloAt && !this.awaitingOpen) {
        if (m.data.includes(this.desiredPort)) {
          this.retryAt = 0; select.value = this.desiredPort; this.open(this.desiredPort);
        } else this.scheduleRetry('Selected port is unavailable.');
      }
    }
    if (m.method === 'openserial' && this.awaitingOpen) { this.awaitingOpen = false; this.connectingAt = 0; this.beginHandshake(); }
    if (m.method === 'data') {
      try {
        const line = this.decoder.byte(m.data); if (line === null) return;
        const p = parseLine(line); if (!p || p.nonce !== this.nonce) return;
        this.syncOwner();
        const now = performance.now();
        if (p.kind === 'READY') {
          // A retried HELLO resets firmware sequence counters even if its first READY arrived late.
          if (this.handshake) { this.invalidate(); this.host.setContactReady(false, true); }
          this.handshake = true; this.confirmedPort = this.desiredPort; this.helloAt = 0; this.retryDelay = 500; this.channels = p.channels ?? 1;
          this.status = this.suspended ? 'Input paused while the game is hidden.' : 'Device protocol ready. Separate the contacts to rearm.';
          for (const c of this.classifiers.slice(0, this.channels)) c.packet(p, now);
        } else if (this.handshake && p.channel < this.channels) {
          this.classifiers[p.channel].packet(p, now, this.monitorOnly(p.channel));
          this.paintContactLevels();
        }
      } catch {
        if (this.handshake) { this.noteIssue('Invalid contact data.'); this.resync('Invalid contact data.'); }
      }
    }
    if (m.method === 'error' || m.method === 'close') this.fail(`Serial ${m.method}: ${String(m.data)}`);
  }
  private beginHandshake(): void {
    // Echoed on every UART line. Retries share this id so a delayed READY is still usable.
    this.nonce = crypto.randomUUID().replaceAll('-', '').slice(0, 16);
    this.helloAt = performance.now();
    this.hello();
  }
  private hello(): void {
    this.helloSent = performance.now();
    this.transport?.send({ method: 'write', data: `CC1 HELLO ${this.nonce}\n` });
  }
  private resync(reason: string): void {
    if (!this.handshake && !this.helloAt) return;
    this.handshake = false;
    this.decoder.reset();
    this.invalidate();
    this.classifiers.forEach(c => c.reset());
    this.host.setContactReady(false, true);
    this.status = reason + ' Synchronizing on the open port.';
    this.beginHandshake();
  }
  private visibilityChanged(): void {
    const hidden = document.hidden || !!window.flockSerial?.isBackground();
    if (this.suspended === hidden) return;
    this.suspended = hidden;
    if (!this.transport) return;
    if (hidden) {
      this.abortTouch();
      if (this.handshake || this.helloAt) this.status = 'Input paused while the game is hidden.';
      return;
    }
    this.resync('Resuming input.');
  }
  simulateContact(value: boolean, channel = this.owner()): void { if (this.transport instanceof VirtualTransport) this.transport.touch(value, channel); }
  private abortTouch(): void { this.classifier.abortGesture(); this.host.setContactReady(false); this.simulateContact(false); }
  private fail(reason: string): void {
    if (this.retryDelay === 500) this.noteIssue(reason);
    this.releaseTransport();
    this.scheduleRetry(reason);
  }
  private scheduleRetry(reason: string): void {
    this.status = reason;
    if (!this.wantsContact) return;
    this.retryAt = performance.now() + this.retryDelay;
    this.retryDelay = Math.min(this.retryDelay * 2, 4000);
    this.status += this.desiredPort ? ` · Retrying ${this.desiredPort} automatically.` : ' · Retrying the connection automatically.';
  }
  disconnect(): void {
    this.el('#contact-last-issue').hidden = true;
    this.desiredPort = ''; this.confirmedPort = ''; this.retryAt = 0; this.retryDelay = 500;
    this.releaseTransport();
    this.status = 'Disconnected.';
  }
  private noteIssue(reason: string): void {
    const label = this.el('#contact-last-issue');
    label.hidden = false;
    label.textContent = 'Last connection issue · ' + new Date().toLocaleTimeString() + ' · ' + reason;
  }
  private releaseTransport(): void {
    this.generation++;
    const old = this.transport; this.transport = null;
    if (old) this.closing = Promise.resolve(old.close());
    this.handshake = false; this.helloAt = 0; this.connectingAt = 0; this.awaitingOpen = false;
    this.decoder.reset(); this.invalidate(); this.classifiers.forEach(c => c.reset()); this.host.setContactReady(false);
  }
  private tick(): void {
    this.syncOwner();
    const now = performance.now();
    if (this.retryAt && now >= this.retryAt) {
      this.retryAt = 0;
      if (this.transport) { this.connectingAt = now; this.transport.send({ method: 'list', data: {} }); }
      else void this.startTransport();
    }
    if (this.handshake) for (let channel = 0; channel < this.channels; channel++) {
      this.classifiers[channel].tick(now, this.monitorOnly(channel));
    }
    if (this.connectingAt && now - this.connectingAt > 5000) this.fail('Device connection timed out.');
    if (this.gesture && now - this.pressAt > contactSnapshotMaxAgeMs && this.host.getContext().phase === 'adjust') this.host.clearContactCandidate();
    if (this.transport && this.helloAt && !this.handshake) {
      const elapsed = now - this.helloAt;
      if (elapsed > 20000 && this.confirmedPort && this.confirmedPort === this.desiredPort) {
        this.fail('The previously connected device has not answered for 20 seconds.');
      } else {
        if (elapsed > 5000) this.status = 'Port open. Still waiting for a CC1 firmware response.';
        if (now - this.helloSent > (elapsed > 5000 ? 2000 : 750)) this.hello();
      }
    }
    this.host.setContactReady(!this.suspended && this.handshake && this.supportsMode() && this.classifier.ready);
    const c = this.host.getContext(); if (c.phase === 'armed' && this.lastPhase !== 'armed') this.armedAt = now; this.lastPhase = c.phase;
    const next = this.options(), revision = next.map(a => a.id).join('|'); this.actions = next;
    if (revision !== this.revision) {
      this.revision = revision; this.invalidate();
    }
    if (this.gesture && this.gesture.identity !== this.identity()) { this.invalidate(); this.classifier.abortGesture(); }
    this.paint();
  }
  private paintContactLevels(): void {
    this.el('[data-monitor-only]').hidden = !this.monitorOnly(1);
    this.root.querySelectorAll<HTMLElement>('[data-contact-channel]').forEach((row, channel) => {
      const level = this.classifiers[channel].contactDown;
      let label: string;
      if (!this.transport) label = 'Not connected';
      else if (this.handshake && channel >= this.channels) label = 'Channel unavailable';
      else if (!this.handshake || level === null) label = 'Waiting for signal';
      else label = level ? 'Pads touching' : 'Pads apart';
      if (row.dataset.level === label) return;
      row.dataset.level = label;
      row.querySelector('dd')!.textContent = label;
    });
  }
  private paint(): void {
    this.paintContactLevels();
    const status = this.handshake && !this.supportsMode() ? 'Duel needs the two-channel UNO sketch (A: D2, B: D3).' :
      `${this.virtual ? 'SIMULATED INPUT · ' : ''}${this.status}${!this.suspended && this.classifier.ready ? ' Contact ready.' : ''}`;
    if (this.paintedStatus !== status) { this.el('#contact-status').textContent = status; this.paintedStatus = status; }
    this.el<HTMLProgressElement>('#contact-progress').value = this.classifier.progress;
    this.el('#contact-port').parentElement!.hidden = this.virtual;
    this.el<HTMLButtonElement>('#contact-open').disabled = !this.transport || !this.el<HTMLSelectElement>('#contact-port').value || this.awaitingOpen || !!this.helloAt || this.handshake;
    const c = this.host.getContext(); this.el<HTMLSelectElement>('#contact-mode').disabled = this.pending || c.phase === 'armed' || c.phase === 'resolving' || c.scene === 'calibration';
    const guide = this.root.parentElement?.querySelector<HTMLButtonElement>('#landing-preview'); if (guide) guide.disabled = this.pending;
  }
  destroy(): void { this.disconnect(); this.surfaceAbort?.abort(); clearInterval(this.timer); this.signal.abort(); this.root.remove(); }
}
