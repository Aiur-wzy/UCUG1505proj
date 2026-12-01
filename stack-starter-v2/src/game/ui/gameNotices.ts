import type { GameState } from '../core/gameState';
import { flowPresentation } from './flow';
import { feedbackMarkup, type ShotFeedback } from './shotFeedback';

interface Notice { key: string; kind: 'phase' | 'score'; html: string; duration: number; onFinished?: () => void }
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));

/** Transient presentation only. A score has priority; queued phases always reflect the latest state. */
export class GameNotices {
  private session = '';
  private phaseKey = '';
  private shown = new Set<string>();
  private current: Notice | null = null;
  private pending: Notice | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private element: HTMLElement, private screen: HTMLElement) {}
  get showingScore(): boolean { return this.current?.kind === 'score'; }
  private syncSession(state: GameState): void {
    if (this.session === state.context.sessionId) return;
    this.clear(); this.phaseKey = ''; this.shown.clear(); this.session = state.context.sessionId;
  }
  update(state: GameState, status: string, detail: string): void {
    this.syncSession(state);
    const c = state.context;
    if (c.scene === 'menu') { this.clear(); this.phaseKey = ''; return; }
    const key = `${c.scene}:${c.turnId}:${c.phase}:${state.paused}:${c.scene === 'calibration' ? status : ''}`;
    if (key === this.phaseKey) return;
    this.phaseKey = key;
    if (c.scene === 'result') { this.pending = null; return; }
    // The pause dialog already explains how to resume; it needs no second notice.
    if (state.paused) { this.clear(); return; }
    // Lock status belongs to the right-side power card; moving birds need a clear rink.
    if (c.scene === 'play' && (c.phase === 'armed' || c.phase === 'resolving')) {
      this.pending = null;
      if (this.current?.kind === 'phase') this.clear();
      return;
    }
    const noticeKey = `${c.scene}:${c.turnId}:${c.phase}:${c.scene === 'calibration' ? status : ''}`;
    if (this.shown.has(noticeKey)) {
      this.pending = null;
      if (this.current?.kind === 'phase' && this.current.key !== noticeKey) this.clear();
      return;
    }
    const flow = flowPresentation(state);
    const title = c.scene === 'calibration' ? status : flow.title;
    const selectDetail = state.mode === 'duel' && c.previewSource === 'motion'
      ? c.activePlayerId === 'B' ? 'B enters the camera; A steps out. Point to a bird.' : 'A enters the camera; B steps out. Point to a bird.'
      : 'Choose your next bird.';
    const caption = c.scene === 'calibration' ? detail
      : c.phase === 'select' ? selectDetail : c.phase === 'adjust' ? 'Set your direction and power.'
      : 'Scoring when all birds settle.';
    const icon = c.scene === 'calibration' ? '◎' : String(flow.step + 1).padStart(2,'0');
    const notice: Notice = { key: noticeKey, kind: 'phase', duration: 1600,
      html: `<div class="notice-card" data-phase="${c.phase}"><span class="notice-icon" aria-hidden="true">${icon}</span><span class="notice-eyebrow">${escape(flow.label)}</span><h2>${escape(title)}</h2><p>${escape(caption)}</p><span class="notice-lifetime" aria-hidden="true"></span></div>` };
    if (this.current?.kind === 'score') this.pending = notice;
    else this.show(notice);
  }
  score(state: GameState, recap: ShotFeedback, onFinished?: () => void): boolean {
    this.syncSession(state);
    const key = `score:${recap.shot}`;
    if (this.shown.has(key)) return false;
    this.pending = null;
    this.show({ key, kind: 'score', duration: 2400, onFinished, html: `<div class="notice-card notice-score">${feedbackMarkup(recap)}<span class="notice-lifetime" aria-hidden="true"></span></div>` });
    return true;
  }
  private show(notice: Notice): void {
    this.shown.add(notice.key);
    clearTimeout(this.timer); this.current = notice;
    this.element.innerHTML = notice.html; this.element.hidden = false;
    this.element.dataset.kind = notice.kind;
    this.element.style.setProperty('--notice-duration', `${notice.duration}ms`);
    this.screen.classList.toggle('showing-score-notice', notice.kind === 'score');
    this.timer = setTimeout(() => {
      this.element.hidden = true; this.current = null; this.screen.classList.remove('showing-score-notice');
      notice.onFinished?.();
      const next = this.pending; this.pending = null;
      if (next) this.show(next);
    }, notice.duration);
  }
  clear(): void {
    clearTimeout(this.timer); this.current = null; this.pending = null;
    this.element.hidden = true; this.screen.classList.remove('showing-score-notice');
  }
  destroy(): void { this.clear(); }
}
