import type { CommandType, ResultReason } from '../shared/contract';
import { rinkFor } from '../game/config/rink';
import { clampShot } from '../game/physics/shotMath';
import { InputHost } from './inputHost';
import type { CommandPayloads } from './inputHost';

export const resultMessages: Record<ResultReason, string> = {
  OK: '', VERSION_MISMATCH: 'Input version mismatch. Please reload.', SESSION_MISMATCH: 'This input belongs to the previous game.',
  STALE_CONTEXT: 'The turn changed. Please try again.', INACTIVE_SOURCE: 'Take control of aiming first.', INPUT_DISABLED: 'Wait for the current throw to settle.',
  WRONG_PHASE: 'Choose a bird, aim, lock, then launch.', INVALID_PAYLOAD: 'Invalid input values.', STALE_INPUT: 'Input expired. Please try again.',
  OUT_OF_STOCK: 'This bird has already flown.', TRACKING_UNREADY: 'Gloves are not ready. Keyboard controls still work.', PREVIEW_UNREADY: 'Adjust your aim first.',
  ACTION_DISABLED: 'This glove action is disabled. Confirm with the keyboard.', ID_REUSE: 'Duplicate input blocked.',
};
export class KeyboardInput {
  private auxiliary: Window | null = null;
  constructor(private host: InputHost, private canvas: HTMLCanvasElement, private notice: (text: string) => void) {
    canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'Rink. Number keys choose a bird. Arrows aim. Enter locks. Space launches. Esc cancels.');
    window.addEventListener('keydown', this.onKey);
    canvas.addEventListener('pointerdown', this.onFocus);
    canvas.addEventListener('pointermove', this.onPointer);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }
  send<T extends CommandType>(type: T, payload: CommandPayloads[T]): void {
    try { const result = this.host.submit(this.host.command<T>(type, payload)); if (!result.accepted) this.notice(resultMessages[result.reason]); }
    catch (error) { console.error('Shot command failed', error); this.notice('Could not launch. Your bird is still available. Restart this round.'); }
  }
  focus(): void {
    if (this.auxiliary && !this.auxiliary.closed && this.auxiliary.document.hasFocus()) this.auxiliary.document.body.focus({ preventScroll: true });
    else this.canvas.focus({ preventScroll: true });
  }
  setAuxiliaryWindow(popup: Window | null): void {
    this.auxiliary?.removeEventListener('keydown', this.onKey);
    this.auxiliary = popup;
    popup?.addEventListener('keydown', this.onKey);
  }
  private onFocus = () => this.focus();
  private onKey = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input,textarea,select,button,a,[contenteditable="true"],[role="button"]')) return;
    const context = this.host.getContext();
    if (!context.inputEnabled || context.scene !== 'play') return;
    const isArrow = event.key.startsWith('Arrow');
    if (event.repeat && !isArrow) return;
    const ballIndex = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
    if (ballIndex < 0 && !['Enter', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(event.key)) return;
    event.preventDefault();
    if (ballIndex >= 0) {
      const ball = context.ballOptions[ballIndex];
      if (context.phase === 'select' && ball) this.send('SELECT_BALL', { ballTypeId: ball.id });
    } else if (event.key === 'Enter') this.send('ARM_SHOT', {});
    else if (event.key === ' ') this.send('FIRE', {});
    else if (event.key === 'Escape') this.send('CANCEL_SHOT', {});
    else if (isArrow) {
      // Explicit arrows may take over a motion lock; keyboard-owned locks stay frozen.
      if (context.previewSource === 'motion') this.host.setPreviewSource('keyboard');
      if (this.host.getContext().phase !== 'adjust') return;
      const shot = this.host.getContext().previewShot!;
      this.send('PREVIEW_SHOT', clampShot({ aimDeg: shot.aimDeg + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0),
        power01: shot.power01 + (event.key === 'ArrowUp' ? 0.05 : event.key === 'ArrowDown' ? -0.05 : 0) }));
    }
  };
  private onPointer = (event: PointerEvent) => {
    const state = this.host.getSnapshot(), context = state.context;
    if (!context.inputEnabled || context.phase !== 'adjust' || context.previewSource !== 'keyboard' || !state.origin) return;
    const bounds = this.canvas.getBoundingClientRect(), rink = rinkFor(state.mode);
    const x = (event.clientX - bounds.left) / bounds.width * rink.width, y = (event.clientY - bounds.top) / bounds.height * rink.height;
    this.send('PREVIEW_SHOT', clampShot({ aimDeg: Math.atan2(x - state.origin.x, state.origin.y - y) * 180 / Math.PI, power01: context.previewShot!.power01 }));
  };
  private onWheel = (event: WheelEvent) => {
    const context = this.host.getContext();
    if (!context.inputEnabled || !['adjust', 'armed'].includes(context.phase)) return;
    event.preventDefault();
    if (context.previewSource === 'motion') this.host.setPreviewSource('keyboard');
    const latest = this.host.getContext();
    if (latest.phase === 'adjust') this.send('PREVIEW_SHOT', clampShot({ ...latest.previewShot!, power01: latest.previewShot!.power01 - Math.sign(event.deltaY) * 0.05 }));
  };
  destroy(): void {
    this.setAuxiliaryWindow(null);
    window.removeEventListener('keydown', this.onKey);
    this.canvas.removeEventListener('pointerdown', this.onFocus); this.canvas.removeEventListener('pointermove', this.onPointer); this.canvas.removeEventListener('wheel', this.onWheel);
  }
}
