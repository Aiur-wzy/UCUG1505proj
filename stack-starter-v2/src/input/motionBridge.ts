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
  confirmReady(): boolean { return this.controller?.confirmReady?.() ?? false; }
  action(): { id: string; label: string } { return this.controller?.calibrationAction?.() ?? { id: 'source', label: 'Choose camera or simulation' }; }
  guided(action: 'next' | 'back'): void { this.controller?.guided?.(action); }
  activate(camera: boolean): void { this.controller?.activate?.(camera); }
  invert(): void { this.controller?.invert?.(); }
  async start(force = false, mode = this.host.getSnapshot().mode): Promise<void> {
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
        await controller.start(this.host);
      }
      if (generation !== this.generation) return;
      for (const player of players) {
        if (!force && this.controller!.hasProfile?.(player)) continue;
        const result = await this.controller!.calibrate(player);
        if (generation !== this.generation) return;
        if (!result.ok) throw new Error(result.reason ?? 'Calibration was not completed');
      }
      this.host.setCalibrating(false); this.notice('Calibration saved for this camera session.');
    } catch (error) {
      if (generation !== this.generation) return;
      this.stop(); this.host.setCalibrating(false);
      this.notice(`Gloves are not ready: ${error instanceof Error ? error.message : String(error)}. Keyboard controls remain available.`);
    } finally { if (generation === this.generation) this.busy = false; }
  }
  stop(): void { this.generation++; this.busy = false; this.unsubscribe?.(); this.unsubscribe = null; this.controller?.stop(); this.controller = null; }
}
