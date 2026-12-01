import type { MotionController } from '../shared/contract';
import type { InputHost } from './inputHost';
type ControllerModule = { createMotionController(): MotionController };
const modules = import.meta.glob<ControllerModule>('../motion/controller.ts');
/** One camera session, retained across rounds and menus. */
export class MotionBridge {
  readonly available = Object.keys(modules).length > 0;
  private controller: MotionController | null = null;
  private unsubscribe: (() => void) | null = null;
  private generation = 0;
  private busy = false;
  constructor(private host: InputHost, private notice: (message: string) => void) { host.requestCalibration = () => { void this.start(true); }; }
  get active(): boolean { return !!this.controller; }
  preparation() { return this.controller?.preparation?.(); }
  action(): { id: string; label: string } { return this.controller?.calibrationAction?.() ?? { id: 'source', label: 'Choose camera or simulation' }; }
  guided(action: 'next' | 'back'): void { this.controller?.guided?.(action); }
  activate(camera: boolean): void { this.controller?.activate?.(camera); }
  invert(): void { this.controller?.invert?.(); }
  async start(force = false, mode = this.host.getSnapshot().mode, autoCamera = false): Promise<void> {
    const c = this.host.getContext();
    if (this.busy || c.phase === 'resolving' || !['menu', 'play', 'calibration'].includes(c.scene)) return;
    const load = modules['../motion/controller.ts']; if (!load) return;
    if (this.controller && !this.controller.isRunning?.()) this.stop();
    const generation = this.generation; this.busy = true;
    this.host.setPreviewSource('motion');
    const players = mode === 'duel' ? ['A', 'B'] as const : ['A'] as const;
    try {
      if (this.controller && !force && players.every(p => this.controller!.hasProfile?.(p))) return;
      this.host.setCalibrating(true);
      if (!this.controller) {
        const module = await load(); if (generation !== this.generation) return;
        const controller = module.createMotionController(); this.controller = controller;
        this.unsubscribe = this.host.onContext(context => controller.setContext(context));
        const started = controller.start(this.host);
        if (autoCamera) controller.activate?.(true);
        await started;
      }
      if (generation !== this.generation) return;
      const pending = new Set(players.filter(player => force || !this.controller!.hasProfile?.(player)));
      while (pending.size) {
        const result = await this.controller!.calibrate(pending.values().next().value!, players);
        if (generation !== this.generation) return;
        if (!result.ok) {
          if (result.reason === 'Calibration cancelled' && this.controller.isRunning?.()) {
            this.host.setCalibrating(false);
            return;
          }
          throw new Error(result.reason ?? 'Calibration was not completed');
        }
        pending.delete(result.playerId);
        // Changing glove colors invalidates every profile, including a player saved earlier in this workflow.
        const saved = this.controller.preparation?.().saved;
        for (const player of players) {
          if (force && saved ? !saved.includes(player) : this.controller.hasProfile && !this.controller.hasProfile(player)) pending.add(player);
        }
      }
      this.host.setCalibrating(false); this.notice(force ? 'Calibration saved for this camera session.' : 'Using default calibration.');
    } catch (error) {
      if (generation !== this.generation) return;
      this.stop(); this.host.setCalibrating(false);
      this.notice(`Gloves are not ready: ${error instanceof Error ? error.message : String(error)}. Keyboard controls remain available.`);
    } finally { if (generation === this.generation) this.busy = false; }
  }
  stop(): void { this.generation++; this.busy = false; this.unsubscribe?.(); this.unsubscribe = null; this.controller?.stop(); this.controller = null; }
}
