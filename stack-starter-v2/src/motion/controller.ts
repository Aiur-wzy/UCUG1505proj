import defaults from '../shared/defaults.json';
import type { CalibrationResult, ControlCommand, ControlContext, FeedbackReason, InteractionFeedback, MotionController, MotionHost, PlayerId } from '../shared/contract';
import type { VisionConfig } from '../shared/vision-worker';
import { colorConfig, defaultGloveMode, savedPreset } from './colors';
import { CalibrationSampler, makeDefaultProfile, makeProfile } from './calibration';
import type { CalibrationStep } from './calibration';
import { trackingIdentity } from './frameGate';
import { MotionGestures } from './gestures';
import { mapPair } from './mapping';
import { PairTracker, SingleGloveGate } from './tracking';
import { PairSmoother } from './smoothing';
import type { CalibrationProfile, GloveMode, HandPair, Observation } from './types';
import { CalibrationPanel } from './ui/calibrationPanel';
import { VisionClient } from './visionClient';
import type { VisionResult } from './visionClient';
import workerUrl from '/generated/vision.worker.js?url';
import opencvUrl from '/vendor/opencv/opencv-4.13.0.js?url';

const reasons: Partial<Record<FeedbackReason, string>> = {
  COLOR_MISSING: 'Both gloves must be visible in the frame', AMBIGUOUS_BLOBS: 'Separate your hands and remove similar background colors',
  PAIR_TOO_CLOSE: 'Keep both gloves apart', POSITION_JUMP: 'Move slowly with both gloves visible.',
  CALIBRATION_REQUIRED: 'Calibrate the active player first', FRAME_TIMEOUT: 'Tracking expired; glove input is paused',
};
interface CalibrationSession {
  player: PlayerId; resolve: (result: CalibrationResult) => void;
  values: Partial<Record<CalibrationStep, { angle: number; distance: number }>>;
  recording: CalibrationStep | null; sampler: CalibrationSampler;
}
interface CalibrationDraft {
  values: CalibrationSession['values']; sign: 1 | -1; confirmed: boolean;
}
export class GloveController implements MotionController {
  private host: MotionHost | null = null;
  private context: ControlContext | null = null;
  private panel: CalibrationPanel | null = null;
  private vision: VisionClient | null = null;
  private mode: GloveMode = defaultGloveMode;
  private config = colorConfig(this.mode);
  private profiles = new Map<PlayerId, CalibrationProfile>();
  private defaultProfiles = new Map<PlayerId, CalibrationProfile>();
  private tracker = new PairTracker();
  private singleGate = new SingleGloveGate();
  private smoother = new PairSmoother();
  private gestures = new MotionGestures();
  private calibrationSession: CalibrationSession | null = null;
  private calibrationPlayers: readonly PlayerId[] = ['A'];
  private calibrationDrafts = new Map<PlayerId, CalibrationDraft>();
  private startPromise: Promise<void> | null = null;
  private resolveStart: (() => void) | null = null;
  private rejectStart: ((error: Error) => void) | null = null;
  private generation = 0;
  private sequence = 0;
  private clockTimer: ReturnType<typeof setInterval> | undefined;
  private abort: AbortController | null = null;
  private lastFrameAt = -Infinity;
  private lastPairAt = -Infinity;
  private guidedTimer: ReturnType<typeof setTimeout> | undefined;
  private counting = false;
  private inputDevice: 'camera' | 'simulation' | null = null;
  preparation(): import('../shared/contract').GlovePreparation {
    const c = this.calibrationSession;
    const step = c?.recording ?? (['neutral', 'close', 'far'] as const).find(key => !c?.values[key]) ?? 'save';
    return { source: this.inputDevice, saved: [...this.profiles.keys()], defaultsInUse: [...this.defaultProfiles.keys()].filter(p => !this.profiles.has(p)),
      calibration: c ? { player: c.player, step, stage: this.counting ? 'countdown' : c.recording
        ? this.diagnostics.feedback?.validPair === false ? 'interrupted' : 'sampling' : 'record' } : null };
  }
  hasProfile(player: PlayerId): boolean { return this.profiles.has(player) || this.defaultProfiles.has(player); }
  private loadDefaults(): void {
    for (const player of ['A', 'B'] as const) {
      this.defaultProfiles.set(player, makeDefaultProfile(player, this.mode, this.config));
    }
  }
  isRunning(): boolean { return !!this.vision?.running; }
  activate(camera: boolean): void { void this.startSource(camera, this.generation); }
  invert(): void { this.panel?.invert(); }
  calibrationAction(): { id: string; label: string } {
    const c = this.calibrationSession;
    if (!c) return { id: 'source', label: 'Choose camera or simulation' };
    if (this.counting || c.recording) return { id: 'sampling', label: 'Hold the requested pose' };
    const step = (['neutral', 'close', 'far'] as const).find(s => !c.values[s]);
    return step ? { id: step, label: `Record ${step} pose (1.5 s countdown)` } : { id: 'save', label: 'Direction and power correct: save calibration' };
  }
  guided(action: 'next' | 'back'): void {
    const c = this.calibrationSession; if (!c) return;
    if (action === 'back') {
      clearTimeout(this.guidedTimer); this.counting = false;
      if (c.recording) { c.recording = null; c.sampler.reset(); }
      else { const step = (['far', 'close', 'neutral'] as const).find(s => c.values[s]); if (step) { delete c.values[step]; this.panel?.startStep(step); } }
      this.panel?.progress(0, 'Tap to repeat the next missing pose.'); return;
    }
    if (this.counting || c.recording) return;
    const step = (['neutral', 'close', 'far'] as const).find(s => !c.values[s]);
    if (!step) { this.saveCalibration(this.panel!.sign); return; }
    this.counting = true; this.panel?.progress(0, `Prepare ${step} pose. Sampling starts in 1.5 seconds.`);
    this.guidedTimer = setTimeout(() => { this.counting = false; if (this.calibrationSession === c) this.capture(step); }, 1500);
  }
  readonly diagnostics = {
    frame: null as VisionResult | null, observation: null as Observation | null,
    fault: null as string | null, feedback: null as InteractionFeedback | null,
    commands: [] as { command: ControlCommand; accepted: boolean; reason: string }[],
    profileVersions: {} as Partial<Record<PlayerId, number>>,
  };
  get simulator(): CalibrationPanel['synthetic'] | null { return this.panel?.synthetic ?? null; }
  get visionStats(): VisionClient['stats'] | null { return this.vision?.stats ?? null; }
  setContext(context: ControlContext): void {
    const previous = this.context;
    this.context = structuredClone(context);
    if (!previous || trackingIdentity(previous) !== trackingIdentity(context)) {
      if (previous && this.calibrationSession) this.cancelCalibration('The player, turn or input source changed. Please recalibrate');
      this.resetTracking();
    }
    if (!previous || previous.sessionId !== context.sessionId || previous.contextId !== context.contextId) this.gestures.reset();
    // No submit/report here: the host can be synchronously publishing this notification.
  }
  start(host: MotionHost): Promise<void> {
    if (this.startPromise) return this.startPromise;
    if (this.vision?.running) return Promise.resolve();
    if (this.panel || this.vision) this.stop();
    this.inputDevice = null;
    this.mode = defaultGloveMode; this.config = colorConfig(this.mode, savedPreset()); this.profiles.clear();
    this.diagnostics.profileVersions = {};
    this.host = host; this.setContext(host.getContext());
    const generation = ++this.generation;
    this.startPromise = new Promise((resolve, reject) => { this.resolveStart = resolve; this.rejectStart = reject; });
    this.panel = new CalibrationPanel(host.cameraMount, {
      start: camera => { void this.startSource(camera, generation); }, stop: () => this.stop(),
      recalibrate: () => this.recalibrateCurrent(),
      selectPlayer: player => this.selectCalibrationPlayer(player),
      configure: (mode, config) => this.configure(mode, config), capture: step => this.capture(step),
      save: sign => this.saveCalibration(sign), cancel: () => this.cancelCalibration('Calibration cancelled'),
    }, !!host.getBirdSelectionTargets);
    this.vision = new VisionClient(this.config, { workerUrl, opencvUrl, now: () => host.now(), context: () => this.context!,
      result: result => this.process(result), fault: (reason, detail) => {
        this.diagnostics.fault = detail; this.resetTracking(); this.panel?.clearObservation(); this.panel?.status(detail);
        this.report(host.now(), false, false, false, reason, 'error'); this.cancelCalibration(detail);
      } });
    this.abort = new AbortController();
    window.addEventListener('pagehide', () => this.stop(), { signal: this.abort.signal });
    this.clockTimer = setInterval(() => {
      if (this.vision?.running && Number.isFinite(this.lastFrameAt) && host.now() - this.lastFrameAt > defaults.transport.maxSampleAgeMs) {
        this.resetTracking(); this.panel?.clearObservation(); this.panel?.status(reasons.FRAME_TIMEOUT!);
        this.report(host.now(), false, false, false, 'FRAME_TIMEOUT', 'lost'); this.lastFrameAt = -Infinity;
      }
    }, 100);
    this.report(host.now(), false, false, false, 'CALIBRATION_REQUIRED', 'starting');
    return this.startPromise;
  }
  private async startSource(camera: boolean, generation: number): Promise<void> {
    if (!this.panel || !this.vision || this.vision.running) return;
    const panel = this.panel;
    this.inputDevice = camera ? 'camera' : 'simulation';
    panel.starting(); panel.source(camera);
    try {
      await this.vision.start(camera ? { element: panel.video } : { element: panel.canvas, draw: panel.synthetic.draw }, camera);
      if (generation !== this.generation) return;
      this.loadDefaults();
      panel.finishCalibration();
      panel.status('Using default calibration.');
      this.resolveStart?.(); this.resolveStart = null; this.rejectStart = null; this.startPromise = null;
    } catch (error) {
      if (generation !== this.generation) return;
      panel.status(`Could not start: ${String(error)}`);
      this.rejectStart?.(error instanceof Error ? error : new Error(String(error)));
      this.resolveStart = null; this.rejectStart = null; this.startPromise = null;
    }
  }
  calibrate(playerId: PlayerId, players: readonly PlayerId[] = [playerId]): Promise<CalibrationResult> {
    if (!this.vision?.running || !this.panel) return Promise.resolve({ playerId, ok: false, profileVersion: 0, reason: 'Start camera or simulation input first' });
    this.cancelCalibration('Starting a new calibration'); this.resetTracking();
    this.calibrationPlayers = players.includes(playerId) ? [...players] : [playerId];
    const draft = this.calibrationDrafts.get(playerId);
    this.panel.calibration(playerId, this.calibrationPlayers, Object.keys(draft?.values ?? {}) as CalibrationStep[], draft?.sign, draft?.confirmed);
    return new Promise(resolve => { this.calibrationSession = { player: playerId, resolve, values: draft?.values ?? {}, recording: null, sampler: new CalibrationSampler() }; });
  }
  private selectCalibrationPlayer(player: PlayerId): void {
    const c = this.calibrationSession;
    if (!c || !this.panel || c.player === player || !this.calibrationPlayers.includes(player)) return;
    clearTimeout(this.guidedTimer); this.counting = false;
    this.calibrationDrafts.set(c.player, { values: c.values, sign: this.panel.sign, confirmed: this.panel.confirmed });
    const draft = this.calibrationDrafts.get(player);
    // Keep the same pending workflow; changing the calibration subject is not a game turn change.
    c.player = player; c.values = draft?.values ?? {}; c.recording = null;
    this.resetTracking();
    this.panel.calibration(player, this.calibrationPlayers, Object.keys(c.values) as CalibrationStep[], draft?.sign, draft?.confirmed);
  }
  private recalibrateCurrent(): void {
    if (this.host?.requestCalibration && !this.calibrationSession) { this.host.requestCalibration(); return; }
    const player = this.context?.activePlayerId;
    if (player && this.vision?.running && !this.calibrationSession) {
      void this.calibrate(player).then(result => { if (!result.ok) this.panel?.status(result.reason ?? 'Calibration cancelled'); });
      if (this.host) this.report(this.host.now(), false, false, false, 'CALIBRATION_REQUIRED', 'calibrating');
    }
  }
  private configure(mode: GloveMode, config: VisionConfig): void {
    this.mode = mode; this.config = config; this.profiles.clear(); this.calibrationDrafts.clear(); this.diagnostics.profileVersions = {};
    clearTimeout(this.guidedTimer); this.counting = false;
    this.resetTracking(); this.vision?.updateConfig(config);
    if (this.host) this.report(this.host.now(), false, false, false, 'CALIBRATION_REQUIRED', 'calibrating');
    if (this.calibrationSession) {
      this.calibrationSession.values = {}; this.calibrationSession.recording = null; this.calibrationSession.sampler.reset();
      this.panel?.calibration(this.calibrationSession.player, this.calibrationPlayers);
    }
    if (this.vision?.running) this.loadDefaults();
    this.panel?.status(this.calibrationSession ? 'Colors updated. Repeat the three calibration poses' : 'Using default calibration.');
  }
  private capture(step: CalibrationStep): void {
    clearTimeout(this.guidedTimer); this.counting = false;
    const c = this.calibrationSession; if (!c) return;
    c.recording = step; c.sampler.reset(); delete c.values[step];
    this.panel?.startStep(step);
    this.panel?.progress(0, 'Hold still for one second. Missing gloves or interference reset the timer');
  }
  private draft(sign: 1 | -1): CalibrationProfile | null {
    const c = this.calibrationSession;
    if (!c || !c.values.neutral || !c.values.close || !c.values.far) return null;
    return makeProfile(c.player, (this.profiles.get(c.player)?.version ?? 0) + 1, this.mode, this.config,
      c.values.neutral.angle, c.values.close.distance, c.values.far.distance, sign);
  }
  private saveCalibration(sign: 1 | -1): void {
    const c = this.calibrationSession; if (!c) return;
    try {
      if (c.recording) throw new Error('Wait for the current sample to finish');
      const profile = this.draft(sign); if (!profile) throw new Error('Complete all three calibration poses first');
      this.profiles.set(c.player, profile); this.diagnostics.profileVersions[c.player] = profile.version;
      this.calibrationDrafts.delete(c.player);
      this.calibrationSession = null; this.panel?.finishCalibration(); this.resetTracking();
      c.resolve({ playerId: c.player, ok: true, profileVersion: profile.version, reason: null });
    } catch (error) { this.panel?.progress(0, error instanceof Error ? error.message : String(error)); }
  }
  private cancelCalibration(reason: string): void {
    clearTimeout(this.guidedTimer); this.counting = false;
    const c = this.calibrationSession; if (!c) return;
    this.calibrationDrafts.clear();
    this.calibrationSession = null; this.panel?.finishCalibration(); this.resetTracking();
    c.resolve({ playerId: c.player, ok: false, profileVersion: this.profiles.get(c.player)?.version ?? 0, reason });
  }
  private resetTracking(): void {
    this.lastPairAt = -Infinity; this.singleGate.reset(); this.tracker.reset(); this.smoother.reset(); this.gestures.reset();
    this.calibrationSession?.sampler.reset(); this.diagnostics.observation = null;
  }
  private process(result: VisionResult): void {
    const host = this.host, context = this.context, panel = this.panel;
    if (!host || !context || !panel) return;
    const atMs = result.token.sampleAtMs;
    this.lastFrameAt = atMs; this.diagnostics.frame = result;
    const tracked = this.tracker.update(result.candidates, this.mode, this.config.width, atMs);
    const inGame = host.getBirdSelectionTargets && !this.calibrationSession && context.inputEnabled && context.previewSource === 'motion';
    const maySelect = inGame && !tracked.valid && tracked.reason === 'COLOR_MISSING' &&
      (context.phase === 'select' || context.phase === 'adjust');
    const candidate = maySelect ? this.tracker.singleCursor(result.candidates, this.mode, this.config.width, this.config.height) : null;
    const cursor = this.singleGate.update(candidate, atMs, this.lastPairAt);
    if (cursor) {
      panel.display(result, null, null);
      const target = host.getBirdSelectionTargets?.().find(zone =>
        cursor.x >= zone.left && cursor.x <= zone.right && cursor.y >= zone.top && cursor.y <= zone.bottom);
      panel.status(context.phase === 'select' ? 'Point with one glove and touch copper.' : 'Show both gloves to aim or point with one to switch birds.');
      this.report(atMs, false, true, false, 'NONE', 'ready', 0, target?.id ?? null, undefined, cursor);
      return;
    }
    if (!tracked.valid) {
      if (this.diagnostics.observation?.rearmed && host.now() - this.lastPairAt <= defaults.vision.trackingGraceMs) {
        // Keep the measured timestamp so missing frames cannot prolong the grace period.
        if (inGame) this.report(this.lastPairAt, false, true, false, tracked.reason, 'recovering');
        return;
      }
      this.smoother.reset();
      this.gestures.reset(); this.calibrationSession?.sampler.reset();
      if (this.calibrationSession?.recording) panel.progress(0, 'Gloves unavailable. Sampling restarts when both return');
      this.diagnostics.observation = null; panel.display(result, null, null); panel.status(reasons[tracked.reason] ?? tracked.reason);
      this.report(atMs, false, !!(context.activePlayerId && this.hasProfile(context.activePlayerId)), false, tracked.reason, this.calibrationSession ? 'calibrating' : 'lost'); return;
    }
    this.lastPairAt = atMs;
    const pair = this.smoother.update(tracked.pair, atMs);
    host.point?.((pair.anchor.x + pair.guide.x) / 2, (pair.anchor.y + pair.guide.y) / 2 * this.config.width / this.config.height, atMs);
    this.collectCalibration(tracked.pair, atMs);
    const player = context.activePlayerId ?? 'A';
    let profile = this.profiles.get(player) ?? this.defaultProfiles.get(player);
    if (this.calibrationSession) {
      try { profile = this.draft(panel.sign) ?? undefined; } catch { profile = undefined; }
    }
    const observation = profile ? mapPair(pair, profile, atMs, context.limits) : null;
    if (observation) observation.rearmed = !this.calibrationSession;
    this.diagnostics.observation = observation;
    panel.display(result, pair, observation);
    if (this.calibrationSession) {
      this.report(atMs, true, false, false, 'CALIBRATION_REQUIRED', 'calibrating');
      panel.status('Capture three poses, then check the direction and power readings'); return;
    }
    if (!observation) { panel.status('The active player needs calibration. Choose Recalibrate'); this.report(atMs, true, false, false, 'CALIBRATION_REQUIRED', 'lost'); return; }
    // Only the standalone diagnostic lab uses two-hand dwell. Gameplay selects on a single-glove contact.
    const gesture = inGame && context.phase === 'select'
      ? { intent: null, focusedBallId: null, holdProgress01: 0 }
      : this.gestures.update(context, observation);
    panel.slots(context.ballOptions, gesture.focusedBallId, gesture.holdProgress01);
    if (inGame && context.phase === 'select') panel.status('Show only one glove to choose a bird.');
    else if (inGame && context.phase === 'armed') panel.status('Keep both gloves visible and tap to launch.');
    else panel.status(context.previewSource === 'motion' ? context.contactEnabled ? 'Gloves ready · adjust aim and power · tap to confirm; hold 3 seconds to go back' : 'Gloves ready · adjust aim and power · confirm with keyboard' : 'Keyboard is active; glove tracking continues');
    this.report(atMs, true, true, observation.rearmed, 'NONE', 'ready', gesture.holdProgress01, gesture.focusedBallId,
      context.phase === 'adjust' && !context.motionEnabled ? { aimDeg: observation.aimDeg, power01: observation.power01 } : undefined);
    // report may open/close the motion gate synchronously. Do not relabel this old sample.
    const latest = host.getContext();
    if (latest.sessionId !== context.sessionId || latest.contextId !== context.contextId || !gesture.intent) return;
    const command = { protocolVersion: '1.2' as const, sessionId: context.sessionId, contextId: context.contextId,
      commandId: `glove-${this.generation}-${++this.sequence}`, source: 'motion' as const, atMs, ...gesture.intent };
    try {
      const receipt = host.submit(command);
      this.diagnostics.commands.push({ command, accepted: receipt.accepted, reason: receipt.reason });
      if (this.diagnostics.commands.length > 200) this.diagnostics.commands.shift();
      if (!receipt.accepted) this.gestures.reset();
    } catch (error) {
      this.gestures.reset(); this.diagnostics.fault = String(error); panel.status(`The game did not accept this input: ${String(error)}`);
    }
  }
  private collectCalibration(pair: HandPair, atMs: number): void {
    const c = this.calibrationSession; if (!c?.recording) return;
    const progress = c.sampler.add(pair, atMs);
    this.panel?.progress(progress, `Sampling: ${Math.round(progress * 100)}%`);
    if (progress < 1) return;
    try {
      c.values[c.recording] = c.sampler.finish(); this.panel?.completedStep(c.recording); c.recording = null;
      let message = 'Recorded. Continue to the next pose.';
      if (c.values.neutral && c.values.close && c.values.far) { this.draft(this.panel!.sign); message = 'All poses recorded. Check the aim and power readings, then confirm and save.'; }
      this.panel?.progress(1, message);
    } catch (error) { c.recording = null; this.panel?.progress(0, String(error instanceof Error ? error.message : error)); }
  }
  private report(atMs: number, validPair: boolean, calibrated: boolean, rearmed: boolean, reason: FeedbackReason,
    tracking: InteractionFeedback['tracking'], holdProgress01 = 0, focusedBallId: string | null = null, recoveredPreview?: InteractionFeedback['recoveredPreview'],
    selectionPoint?: InteractionFeedback['selectionPoint']): void {
    if (!this.host || !this.context) return;
    const c = this.context;
    const feedback: InteractionFeedback = { protocolVersion: '1.2', sessionId: c.sessionId, contextId: c.contextId,
      source: 'motion', atMs, playerId: c.activePlayerId, tracking, validPair, calibrated, rearmed, reason, holdProgress01, focusedBallId, ...(recoveredPreview && { recoveredPreview }), ...(selectionPoint && { selectionPoint }) };
    this.diagnostics.feedback = feedback; this.host.report(feedback);
  }
  stop(): void {
    this.generation++; clearInterval(this.clockTimer); this.abort?.abort(); this.abort = null;
    if (this.host) this.report(this.host.now(), false, false, false, 'NONE', 'stopped');
    this.vision?.stop(); this.vision = null;
    this.inputDevice = null; this.profiles.clear(); this.defaultProfiles.clear(); this.calibrationDrafts.clear(); this.diagnostics.profileVersions = {};
    this.rejectStart?.(new DOMException('Input startup cancelled', 'AbortError'));
    this.rejectStart = null; this.resolveStart = null; this.startPromise = null;
    this.cancelCalibration('Vision input stopped'); this.resetTracking(); this.lastFrameAt = -Infinity;
    this.panel?.destroy(); this.panel = null; this.host = null;
  }
}
export function createMotionController(): MotionController { return new GloveController(); }
