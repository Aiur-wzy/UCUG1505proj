import { ContactClassifier, type ContactSignal } from './contactClassifier';
import { LineDecoder, parseLine } from './protocol';
import { bridgeTransport, VirtualTransport, type Transport, type VirtualFault } from './transport';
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
  private sequence = 0; private armedAt = 0; private lastPhase = ''; private scanAt = 0; private virtualTimer?: ReturnType<typeof setTimeout>;
  private signal = new AbortController(); private status = 'Choose real Arduino or a virtual device.'; private tests = 0;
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
    this.root.innerHTML = `<h2>Player controls</h2><p class="small-note">Tap and release to confirm. Hold continuously for 3 seconds to go back. A released partial hold does nothing.</p>
      <div class="contact-row"><select id="contact-source" aria-label="Contact device"><option value="virtual">Virtual contact</option><option value="real">Real Arduino (local bridge)</option></select><button id="contact-connect">Connect virtual device</button><button id="contact-disconnect">Disconnect</button></div>
      <div class="contact-row"><select id="contact-port" aria-label="Serial port"><option value="">Choose a port</option></select><button id="contact-refresh">Refresh ports</button><button id="contact-open">Open selected port</button></div>
      <p id="contact-status" role="status"></p><label>Confirmation <select id="contact-mode"><option value="two-step">Two-step: lock, then launch</option><option value="direct">Direct: lock and launch</option></select></label>
      <progress id="contact-progress" max="1" value="0" aria-label="Three second hold"></progress>
      <div id="contact-virtual" class="contact-row"><button id="contact-touch">Touch / Hold</button><button id="contact-tap">Tap</button><button id="contact-hold">Hold 3 s</button><button id="contact-abort">Cancel touch</button></div>
      <label><input type="checkbox" id="contact-test"> Contact test only (no game actions)</label><button id="finish-test" hidden>Finish testing</button><p id="contact-count">Test taps: 0</p>
      <details><summary>Virtual fault tests</summary><div class="contact-row"><button data-fault="gap">Sequence gap</button><button data-fault="duplicate">Duplicate</button><button data-fault="stale">Stale event</button><button data-fault="heartbeat">Stop heartbeat</button><button data-fault="reset">Board reset</button><button data-fault="disconnect">Unplug</button><button data-fault="bounce">Debounced bounce model</button><button data-fault="overflow">Oversized line</button></div></details>
      <label><input type="checkbox" id="contact-scan"> Scan options automatically (1.2 s)</label><p id="contact-focus" role="status">Choose an option below or point with the gloves.</p><div id="player-actions" class="player-actions"></div>`;
    mount.prepend(this.root);
    this.classifier = new ContactClassifier(s => this.event(s), reason => this.fail(reason));
    const on = (el: EventTarget, type: string, fn: EventListener) => el.addEventListener(type, fn, { signal: this.signal.signal });
    on(this.el('#contact-source'), 'change', () => { this.wantsContact = true; this.disconnect(); this.el('#contact-connect').textContent = this.virtual ? 'Connect virtual device' : 'Connect local bridge'; this.paint(); });
    on(this.el('#contact-connect'), 'click', () => this.connect());
    on(this.el('#contact-disconnect'), 'click', () => this.disconnect());
    on(this.el('#contact-refresh'), 'click', () => this.transport?.send({ method: 'list', data: {} }));
    on(this.el('#contact-open'), 'click', () => this.open());
    on(this.el('#contact-mode'), 'change', () => this.setMode(this.el<HTMLSelectElement>('#contact-mode').value as typeof this.mode));
    on(this.el('#contact-tap'), 'click', () => this.pulse(100));
    on(this.el('#contact-hold'), 'click', () => this.pulse(3150));
    on(this.el('#contact-abort'), 'click', () => this.abortTouch());
    on(this.el('#contact-test'), 'change', () => { this.tests = 0; this.abortTouch(); });
    on(this.el('#finish-test'), 'click', () => {
      this.el<HTMLInputElement>('#contact-test').checked = false;
      this.abortTouch();
    });
    on(this.el('#contact-scan'), 'change', () => { this.scanAt = performance.now(); });
    const touch = this.el<HTMLButtonElement>('#contact-touch');
    on(touch, 'pointerdown', e => { touch.setPointerCapture((e as PointerEvent).pointerId); this.touch(true); });
    on(touch, 'pointerup', () => this.touch(false)); on(touch, 'pointercancel', () => this.abortTouch());
    on(touch, 'keydown', e => { const k = e as KeyboardEvent; if (k.code === 'Space') { k.preventDefault(); k.stopPropagation(); if (!k.repeat) this.touch(true); } });
    on(touch, 'keyup', e => { const k = e as KeyboardEvent; if (k.code === 'Space') { k.preventDefault(); k.stopPropagation(); this.touch(false); } });
    on(touch, 'blur', () => { if (this.pending) this.abortTouch(); });
    on(this.root, 'click', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-player-action],[data-fault]'); if (!b) return;
      if (b.dataset.fault && this.transport instanceof VirtualTransport) this.transport.inject(b.dataset.fault as VirtualFault);
      if (b.dataset.playerAction && !this.classifier.pressed && !this.el<HTMLInputElement>('#contact-test').checked) this.actions.find(a => a.id === b.dataset.playerAction)?.run();
    });
    on(window, 'blur', () => { if (this.virtual && this.pending) this.abortTouch(); });
    on(document, 'visibilitychange', () => { if (document.hidden) { this.abortTouch(); if (this.transport) this.fail('Page hidden. Reconnect the device to discard buffered input.'); } });
    this.timer = setInterval(() => this.tick(), 30);
    this.paint();
  }
  private el<T extends HTMLElement = HTMLElement>(q: string): T { return this.root.querySelector<T>(q)!; }
  private wantsContact = false;
  get preparation() {
    return { active: this.active, requested: this.wantsContact, virtual: this.virtual, testing: this.el<HTMLInputElement>('#contact-test').checked,
      setupTarget: !this.transport ? '#contact-connect' : !this.virtual && !this.handshake && !this.awaitingOpen && !this.connectingAt && !this.helloAt ? this.el<HTMLSelectElement>('#contact-port').value ? '#contact-open' : '#contact-port' : '',
      ready: this.handshake && this.classifier.ready, mode: this.mode, pending: this.pending,
      long: this.pending && performance.now() - this.pressAt > 600, status: this.status };
  }
  useKeyboardConfirmation(): void { this.el<HTMLInputElement>('#contact-test').checked = false; this.disconnect(); this.wantsContact = false; }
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
      this.gesture = { id, identity: this.identity(), target: this.focused, captured: this.focused !== 'manual-ready' && (c.phase !== 'armed' || performance.now() - this.armedAt >= 350) && this.host.captureContact(id, this.classifier.downAt) }; return;
    }
    const g = this.gesture;
    if (!g || g.identity !== this.identity()) return;
    if (this.el<HTMLInputElement>('#contact-test').checked) { if (signal === 'tap') this.tests++; this.invalidate(); return; }
    if (c.phase === 'resolving') { this.invalidate(); return; }
    if (signal === 'hold') { this.invalidate(); this.back(); return; }
    if (g.target === 'manual-ready') {
      this.invalidate();
      if (g.target === this.focused) this.options().find(action => action.id === g.target)?.run();
      return;
    }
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
    if (this.actions.some(action => action.id === 'manual-ready')) return;
    if (performance.now() - at > 250 || this.classifier.pressed || this.el<HTMLInputElement>('#contact-scan').checked) return;
    if (this.host.getContext().phase === 'select' && !this.host.getSnapshot().paused) {
      const bird = this.host.getBirdSelectionTargets?.().find(b => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom);
      if (bird) { this.focused = `bird-${bird.id}`; return; }
    }
    const view = this.root.ownerDocument.defaultView!;
    const px = x * view.innerWidth, py = y * view.innerHeight;
    const target = [...this.el('#player-actions').querySelectorAll<HTMLElement>('button')].find(el => { const r = el.getBoundingClientRect(); return px >= r.left && px <= r.right && py >= r.top && py <= r.bottom; });
    if (target) this.focused = target.dataset.playerAction!;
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
  private touch(value: boolean): void { if (this.transport instanceof VirtualTransport) this.transport.touch(value); }
  private pulse(ms: number): void { if (this.classifier.pressed) return; this.touch(true); this.virtualTimer = setTimeout(() => this.touch(false), ms); }
  private abortTouch(): void { clearTimeout(this.virtualTimer); this.classifier.abortGesture(); this.host.setContactReady(false); this.touch(false); }
  private fail(reason: string): void { this.disconnect(); this.status = reason; }
  disconnect(): void { this.generation++; const old = this.transport; this.transport = null; if (old) this.closing = Promise.resolve(old.close()); this.handshake = false; this.helloAt = 0; this.connectingAt = 0; this.awaitingOpen = false; this.decoder.reset(); this.classifier.reset(); this.abortTouch(); this.host.setContactReady(false); this.status = 'Disconnected.'; }
  private tick(): void {
    const now = performance.now(); this.classifier.tick(now);
    if (this.connectingAt && now - this.connectingAt > 5000) this.fail('Bridge or serial open timed out. Check the local server and selected port.');
    if (this.gesture && now - this.pressAt > 630 && this.host.getContext().phase === 'adjust') this.host.clearContactCandidate();
    if (this.transport && this.helloAt && !this.handshake) { if (now - this.helloAt > 5000) this.fail('No CC1 firmware response. Upload the contact sketch and reconnect.'); else if (now - this.helloSent > 750) this.hello(); }
    this.host.setContactReady(this.handshake && this.classifier.ready);
    const c = this.host.getContext(); if (c.phase === 'armed' && this.lastPhase !== 'armed') this.armedAt = now; this.lastPhase = c.phase;
    const next = this.options(), revision = next.map(a => a.id).join('|'); this.actions = next;
    if (revision !== this.revision) {
      this.revision = revision; this.invalidate(); this.focused = next[0]?.id ?? '';
      this.el('#player-actions').replaceChildren(...next.map(a => { const b = document.createElement('button'); b.dataset.playerAction = a.id; b.textContent = a.label; return b; }));
    }
    if (this.gesture && this.gesture.identity !== this.identity()) { this.invalidate(); this.classifier.abortGesture(); }
    if (this.el<HTMLInputElement>('#contact-scan').checked && !this.classifier.pressed && now - this.scanAt >= 1200 && next.length) { this.scanAt = now; this.focused = next[(next.findIndex(a => a.id === this.focused) + 1) % next.length].id; }
    this.paint();
  }
  private paint(): void {
    this.el('#contact-status').textContent = `${this.virtual ? 'SIMULATED INPUT · ' : ''}${this.status}${this.classifier.ready ? ' Contact ready.' : ''}`;
    this.el<HTMLProgressElement>('#contact-progress').value = this.classifier.progress;
    this.el('#finish-test').hidden = !this.el<HTMLInputElement>('#contact-test').checked;
    this.el('#contact-count').textContent = `Test taps: ${this.tests}`;
    this.el('#contact-virtual').hidden = !this.virtual;
    this.el('#contact-port').parentElement!.hidden = this.virtual;
    this.el<HTMLButtonElement>('#contact-open').disabled = !this.transport || !this.el<HTMLSelectElement>('#contact-port').value || this.awaitingOpen || this.handshake;
    const c = this.host.getContext(); this.el<HTMLSelectElement>('#contact-mode').disabled = this.pending || c.phase === 'armed' || c.phase === 'resolving' || c.scene === 'calibration';
    const guide = this.root.parentElement?.querySelector<HTMLButtonElement>('#landing-preview'); if (guide) guide.disabled = this.pending;
    this.el('#contact-focus').textContent = this.pending ? `Hold ${Math.min(3, this.classifier.progress * 3).toFixed(1)} / 3 s · release quickly to confirm` : `Focus: ${this.actions.find(a => a.id === this.focused)?.label ?? (c.phase === 'adjust' ? this.mode === 'direct' ? 'Tap to launch' : 'Tap to lock' : c.phase === 'armed' ? 'Tap to launch' : 'Waiting')}`;
    for (const b of this.el('#player-actions').querySelectorAll<HTMLElement>('button')) b.classList.toggle('contact-focused', b.dataset.playerAction === this.focused);
  }
  destroy(): void { this.disconnect(); this.surfaceAbort?.abort(); clearInterval(this.timer); this.signal.abort(); this.root.remove(); }
}
