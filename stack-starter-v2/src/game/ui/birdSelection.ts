import type { BirdSelectionTarget, PlayerId } from '../../shared/contract';
import type { GameState } from '../core/gameState';
import { ballDefinitions } from '../config/ballDefinitions';
import { birdSvg } from './art';

/** Persistent cards keep pointer and keyboard focus stable as game feedback arrives. */
export class BirdSelection {
  private hovered: string | null = null;
  private focused: string | null = null;
  private glove: string | null = null;
  private dismissed: string | null = null;
  private visible = false;
  private activeTeam = false;
  constructor(private inventory: HTMLElement, signal: AbortSignal, prefix = '') {
    inventory.innerHTML = ballDefinitions.map((bird, index) => `
      <div class="bird-choice" data-bird="${bird.id}">
        <button class="bird-card" data-ball="${bird.id}" aria-pressed="false" aria-describedby="${prefix}bird-info-${bird.id}">
          <span class="bird-model">${birdSvg('#' + bird.color.toString(16))}<span class="bird-count" aria-hidden="true">0×</span></span><strong>${bird.name}</strong>
        </button>
        <div class="bird-tooltip" id="${prefix}bird-info-${bird.id}" role="tooltip" hidden>
          <strong>${bird.label}</strong><p>${bird.description}</p><span class="bird-availability"></span><span class="bird-shortcut">Key ${index + 1}</span>
        </div>
      </div>`).join('');
    for (const item of this.items()) {
      const id = item.dataset.bird!;
      item.addEventListener('pointerenter', () => { this.hovered = id; this.dismissed = null; this.show(); }, { signal });
      item.addEventListener('pointerleave', () => { this.hovered = null; this.show(); }, { signal });
      item.addEventListener('focusin', () => { this.focused = id; this.dismissed = null; this.show(); }, { signal });
      item.addEventListener('focusout', () => { this.focused = null; this.show(); }, { signal });
    }
    inventory.ownerDocument.addEventListener('keydown', event => {
      if (event.key === 'Escape') { this.dismissed = this.active(); this.show(); }
    }, { signal });
  }
  private items(): HTMLElement[] { return Array.from(this.inventory.querySelectorAll<HTMLElement>('.bird-choice')); }
  private active(): string | null { return this.glove ?? this.hovered ?? this.focused; }
  private show(): void {
    for (const item of this.items()) {
      const id = item.dataset.bird!;
      item.querySelector<HTMLElement>('.bird-tooltip')!.hidden = !this.visible || this.active() !== id || this.dismissed === id;
    }
  }
  update(state: GameState, owner: PlayerId = state.context.activePlayerId ?? 'A'): void {
    const c = state.context;
    this.visible = c.scene === 'play' && !state.paused && !this.inventory.closest('[hidden]');
    this.activeTeam = owner === c.activePlayerId;
    this.inventory.closest('.bird-selection')?.classList.toggle('active-team', this.activeTeam);
    const horizontal = !!this.inventory.closest('.has-glove-camera .camera-and-birds');
    this.inventory.closest<HTMLElement>('.bird-selection')!.dataset.owner = owner;
    this.inventory.setAttribute('aria-label', horizontal ? `Team ${owner} bird choices, left to right` : `Team ${owner} bird choices, top to bottom`);
    const glove = this.visible && this.activeTeam && c.phase === 'select' && c.motionEnabled ? state.feedback?.focusedBallId ?? null : null;
    if (glove !== this.glove) this.dismissed = null;
    this.glove = glove;
    for (const item of this.items()) {
      const id = item.dataset.bird!;
      const bird = ballDefinitions.find(bird => bird.id === id)!;
      const remaining = state.inventories[owner][bird.id];
      const button = item.querySelector<HTMLButtonElement>('button')!;
      button.dataset.player = owner;
      button.disabled = !this.activeTeam || !c.inputEnabled || c.phase !== 'select' || !remaining;
      button.classList.toggle('selected', this.activeTeam && c.selectedBallId === id);
      button.classList.toggle('glove-focused', glove === id);
      button.setAttribute('aria-pressed', String(this.activeTeam && c.selectedBallId === id));
      button.setAttribute('aria-label', `${bird.name}, ${bird.label}, ${remaining} remaining`);
      const count = item.querySelector<HTMLElement>('.bird-count')!;
      const countText = `${remaining}×`;
      if (count.textContent !== countText) count.textContent = countText;
      count.classList.toggle('empty', remaining === 0);
      button.style.setProperty('--hold', `${glove === id ? Math.round((state.feedback?.holdProgress01 ?? 0) * 100) : 0}%`);
      item.querySelector<HTMLElement>('.bird-availability')!.textContent = remaining ? `${remaining} remaining` : 'Used this round';
    }
    this.show();
  }
  targets(): BirdSelectionTarget[] {
    if (!this.visible || !this.activeTeam) return [];
    const camera = this.inventory.closest('.has-glove-camera .camera-and-birds')?.querySelector('.rink-camera-view')?.getBoundingClientRect();
    return this.items().flatMap(item => {
      const rect = item.querySelector('button')!.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.top < 0 || rect.bottom > window.innerHeight) return [];
      // The top band of the mirrored preview maps directly to the aligned bird row.
      // Hover feedback is immediate; selection still follows the existing dwell/contact rules.
      if (camera?.width) return [{ id: item.dataset.bird!, left: Math.max(0, (rect.left - camera.left) / camera.width),
        right: Math.min(1, (rect.right - camera.left) / camera.width), top: 0, bottom: .28 }];
      return [{ id: item.dataset.bird!, left: rect.left / window.innerWidth, right: rect.right / window.innerWidth,
        top: rect.top / window.innerHeight, bottom: rect.bottom / window.innerHeight }];
    });
  }
}
