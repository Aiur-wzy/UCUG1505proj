import type { GameState } from '../core/gameState';

/** Mirror the existing preview, including tracking marks. Never open a second stream. */
export class LiveCameraPreview {
  private timer: ReturnType<typeof setInterval>;
  private enabled = false;
  private selectionFrameAt = -Infinity;
  private source: string | null = null;
  private status = '';
  private turnPrompt = '';
  constructor(private root: HTMLElement, private deck: HTMLElement) {
    this.timer = setInterval(() => this.draw(), 66);
  }
  update(state: GameState, source: string | null): void {
    this.enabled = state.context.scene !== 'menu' && (state.context.previewSource === 'motion' || state.context.scene === 'calibration');
    this.source = source;
    this.turnPrompt = state.mode === 'duel' && state.context.activePlayerId
      ? state.context.activePlayerId === 'A' ? 'A shows one glove; B steps out. Point to a bird.' : 'B shows one glove; A steps out. Point to a bird.'
      : 'Show only one glove to choose a bird.';
    if (state.context.phase === 'adjust') this.turnPrompt = 'Show both gloves to aim or point with one to switch birds.';
    this.root.hidden = !this.enabled;
    const screen = this.root.closest('#play-screen')!;
    screen.classList.toggle('has-glove-camera', this.enabled);
    const selection = this.root.closest('.camera-and-birds')!;
    const teamA = screen.querySelector<HTMLElement>('#team-a-birds')!;
    const parent = this.enabled ? selection : screen.querySelector('.arena-stage')!;
    if (teamA.parentElement !== parent) parent.prepend(teamA);
    this.root.dataset.selecting = String(state.context.scene === 'play' && (state.context.phase === 'select' || (state.context.phase === 'adjust' && !!state.feedback?.selectionPoint)) && !state.paused);
    this.root.dataset.calibrating = String(state.context.scene === 'calibration');
    for (const zone of this.root.querySelectorAll<HTMLElement>('[data-bird-zone]')) zone.classList.toggle('glove-focused', !!state.feedback?.selectionPoint && zone.dataset.birdZone === state.feedback?.focusedBallId);
    const cursor = this.root.querySelector<HTMLElement>('#glove-cursor')!;
    const point = this.root.dataset.selecting === 'true' && state.feedback?.selectionPoint;
    cursor.hidden = !point;
    if (point) {
      cursor.style.left = `${point.x * 100}%`; cursor.style.top = `${point.y * 100}%`;
    }
    this.status = state.context.scene === 'calibration' ? 'Calibrate in controls' : state.context.phase === 'armed' && state.context.motionEnabled ? 'Shot locked' : state.context.motionEnabled ? 'Gloves tracked' : 'Keep both gloves visible';
    if (point && state.feedback && state.feedback.atMs !== this.selectionFrameAt) {
      this.selectionFrameAt = state.feedback.atMs;
      this.draw(); // Show the tracking line and its selection cursor in the same paint.
    }
  }
  private text(selector: string, value: string): void {
    const el = this.root.querySelector<HTMLElement>(selector)!;
    if (el.dataset.copy !== value) { el.dataset.copy = value; el.textContent = value; }
  }
  private draw(): void {
    if (!this.enabled) return;
    const input = this.deck.querySelector<HTMLCanvasElement>('canvas[data-role="image"]');
    const overlay = this.deck.querySelector<HTMLCanvasElement>('canvas[data-role="overlay"]');
    const live = !!input && !!this.source && Date.now() - Number(input.dataset.frameAt ?? 0) < 1800;
    this.root.dataset.live = String(live);
    this.root.querySelector<HTMLElement>('#rink-camera-placeholder')!.hidden = live;
    const output = this.root.querySelector<HTMLCanvasElement>('#rink-camera-image')!;
    output.hidden = !live;
    this.text('#rink-camera-source', this.source === 'simulation' ? 'Simulation' : 'Live');
    this.text('#rink-camera-status', live ? this.root.dataset.selecting === 'true' ? this.turnPrompt : this.status : 'Waiting for camera');
    if (!live) return;
    const ctx = output.getContext('2d')!;
    ctx.save(); ctx.translate(output.width, 0); ctx.scale(-1, 1);
    ctx.drawImage(input, 0, 0, output.width, output.height); ctx.restore();
    if (overlay) ctx.drawImage(overlay, 0, 0, output.width, output.height);
  }
  destroy(): void { clearInterval(this.timer); }
}
