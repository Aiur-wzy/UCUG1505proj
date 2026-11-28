import type { GameState } from '../core/gameState';
import { scoreDuel } from '../core/duelMode';
import { scoreSolo } from '../core/soloMode';
import { levels } from '../config/levels';

export interface ShotFeedback { shot: number; player: 'A' | 'B'; duel: boolean; before: { A: number; B: number }; after: { A: number; B: number } }
export function settledFeedback(previous: GameState | null, state: GameState): ShotFeedback | null {
  if (!previous || previous.context.sessionId !== state.context.sessionId || previous.context.phase !== 'resolving'
    || state.context.phase === 'resolving' || !['play', 'result'].includes(state.context.scene) || previous.shotsTaken !== state.shotsTaken) return null;
  const score = (s: GameState) => s.mode === 'duel' ? scoreDuel(s.balls, s.levelIndex) : { A: scoreSolo(s.balls, levels[s.levelIndex]), B: 0 };
  return { shot: state.shotsTaken, player: previous.context.activePlayerId ?? 'A', duel: state.mode === 'duel', before: score(previous), after: score(state) };
}
export function feedbackMarkup(result: ShotFeedback): string {
  const delta = (team: 'A' | 'B') => result.after[team] - result.before[team];
  const value = delta(result.player), tone = value > 0 ? 'gain' : value < 0 ? 'loss' : 'even';
  const signed = (n: number) => n > 0 ? `+${n}` : `−${Math.abs(n)}`;
  const teamTotal = (team: 'A' | 'B') => `${team}: ${result.before[team]} → ${result.after[team]} (${delta(team) === 0 ? '<span>No score change</span>' : signed(delta(team))})`;
  return `<div class="recap-content" data-tone="${tone}"><span class="recap-kicker">Shot ${result.shot} settled</span>
    <div class="recap-value">${result.duel ? `<span class="recap-team">Team ${result.player}</span>` : ''}${value === 0 ? '<strong class="recap-unchanged">No score change</strong>' : `<strong>${signed(value)}</strong><span>pts</span>`}</div>
    ${value === 0 ? '' : `<span class="recap-detail">${value > 0 ? 'Points gained' : 'Points lost'}</span>`}
    <div class="recap-totals">${result.duel ? `${teamTotal('A')}<br>${teamTotal('B')}` : `${result.before.A} → ${result.after.A} pts`}</div></div>`;
}
