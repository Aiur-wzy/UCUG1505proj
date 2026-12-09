import { contactSnapshotMaxAgeMs } from './contact/timing';
import defaults from '../shared/defaults.json';
import type { CommandResult, CommandType, ControlCommand, ControlContext, InputSource, InteractionFeedback, MotionHost, Phase, PlayerId, ResultReason, ShotValues } from '../shared/contract';
import { ballDefinitions, isBallType } from '../game/config/ballDefinitions';
import { levelFor, rinkFor } from '../game/config/rink';
import { levels } from '../game/config/levels';
import type { BallSnapshot, GameState, Mode, PhysicsPort, ShotRequest } from '../game/core/gameState';
import { initialBalls, initialInventories, matchResult, nextPlayer, totalShots } from '../game/core/modeRules';
import { otherPlayer } from '../game/core/duelMode';
import { findLaunchOrigin } from '../game/physics/shotMath';

const allowed: Record<Phase, CommandType[]> = {
  inactive: [], select: ['SELECT_BALL'], adjust: ['PREVIEW_SHOT', 'ARM_SHOT', 'COMMIT_SHOT', 'CANCEL_SHOT'],
  armed: ['FIRE', 'CANCEL_SHOT'], resolving: [],
};
const commandTypes = new Set(Object.values(allowed).flat());
const clone = <T>(value: T): T => structuredClone(value);
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
function validPreview(shot: unknown, limits: ControlContext['limits']): shot is ShotValues {
  return record(shot) && Object.keys(shot).length === 2 && finite(shot.aimDeg) && finite(shot.power01)
    && shot.aimDeg >= limits.aimMinDeg && shot.aimDeg <= limits.aimMaxDeg && shot.power01 >= 0 && shot.power01 <= 1;
}
// Property order must not change the meaning of an otherwise identical retry.
function fingerprint(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(fingerprint).join(',')}]`;
  if (record(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${fingerprint(value[key])}`).join(',')}}`;
  return typeof value === 'number' && !Number.isFinite(value) ? String(value) : JSON.stringify(value) ?? 'undefined';
}
export interface HostOptions {
  cameraMount: HTMLElement;
  physics: PhysicsPort;
  now?: () => number;
  sessionId?: () => string;
  getBirdSelectionTargets?: MotionHost['getBirdSelectionTargets'];
}
export type CommandPayloads = { [Command in ControlCommand as Command['type']]: Command['payload'] };
export class InputHost implements MotionHost {
  readonly cameraMount: HTMLElement;
  readonly getBirdSelectionTargets?: MotionHost['getBirdSelectionTargets'];
  private state: GameState;
  private clock: () => number;
  private makeSession: () => string;
  private physics: PhysicsPort;
  private listeners = new Set<(state: GameState) => void>();
  private contextListeners = new Set<(context: ControlContext) => void>();
  private cache = new Map<string, { signature: string; result: CommandResult }>();
  private failedCommands = new Map<string, { signature: string; error: Error }>();
  private sequence = 0;
  private shotSequence = 0;
  private lastPreviewAt = -Infinity;
  private previewContext = -1;
  private armedAt = 0;
  private contactPending: { id: string; contextId: number; values: { aimDeg: number; power01: number }; at: number } | null = null;
  private contactHoldUntil = 0;
  private previews: { at: number; values: { aimDeg: number; power01: number } }[] = [];
  point?: (x: number, y: number, atMs: number) => void;
  requestCalibration?: () => void;
  contactSelection = (): boolean => !!this.state.context.contactEnabled;
  setContactReady(ready: boolean, preserveLock = false): void {
    if (!!this.state.context.contactEnabled === ready) return;
    this.state.context.contactEnabled = ready;
    this.clearContactCandidate();
    if (!ready && !preserveLock && this.state.context.phase === 'armed') { this.state.context.phase = 'adjust'; this.state.context.lockedShot = null; }
    this.publish();
  }
  captureContact(id: string, before = this.now()): boolean {
    const c = this.state.context;
    if (!c.contactEnabled || !c.inputEnabled) return false;
    if (c.phase === 'armed' && c.previewSource === 'motion' && !this.trackingReady()) return false;
    if (c.phase === 'armed') { this.contactHoldUntil = this.now() + 3030; return true; }
    if (c.phase !== 'adjust' || !c.previewShot || (c.previewSource === 'motion' && (!this.trackingReady() || this.previewContext !== c.contextId || !this.fresh(this.lastPreviewAt, defaults.transport.maxSampleAgeMs)))) return false;
    const recent = this.previews.filter(p => p.at <= before && this.now() - p.at <= 200).at(-1);
    if (c.previewSource === 'motion' && !recent) return false;
    const values = recent?.values ?? c.previewShot;
    this.contactPending = { id, contextId: c.contextId, values: { ...values }, at: this.now() };
    c.pendingShot = { ...values }; this.publish(false); return true;
  }
  clearContactCandidate(): void {
    this.contactPending = null; this.contactHoldUntil = 0;
    if (this.state.context.pendingShot) { this.state.context.pendingShot = null; this.publish(false); }
  }

  private publishing = false;
  private disposed = false;

  constructor(options: HostOptions) {
    this.cameraMount = options.cameraMount;
    this.getBirdSelectionTargets = options.getBirdSelectionTargets;
    this.clock = options.now ?? (() => performance.now());
    this.makeSession = options.sessionId ?? (() => crypto.randomUUID());
    this.physics = options.physics;
    this.state = {
      context: { protocolVersion: '1.2', sessionId: this.makeSession(), contextId: 0, turnId: 1,
        scene: 'menu', phase: 'inactive', activePlayerId: null, previewSource: 'keyboard', inputEnabled: false, motionEnabled: false,
        allowedCommands: [], motionActionsEnabled: defaults.defaultMotionActionsEnabled as CommandType[], ballOptions: [], selectedBallId: null,
        previewShot: null, lockedShot: null, pendingShot: null, contactEnabled: false, limits: { ...defaults.shotLimits, powerMin01: 0, powerMax01: 1 } },
      mode: 'solo', levelIndex: 0, firstPlayer: 'A', inventories: initialInventories(), origin: null,
      balls: [], currentShotId: null, shotsTaken: 0, paused: false, result: null, feedback: null, diagnostic: null,
    };
  }
  now(): number { return this.clock(); }
  getContext(): ControlContext { return clone(this.state.context); }
  getSnapshot(): GameState { return clone(this.state); }
  subscribe(listener: (state: GameState) => void): () => void {
    this.listeners.add(listener); listener(this.getSnapshot()); return () => this.listeners.delete(listener);
  }
  onContext(listener: (context: ControlContext) => void): () => void {
    this.contextListeners.add(listener);
    this.publishing = true;
    try { listener(this.getContext()); }
    catch (error) { this.contextListeners.delete(listener); throw error; }
    finally { this.publishing = false; }
    return () => this.contextListeners.delete(listener);
  }
  private publish(changedContext = true, firstPreview?: { at: number; values: ShotValues }): void {
    const context = this.state.context;
    if (changedContext) {
      this.contactPending = null; context.pendingShot = null; this.previews = []; this.contactHoldUntil = 0;
      context.contextId++;
      this.lastPreviewAt = -Infinity; this.previewContext = -1;
    }
    if (firstPreview) this.recordPreview(firstPreview.values, firstPreview.at);
    context.inputEnabled = !this.disposed && context.scene === 'play' && !this.state.paused && context.phase !== 'resolving' && this.state.origin !== null;
    context.allowedCommands = context.inputEnabled ? [...allowed[context.phase]] : [];
    context.ballOptions = context.activePlayerId ? ballDefinitions.map(ball => ({ id: ball.id, label: ball.label, remaining: this.state.inventories[context.activePlayerId!][ball.id] })) : [];
    this.publishing = true;
    try {
      if (changedContext) for (const listener of this.contextListeners) {
        try { listener(this.getContext()); } catch (error) { console.error('Motion setContext failed', error); }
      }
      for (const listener of this.listeners) {
        try { listener(this.getSnapshot()); } catch (error) { console.error('Game view failed', error); }
      }
    } finally { this.publishing = false; }
  }
  start(mode: Mode, levelIndex = 0, source: InputSource = 'keyboard', firstPlayer: PlayerId = 'A'): void {
    if (this.disposed) return;
    this.physics.reset(); this.physics.setPaused(false);
    this.cache.clear(); this.failedCommands.clear(); this.shotSequence = 0;
    this.state.mode = mode; this.state.levelIndex = Math.max(0, Math.min(levels.length - 1, levelIndex));
    this.physics.setRink(mode);
    this.physics.setObstacles(levelFor(mode, this.state.levelIndex).obstacles);
    this.state.firstPlayer = mode === 'solo' ? 'A' : firstPlayer;
    this.state.inventories = initialInventories(mode, this.state.levelIndex);
    this.state.balls = initialBalls(mode, this.state.levelIndex); this.physics.seedBalls(this.state.balls); this.state.shotsTaken = 0;
    this.state.result = null; this.state.currentShotId = null; this.state.paused = false; this.state.diagnostic = null;
    Object.assign(this.state.context, { sessionId: this.makeSession(), contextId: 0, turnId: 1, scene: 'play', phase: 'select',
      activePlayerId: this.state.firstPlayer, previewSource: source, selectedBallId: null, previewShot: null, lockedShot: null });
    this.clearTracking(); this.chooseOrigin(); this.publish();
  }
  selectMap(levelIndex: number): boolean {
    if (this.disposed || this.state.mode !== 'duel' || !['play', 'result'].includes(this.state.context.scene) || this.state.context.phase === 'resolving' || !Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex >= levels.length) return false;
    this.start('duel', levelIndex, this.state.context.previewSource, this.state.firstPlayer);
    return true;
  }
  selectLevel(levelIndex: number): boolean {
    if (this.disposed || this.state.mode !== 'solo' || !['play', 'result'].includes(this.state.context.scene) || this.state.context.phase === 'resolving' || !Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex >= levels.length || levelIndex === this.state.levelIndex) return false;
    this.start('solo', levelIndex, this.state.context.previewSource);
    return true;
  }
  retry(): void {
    this.start(this.state.mode, this.state.levelIndex, this.state.context.previewSource,
      this.state.mode === 'duel' && this.state.result ? otherPlayer(this.state.firstPlayer) : this.state.firstPlayer);
  }
  nextLevel(): boolean {
    if (this.state.mode !== 'solo' || !this.state.result?.passed || this.state.levelIndex >= levels.length - 1) return false;
    this.start('solo', this.state.levelIndex + 1, this.state.context.previewSource); return true;
  }
  menu(): void {
    this.physics.reset(); this.physics.setPaused(false); this.cache.clear(); this.failedCommands.clear();
    this.state.paused = false; this.state.balls = []; this.state.result = null; this.state.currentShotId = null; this.state.diagnostic = null;
    Object.assign(this.state.context, { sessionId: this.makeSession(), scene: 'menu', phase: 'inactive', activePlayerId: null, lockedShot: null, previewShot: null, selectedBallId: null });
    this.clearTracking(); this.publish();
  }
  private calibrationReturn: 'menu' | 'play' = 'play';
  setCalibrating(value: boolean): void {
    if (this.state.context.phase === 'resolving') return;
    if (value && this.state.context.scene !== 'calibration') this.calibrationReturn = this.state.context.scene === 'menu' ? 'menu' : 'play';
    this.state.context.scene = value ? 'calibration' : this.calibrationReturn;
    this.state.context.phase = value || this.calibrationReturn === 'menu' ? 'inactive' : this.state.context.selectedBallId ? 'adjust' : 'select';
    this.state.context.lockedShot = null; this.clearTracking(); this.publish();
  }
  setPaused(paused: boolean): void {
    if (this.state.context.scene !== 'play' || this.state.paused === paused) return;
    this.state.paused = paused; this.physics.setPaused(paused);
    if (this.state.context.phase === 'armed') { this.state.context.phase = 'adjust'; this.state.context.lockedShot = null; }
    this.clearTracking(); this.publish();
  }
  setPreviewSource(source: InputSource): boolean {
    if (this.state.context.phase === 'resolving') return false;
    if (this.state.context.previewSource === source) return true;
    this.state.context.previewSource = source;
    if (this.state.context.phase === 'armed') { this.state.context.phase = 'adjust'; this.state.context.lockedShot = null; }
    this.clearTracking(); this.publish(); return true;
  }
  setMotionActions(actions: CommandType[]): void {
    const next = [...new Set(actions.filter(action => commandTypes.has(action)))];
    if (fingerprint(next) === fingerprint(this.state.context.motionActionsEnabled)) return;
    this.state.context.motionActionsEnabled = next; this.publish();
  }
  private clearTracking(): void { this.state.feedback = null; this.state.context.motionEnabled = false; }
  private chooseOrigin(): void {
    this.state.origin = findLaunchOrigin(this.state.balls, rinkFor(this.state.mode));
    if (!this.state.origin) this.state.diagnostic = 'The launch line is full. Restart this round.';
  }
  diagnostic(message: string): void { this.state.diagnostic = message; this.publish(false); }
  completeShot(sessionId: string, shotId: string, balls: BallSnapshot[]): boolean {
    if (this.disposed || this.state.paused || this.state.context.sessionId !== sessionId || this.state.context.phase !== 'resolving' || this.state.currentShotId !== shotId) return false;
    this.state.balls = clone(balls); this.state.currentShotId = null;
    this.state.context.selectedBallId = null; this.state.context.previewShot = null;
    this.clearTracking();
    if (this.state.shotsTaken >= totalShots(this.state.mode, this.state.levelIndex)) {
      this.state.result = matchResult(this.state.mode, balls, this.state.levelIndex);
      this.state.context.scene = 'result'; this.state.context.phase = 'inactive';
    } else {
      this.state.context.turnId++;
      this.state.context.activePlayerId = nextPlayer(this.state.mode, this.state.context.activePlayerId!);
      this.state.context.phase = 'select'; this.chooseOrigin();
    }
    this.publish(); return true;
  }
  private fresh(atMs: number, limit: number): boolean { const age = this.now() - atMs; return age <= limit && age >= -defaults.transport.futureToleranceMs; }
  private trackingReady(): boolean {
    const feedback = this.state.feedback;
    return this.state.context.previewSource === 'motion' && !this.state.paused && !!feedback &&
      this.fresh(feedback.atMs, defaults.transport.maxFeedbackAgeMs) && feedback.tracking === 'ready' &&
      feedback.validPair && feedback.calibrated;
  }
  private updateMotionGate(): boolean {
    const feedback = this.state.feedback;
    // Keep the preview and its context through brief dropouts. Commands still require trackingReady().
    if (feedback?.tracking === 'recovering' && this.fresh(feedback.atMs, defaults.vision.trackingGraceMs)) return false;
    const enabled = this.trackingReady(), wasEnabled = this.state.context.motionEnabled;
    if (enabled === wasEnabled) return false;
    this.state.context.motionEnabled = enabled;
    return true;
  }
  report(feedback: InteractionFeedback): void {
    if (this.disposed || this.publishing || !record(feedback)) return;
    const c = this.state.context;
    if (feedback.protocolVersion !== '1.2' || feedback.sessionId !== c.sessionId || feedback.contextId !== c.contextId || feedback.playerId !== c.activePlayerId || feedback.source !== 'motion' || c.previewSource !== 'motion') return;
    if (!finite(feedback.atMs) || !this.fresh(feedback.atMs, defaults.transport.maxFeedbackAgeMs) || (this.state.feedback && feedback.atMs < this.state.feedback.atMs)) return;
    if (![feedback.validPair, feedback.calibrated, feedback.rearmed].every(value => typeof value === 'boolean') || !finite(feedback.holdProgress01) || feedback.holdProgress01 < 0 || feedback.holdProgress01 > 1) return;
    this.state.feedback = clone(feedback);
    // Tracking updates must not invalidate a contact already confirming a locked shot.
    const gateChanged = this.updateMotionGate();
    const shot = feedback.recoveredPreview;
    const firstPreview = gateChanged && c.motionEnabled && c.inputEnabled && c.phase === 'adjust'
      && c.motionActionsEnabled.includes('PREVIEW_SHOT') && this.fresh(feedback.atMs, defaults.transport.maxSampleAgeMs)
      && validPreview(shot, c.limits) ? { at: feedback.atMs, values: shot } : undefined;
    this.publish(gateChanged && c.phase !== 'armed', firstPreview);
  }
  private recordPreview(shot: ShotValues, at: number): void {
    const c = this.state.context;
    c.previewShot = { ...shot }; this.lastPreviewAt = at; this.previewContext = c.contextId;
    this.previews = [...this.previews.filter(p => at - p.at <= 200), { at, values: { ...shot } }].slice(-32);
  }
  tick(): void {
    if (this.disposed) return;
    let changed = this.updateMotionGate() && this.state.context.phase !== 'armed';
    if (this.state.context.phase === 'armed' && this.now() - this.armedAt >= defaults.gesture.armedTimeoutMs && this.now() >= this.contactHoldUntil) {
      this.state.context.phase = 'adjust'; this.state.context.lockedShot = null; changed = true;
    }
    if (changed) this.publish();
  }
  command<T extends CommandType>(type: T, payload: CommandPayloads[T], source: import('../shared/contract').CommandSource = 'keyboard'): ControlCommand {
    const c = this.state.context;
    return { protocolVersion: '1.2', sessionId: c.sessionId, contextId: c.contextId,
      commandId: `${source}-${c.sessionId}-${++this.sequence}`, source, atMs: this.now(), type, payload } as ControlCommand;
  }
  submit(command: ControlCommand): CommandResult {
    if (this.publishing) throw new Error('Do not submit recursively from a state/context notification. Wait for a new input sample.');
    const raw: unknown = command;
    const receipt = (reason: ResultReason, shotId?: string): CommandResult => ({
      commandId: record(raw) && typeof raw.commandId === 'string' ? raw.commandId : '', accepted: reason === 'OK', reason,
      duplicate: false, contextId: this.state.context.contextId, phase: this.state.context.phase, ...(shotId ? { shotId } : {}),
    });
    if (!record(raw)) return receipt('INVALID_PAYLOAD');
    if (raw.protocolVersion !== '1.2') return receipt('VERSION_MISMATCH');
    if (typeof raw.sessionId !== 'string' || typeof raw.commandId !== 'string' || !raw.commandId || !Number.isSafeInteger(raw.contextId) || !finite(raw.atMs) || !commandTypes.has(raw.type as CommandType) || !['keyboard', 'motion', 'contact'].includes(raw.source as string) || !record(raw.payload)) return receipt('INVALID_PAYLOAD');
    if (command.sessionId !== this.state.context.sessionId) return receipt('SESSION_MISMATCH');
    const signature = fingerprint(command), cached = this.cache.get(command.commandId), failed = this.failedCommands.get(command.commandId);
    if (cached) return signature === cached.signature ? { ...cached.result, duplicate: true } : receipt('ID_REUSE');
    if (failed) { if (signature !== failed.signature) return receipt('ID_REUSE'); throw failed.error; }
    const finish = (reason: ResultReason, shotId?: string) => {
      const result = receipt(reason, shotId);
      if (command.type !== 'PREVIEW_SHOT') this.cache.set(command.commandId, { signature, result: { ...result } });
      return result;
    };
    this.tick();
    const c = this.state.context;
    if (command.contextId !== c.contextId) return finish('STALE_CONTEXT');
    if ((command.type === 'PREVIEW_SHOT' && command.source !== c.previewSource) || (command.source === 'motion' && c.previewSource !== 'motion')) return finish('INACTIVE_SOURCE');
    if (command.source === 'motion' && !c.motionActionsEnabled.includes(command.type)) return finish('ACTION_DISABLED');
    if (command.source === 'contact' && !c.contactEnabled) return finish('INPUT_DISABLED');
    const gloveSelection = command.source === 'contact' && c.previewSource === 'motion' && command.type === 'SELECT_BALL';
    if (gloveSelection) {
      const feedback = this.state.feedback;
      if (!feedback?.selectionPoint || feedback.validPair || feedback.tracking !== 'ready' ||
          feedback.focusedBallId !== command.payload.ballTypeId || !this.fresh(feedback.atMs, defaults.transport.maxFeedbackAgeMs)) {
        return finish('TRACKING_UNREADY');
      }
    } else if (command.source === 'contact' && c.previewSource === 'motion' && command.type !== 'CANCEL_SHOT' && !this.trackingReady()) return finish('TRACKING_UNREADY');
    if (command.type === 'COMMIT_SHOT' && command.source !== 'contact') return finish('ACTION_DISABLED');
    if (!c.inputEnabled || this.disposed) return finish('INPUT_DISABLED');
    if (command.source === 'motion' && (!c.motionEnabled || this.state.feedback?.contextId !== c.contextId || !this.trackingReady())) return finish('TRACKING_UNREADY');
    if (!(gloveSelection && c.phase === 'adjust') && !allowed[c.phase].includes(command.type)) return finish('WRONG_PHASE');
    if (!this.fresh(command.atMs, defaults.transport.maxSampleAgeMs)) return finish('STALE_INPUT');
    const payload = command.payload;
    if (command.type === 'PREVIEW_SHOT') {
      if (!validPreview(command.payload, c.limits)) return finish('INVALID_PAYLOAD');
      if (command.atMs <= this.lastPreviewAt) return finish('STALE_INPUT');
      this.recordPreview(command.payload, command.atMs);
      this.publish(false); return finish('OK');
    }
    if (command.type === 'SELECT_BALL') {
      if (Object.keys(payload).length !== 1 || typeof command.payload.ballTypeId !== 'string' || !isBallType(command.payload.ballTypeId)) return finish('INVALID_PAYLOAD');
      if (this.state.inventories[c.activePlayerId!][command.payload.ballTypeId] <= 0) return finish('OUT_OF_STOCK');
      if (gloveSelection) this.clearTracking();
      c.selectedBallId = command.payload.ballTypeId; c.previewShot ??= { ...defaults.defaultShot }; c.phase = 'adjust';
    } else {
      const snapshotCommand = command.type === 'COMMIT_SHOT' || (command.type === 'ARM_SHOT' && command.source === 'contact');
      if (snapshotCommand) {
        if (Object.keys(payload).length !== 1 || !('snapshotId' in payload) || typeof payload.snapshotId !== 'string') return finish('INVALID_PAYLOAD');
        const pending = this.contactPending;
        if (!pending || pending.id !== payload.snapshotId || pending.contextId !== c.contextId || this.now() - pending.at > contactSnapshotMaxAgeMs) return finish('PREVIEW_UNREADY');
      } else if (Object.keys(payload).length !== 0) return finish('INVALID_PAYLOAD');
      if (command.type === 'ARM_SHOT') {
        if (!c.previewShot || (command.source === 'motion' && (this.previewContext !== c.contextId || !this.fresh(this.lastPreviewAt, defaults.transport.maxSampleAgeMs)))) return finish('PREVIEW_UNREADY');
        c.lockedShot = { ...(snapshotCommand ? this.contactPending!.values : c.previewShot) }; c.phase = 'armed'; this.armedAt = this.now();
        this.clearTracking();
      } else if (command.type === 'CANCEL_SHOT') {
        if (c.phase === 'armed') c.phase = 'adjust';
        else { c.phase = 'select'; c.selectedBallId = null; }
        c.lockedShot = null;
      } else if (command.type === 'FIRE' || command.type === 'COMMIT_SHOT') {
        if (command.type === 'FIRE' && this.now() - this.armedAt >= defaults.gesture.armedTimeoutMs) { c.phase = 'adjust'; c.lockedShot = null; this.publish(); return finish('STALE_INPUT'); }
        if (command.type === 'COMMIT_SHOT') c.lockedShot = { ...this.contactPending!.values };
        if (!c.lockedShot || !c.selectedBallId || !isBallType(c.selectedBallId) || !this.state.origin) return finish('PREVIEW_UNREADY');
        if (this.state.inventories[c.activePlayerId!][c.selectedBallId] <= 0) return finish('OUT_OF_STOCK');
        const shotId = `${c.sessionId}-shot-${++this.shotSequence}`;
        const shot: ShotRequest = { ...c.lockedShot, shotId, sessionId: c.sessionId, ownerId: c.activePlayerId!, typeId: c.selectedBallId, origin: { ...this.state.origin } };
        try { this.physics.spawn(shot); }
        catch (cause) {
          this.physics.rollback(shotId);
          if (command.type === 'COMMIT_SHOT') c.lockedShot = null;
          const error = cause instanceof Error ? cause : new Error(String(cause));
          this.failedCommands.set(command.commandId, { signature, error });
          this.diagnostic('Launch failed. Restart the round. No bird was used.');
          throw error;
        }
        this.state.inventories[c.activePlayerId!][c.selectedBallId]--;
        this.state.shotsTaken++; this.state.currentShotId = shotId; c.lockedShot = null; c.phase = 'resolving';
        this.publish(); return finish('OK', shotId);
      }
    }
    this.publish(); return finish('OK');
  }
  destroy(): void {
    this.disposed = true; this.physics.reset(); this.cache.clear(); this.failedCommands.clear();
    this.contextListeners.clear(); this.listeners.clear(); this.clearTracking();
  }
}
