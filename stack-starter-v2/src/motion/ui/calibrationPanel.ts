import type { PlayerId } from '../../shared/contract';
import type { ColorId, VisionConfig } from '../../shared/vision-worker';
import type { CalibrationStep } from '../calibration';
import type { GloveMode, HandPair, Observation } from '../types';
import { colorConfig, defaultGloveMode, sampleHue, validateColors, savedPreset, savePreset, type ColorPreset } from '../colors';
import { SyntheticScene } from '../dev/synthetic';
import type { VisionResult } from '../visionClient';
import './motion.css';

interface Actions {
  start: (camera: boolean) => void; stop: () => void;
  recalibrate: () => void;
  selectPlayer: (player: PlayerId) => void;
  configure: (mode: GloveMode, config: VisionConfig) => void;
  capture: (step: CalibrationStep) => void; save: (sign: 1 | -1) => void; cancel: () => void;
}
const steps: Record<CalibrationStep, string> = { neutral: 'Neutral pose', close: 'Close pose', far: 'Far pose' };
export class CalibrationPanel {
  readonly root = document.createElement('section');
  readonly canvas: HTMLCanvasElement;
  readonly video = document.createElement('video');
  readonly synthetic: SyntheticScene;
  private overlay: HTMLCanvasElement;
  private abort = new AbortController();
  private mode: GloveMode = defaultGloveMode;
  private preset = savedPreset();
  private config = colorConfig(this.mode, this.preset);
  private camera = false;
  private picking: ColorId | null = null;
  private dragging: ColorId | null = null;
  constructor(mount: HTMLElement, private actions: Actions, private screenSelection = false) {
    this.root.className = 'motion-panel';
    this.root.innerHTML = `
      <div class="motion-heading"><strong>Glove tracking</strong><span data-role="source-label">Not started</span></div>
      <div class="motion-toolbar"><label>Glove colors <select data-role="mode"><option value="green-green">Two green gloves</option><option value="red-green">Green + red</option></select></label>
      ${screenSelection ? '' : '<button type="button" data-action="camera">Start camera</button><button type="button" data-action="synthetic">Start simulation</button><button type="button" data-action="stop">Stop input</button>'}</div>
      <button type="button" data-action="recalibrate" disabled>Recalibrate active player</button>
      <div class="motion-toolbar"><label>Color preset <select data-role="color-preset">
        <option value="measured">Lime gloves · 99° ±25°</option>
        <option value="wide">Green · 120° ±25°</option>
        <option value="original">Original green · 120° ±18°</option>
        <option value="custom" disabled>Custom sample</option>
      </select></label></div>
      <p class="motion-help">Face the camera and keep both gloves separately visible. The line between your hands points along the shot: vertical is straight ahead, leaning right aims right, leaning left aims left. Spread your hands for power.</p>
      <div class="motion-view"><canvas width="320" height="240" data-role="image"></canvas><canvas width="320" height="240" data-role="overlay" aria-label="Glove preview. Drag the gloves in simulation mode."></canvas></div>
      <p data-role="status" role="status">Choose an input source. Simulation needs no camera permission.</p>
      <div class="motion-metrics"><span>Aim <b data-role="angle">—</b></span><span>Power <b data-role="power">—</b></span><span>Ready <b data-role="ready">No</b></span></div>
      <p class="motion-small" data-role="timing">Waiting for frames</p>
      ${screenSelection ? '' : `<div class="motion-slots" data-role="slots"></div>
      <fieldset data-role="simulation" hidden><legend>Simulation · drag the colored gloves</legend>
        <label>Aim angle <input data-sim="angle" type="range" min="-85" max="85" step="1" value="0"></label>
        <label>Hand distance <input data-sim="distance" type="range" min="32" max="224" step="1" value="100"></label>
        <label>Hand midpoint X <input data-sim="midpointX" type="range" min="40" max="280" step="1" value="160"></label>
        <label>Hand midpoint Y <input data-sim="midpointY" type="range" min="24" max="216" step="1" value="125"></label>
        <label>Background noise <input data-sim="noise" type="range" min="0" max="1" step="0.05" value="0.35"></label>
        <label>Brightness <input data-sim="brightness" type="range" min="0.1" max="1" step="0.05" value="1"></label>
        <div class="motion-checks"><label><input data-sim="hideAnchor" type="checkbox">Hide left glove</label><label><input data-sim="hideGuide" type="checkbox">Hide right glove</label><label><input data-sim="distractor" type="checkbox">Similar-color distractor</label><label><input data-sim="fragmented" type="checkbox">Split gloves and color specks</label></div>
      </fieldset>`}
      <fieldset data-role="calibration" hidden><legend data-role="calibration-title">Three-pose calibration</legend>
        <div class="calibration-players" role="group" aria-label="Choose a player to calibrate"><button type="button" data-calibration-player="A" aria-pressed="true">Player A</button><button type="button" data-calibration-player="B" aria-pressed="false">Player B</button></div>
        <div class="motion-toolbar">${(Object.keys(steps) as CalibrationStep[]).map((step, i) => `<button type="button" data-capture="${step}">${i + 1}. ${steps[step]}</button>`).join('')}</div>
        <progress data-role="progress" max="1" value="0"></progress><p data-role="calibration-note">Record the three poses in order.</p>
        <label class="motion-inline"><input type="checkbox" data-role="invert">Invert aim direction</label>
        <label class="motion-inline"><input type="checkbox" data-role="confirm-direction">Confirmed: turning right increases aim; spreading hands increases power</label>
        <div class="motion-toolbar"><button type="button" data-action="save" disabled>Save calibration</button><button type="button" data-action="cancel">Cancel calibration</button></div>
      </fieldset>
      <details data-role="colors"><summary>Color settings & sampling</summary><p class="motion-small">Recalibrate after changing colors. Choose a sample button, then click the center of a glove.</p>
        <div class="motion-toolbar"><button type="button" data-pick="anchor">Sample left glove</button><button type="button" data-pick="guide">Sample right glove</button></div>
        <label>Left hue <input data-color="anchor" type="range" min="0" max="359" value="${this.config.colors[0].hueDeg}"></label>
        <label>Right hue <input data-color="guide" type="range" min="0" max="359" value="${this.config.colors[1].hueDeg}"></label>
        <label>Hue tolerance ±° <input data-color="span" type="range" min="5" max="35" value="${this.config.colors[0].halfWidthDeg}"></label>
        <label>Minimum saturation <input data-color="saturation" type="range" min="0.15" max="0.85" step="0.05" value="${this.config.colors[0].saturationMin}"></label>
        <label>Minimum brightness <input data-color="value" type="range" min="0.1" max="0.8" step="0.05" value="${this.config.colors[0].valueMin}"></label>
      </details>
      `;
    mount.replaceChildren(this.root);
    this.canvas = this.get<HTMLCanvasElement>('[data-role="image"]');
    this.overlay = this.get<HTMLCanvasElement>('[data-role="overlay"]');
    this.video.muted = true; this.video.playsInline = true;
    this.synthetic = new SyntheticScene(this.canvas);
    this.syncColors(this.preset);
    this.root.addEventListener('click', this.onClick, { signal: this.abort.signal });
    this.root.addEventListener('input', this.onInput, { signal: this.abort.signal });
    this.overlay.addEventListener('pointerdown', this.pointerDown, { signal: this.abort.signal });
    this.overlay.addEventListener('pointermove', this.pointerMove, { signal: this.abort.signal });
    this.overlay.addEventListener('pointerup', () => { this.dragging = null; }, { signal: this.abort.signal });
    this.overlay.addEventListener('pointercancel', () => { this.dragging = null; }, { signal: this.abort.signal });
  }
  private get<T extends HTMLElement = HTMLElement>(selector: string): T { return this.root.querySelector<T>(selector)!; }
  status(message: string): void { this.get('[data-role="status"]').textContent = message; }
  clearObservation(): void {
    for (const role of ['angle', 'power']) this.get(`[data-role="${role}"]`).textContent = '—';
    this.get('[data-role="ready"]').textContent = 'No'; this.overlay.getContext('2d')!.clearRect(0, 0, 320, 240);
  }
  starting(): void { this.root.querySelectorAll<HTMLButtonElement>('[data-action="camera"],[data-action="synthetic"]').forEach(b => { b.disabled = true; }); this.status('Starting local tracking…'); }
  source(camera: boolean): void { this.camera = camera; const simulation = this.root.querySelector<HTMLElement>('[data-role="simulation"]'); if (simulation) simulation.hidden = camera; this.get('[data-role="source-label"]').textContent = camera ? 'Camera · mirrored preview' : 'Simulation · live tracking'; }
  calibration(player: PlayerId, players: readonly PlayerId[] = [player], recorded: CalibrationStep[] = [], sign: 1 | -1 = 1, confirmed = false): void {
    this.get<HTMLButtonElement>('[data-action="recalibrate"]').disabled = true;
    this.get('[data-role="calibration"]').hidden = false;
    this.root.querySelectorAll<HTMLButtonElement>('[data-calibration-player]').forEach(button => {
      const id = button.dataset.calibrationPlayer as PlayerId;
      button.setAttribute('aria-pressed', String(id === player));
      button.disabled = players.length === 1 || !players.includes(id);
    });
    this.get<HTMLInputElement>('[data-role="invert"]').checked = sign === -1;
    this.get<HTMLInputElement>('[data-role="confirm-direction"]').checked = confirmed;
    this.root.querySelectorAll<HTMLElement>('[data-capture]').forEach(b => {
      if (recorded.includes(b.dataset.capture as CalibrationStep)) b.dataset.done = 'true'; else delete b.dataset.done;
    });
    this.canSave();
    this.progress(0, players.length === 1 ? 'Record neutral, close and far poses in order.'
      : player === 'A' ? 'Only A enters the camera wearing their own gloves. B waits outside.' : 'Only B enters the camera wearing their own gloves. A waits outside.');
  }
  completedStep(step: CalibrationStep): void { this.get(`[data-capture="${step}"]`).dataset.done = 'true'; this.canSave(); }
  startStep(step: CalibrationStep): void { delete this.get(`[data-capture="${step}"]`).dataset.done; this.canSave(); }
  canSave(): void { this.get<HTMLButtonElement>('[data-action="save"]').disabled = this.root.querySelectorAll('[data-capture][data-done]').length !== 3 || !this.get<HTMLInputElement>('[data-role="confirm-direction"]').checked; }
  finishCalibration(): void { this.get('[data-role="calibration"]').hidden = true; this.get<HTMLButtonElement>('[data-action="recalibrate"]').disabled = false; }
  progress(value: number, message: string): void { this.get<HTMLProgressElement>('[data-role="progress"]').value = value; this.get('[data-role="calibration-note"]').textContent = message; }
  get sign(): 1 | -1 { return this.get<HTMLInputElement>('[data-role="invert"]').checked ? -1 : 1; }
  get confirmed(): boolean { return this.get<HTMLInputElement>('[data-role="confirm-direction"]').checked; }
  invert(): void { const input = this.get<HTMLInputElement>('[data-role="invert"]'); input.checked = !input.checked; this.progress(1, `Aim direction ${input.checked ? 'inverted' : 'normal'}. Check the live readings before saving.`); }
  slots(options: { id: string; label: string; remaining: number }[], focused: string | null, progress: number): void {
    if (this.screenSelection) return;
    this.get('[data-role="slots"]').replaceChildren(...options.map(option => {
      const el = document.createElement('span'); el.textContent = `${option.label} ×${option.remaining}`;
      el.className = option.id === focused ? 'focused' : ''; el.style.setProperty('--hold', `${option.id === focused ? progress * 100 : 0}%`); return el;
    }));
  }
  display(result: VisionResult, pair: HandPair | null, observation: Observation | null): void {
    this.canvas.dataset.frameAt = String(Date.now());
    if (this.camera && this.video.readyState >= 2) this.canvas.getContext('2d')!.drawImage(this.video, 0, 0, 320, 240);
    const ctx = this.overlay.getContext('2d')!; ctx.clearRect(0, 0, 320, 240);
    for (const [id, candidates] of Object.entries(result.candidates)) {
      if (this.mode === 'green-green' && id === 'guide') continue;
      ctx.strokeStyle = id === 'anchor' ? '#9be7b2' : '#ff9eab'; ctx.lineWidth = 1;
      for (const b of candidates) ctx.strokeRect(320 - b.x - b.width, b.y, b.width, b.height);
    }
    if (pair) {
      const a = pair.anchor, b = pair.guide; ctx.strokeStyle = '#fff4af'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(a.x * 320, a.y * 320); ctx.lineTo(b.x * 320, b.y * 320); ctx.stroke();
      for (const p of [a, b]) { ctx.beginPath(); ctx.arc(p.x * 320, p.y * 320, 4, 0, Math.PI * 2); ctx.stroke(); }
    }
    this.get('[data-role="angle"]').textContent = observation ? `${observation.aimDeg.toFixed(1)}°` : '—';
    this.get('[data-role="power"]').textContent = observation ? `${Math.round(observation.power01 * 100)}%` : '—';
    this.get('[data-role="ready"]').textContent = observation?.rearmed ? 'Yes' : 'No';
    this.get('[data-role="timing"]').textContent = `Candidates ${result.candidates.anchor.length} / ${result.candidates.guide.length} · Worker ${result.processingMs.toFixed(1)} ms · frame ${result.token.frameId}${observation ? ` · distance ratio ${observation.r.toFixed(2)}` : ''}`;
  }
  private onClick = (event: Event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button'); if (!button || button.disabled) return;
    const action = button.dataset.action;
    if (action === 'camera' || action === 'synthetic') this.actions.start(action === 'camera');
    else if (action === 'stop') this.actions.stop();
    else if (action === 'recalibrate') this.actions.recalibrate();
    else if (action === 'save') this.actions.save(this.sign);
    else if (action === 'cancel') this.actions.cancel();
    else if (button.dataset.calibrationPlayer) this.actions.selectPlayer(button.dataset.calibrationPlayer as PlayerId);
    else if (button.dataset.capture) this.actions.capture(button.dataset.capture as CalibrationStep);
    else if (button.dataset.pick) { this.picking = button.dataset.pick as ColorId; this.status('Click the center of a glove to sample its color'); }
  };
  private syncColors(id: ColorPreset | 'custom'): void {
    this.get<HTMLSelectElement>('[data-role="color-preset"]').value = id;
    const spec = this.config.colors[0];
    this.get<HTMLInputElement>('[data-color="span"]').value = String(spec.halfWidthDeg);
    this.get<HTMLInputElement>('[data-color="saturation"]').value = String(spec.saturationMin);
    this.get<HTMLInputElement>('[data-color="value"]').value = String(spec.valueMin);
    for (const color of this.config.colors) this.get<HTMLInputElement>(`[data-color="${color.id}"]`).value = String(Math.round(color.hueDeg));
    if (id !== 'custom') {
      this.synthetic.mode = this.mode;
      this.synthetic.green = id === 'measured' ? '#6fa64b' : '#4ba64b';
      if (!this.camera) this.synthetic.draw();
    }
  }
  private configure(): void {
    try { validateColors(this.config, this.mode); this.actions.configure(this.mode, structuredClone(this.config)); }
    catch (error) { this.status(String(error instanceof Error ? error.message : error)); }
  }
  private onInput = (event: Event) => {
    const input = event.target as HTMLInputElement;
    if (input.dataset.sim) { this.synthetic.set({ [input.dataset.sim]: input.type === 'checkbox' ? input.checked : Number(input.value) }); return; }
    if (input.dataset.role === 'confirm-direction') { this.canSave(); return; }
    if (input.dataset.role === 'mode' || input.dataset.role === 'color-preset') {
      if (input.dataset.role === 'mode') this.mode = input.value as GloveMode;
      else {
        this.preset = input.value as ColorPreset;
        savePreset(this.preset);
      }
      this.picking = null;
      this.config = colorConfig(this.mode, this.preset);
      this.syncColors(this.preset);
      this.configure(); return;
    }
    const field = input.dataset.color;
    if (field) {
      const value = Number(input.value);
      if (field === 'anchor' || field === 'guide') {
        this.config.colors[field === 'anchor' ? 0 : 1].hueDeg = value;
        if (this.mode === 'green-green') this.config.colors.forEach(c => { c.hueDeg = value; });
      } else this.config.colors.forEach(color => {
        if (field === 'span') color.halfWidthDeg = value;
        if (field === 'saturation') color.saturationMin = value;
        if (field === 'value') color.valueMin = value;
      });
      this.syncColors('custom'); this.configure();
    }
  };
  private pointer(event: PointerEvent): { x: number; y: number } {
    const rect = this.overlay.getBoundingClientRect();
    return { x: Math.max(12, Math.min(308, (event.clientX - rect.left) / rect.width * 320)), y: Math.max(16, Math.min(224, (event.clientY - rect.top) / rect.height * 240)) };
  }
  private pointerDown = (event: PointerEvent) => {
    const p = this.pointer(event);
    if (this.picking) {
      try {
        const rawX = Math.max(4, Math.min(315, Math.round(320 - p.x))), rawY = Math.round(p.y);
        const hue = sampleHue(this.canvas.getContext('2d')!.getImageData(rawX - 4, rawY - 4, 9, 9).data);
        this.config.colors[this.picking === 'anchor' ? 0 : 1].hueDeg = hue;
        if (this.mode === 'green-green') this.config.colors.forEach(c => { c.hueDeg = hue; });
        this.syncColors('custom');
        this.configure();
      } catch (error) { this.status(String(error)); }
      this.picking = null; return;
    }
    if (this.camera) return;
    const pair = this.synthetic.positions();
    const hands: ColorId[] = ['anchor', 'guide'];
    hands.sort((a, b) => Math.hypot(pair[a].x - p.x, pair[a].y - p.y) - Math.hypot(pair[b].x - p.x, pair[b].y - p.y));
    if (Math.hypot(pair[hands[0]].x - p.x, pair[hands[0]].y - p.y) > 35) return;
    this.dragging = hands[0]; this.overlay.setPointerCapture(event.pointerId);
  };
  private pointerMove = (event: PointerEvent) => { if (this.dragging) this.synthetic.move(this.dragging, this.pointer(event)); };
  destroy(): void { this.abort.abort(); this.root.remove(); }
}
