import type { MotionController } from '../shared/contract';
import type { InputHost } from './inputHost';

type ControllerModule = { createMotionController(): MotionController };
// B adds this module. A owns lifecycle wiring, never camera pixels or gestures.
const modules = import.meta.glob<ControllerModule>('../motion/controller.ts');
export class MotionBridge {
  readonly available = Object.keys(modules).length > 0;
  private controller: MotionController | null = null;
  private unsubscribe: (() => void) | null = null;
  private generation = 0;
  constructor(private host: InputHost, private notice: (message: string) => void) {}
  async start(): Promise<void> {
    const context = this.host.getContext();
    if (context.phase === 'resolving' || !['play', 'calibration'].includes(context.scene)) return;
    this.stop(); const generation = this.generation;
    const load = modules['../motion/controller.ts'];
    if (!load) { this.notice('Glove input is unavailable. You can play with keyboard and mouse.'); return; }
    this.host.setPreviewSource('motion'); this.host.setCalibrating(true);
    let controller: MotionController | null = null;
    try {
      const module = await load();
      if (generation !== this.generation) return;
      controller = module.createMotionController(); this.controller = controller;
      this.unsubscribe = this.host.onContext(context => controller!.setContext(context));
      await controller.start(this.host);
      if (generation !== this.generation) { controller.stop(); return; }
      for (const player of this.host.getSnapshot().mode === 'duel' ? ['A', 'B'] as const : ['A'] as const) {
        const result = await controller.calibrate(player);
        if (generation !== this.generation) { controller.stop(); return; }
        if (!result.ok) throw new Error(result.reason ?? 'Calibration was not completed');
      }
      this.host.setCalibrating(false); this.notice('Gloves calibrated. Enter, Space and Esc remain available.');
    } catch (error) {
      if (generation !== this.generation) return;
      this.stop(); this.host.setCalibrating(false);
      this.notice(`Gloves are not ready: ${error instanceof Error ? error.message : String(error)}. You can switch to keyboard controls.`);
    }
  }
  stop(): void { this.generation++; this.unsubscribe?.(); this.unsubscribe = null; this.controller?.stop(); this.controller = null; }
}
