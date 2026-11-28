import type { GameState } from '../core/gameState';
import { levels } from '../config/levels';
import { birdSvg } from '../ui/art';
export function resultMarkup(state: GameState): string {
  const result = state.result!;
  const outcome = state.mode === 'solo' ? result.passed ? 'win' : 'loss' : result.winner ? 'win' : 'draw';
  const title = state.mode === 'solo' ? result.passed ? 'Victory!' : 'Defeat' : result.winner ? `Team ${result.winner} wins!` : 'Draw';
  const detail = state.mode === 'solo' ? `${levels[state.levelIndex].name} · Target ${result.target} pts` : 'Each team scores its birds by their center positions.';
  return `<div class="result-card" data-outcome="${outcome}"><div class="result-bird">${birdSvg(result.passed || result.winner === 'A' ? '#74bcb1' : '#e9b76c')}</div><p class="eyebrow">${state.mode === 'solo' ? `Level ${state.levelIndex + 1} / 5` : 'Round complete'}</p><h2>${title}</h2><p>${detail}</p><div class="result-score">${state.mode === 'solo' ? `<strong>${result.score.A}</strong><span>points / target ${result.target}</span>` : `<span>Team A</span><strong>${result.score.A}<i>:</i>${result.score.B}</strong><span>Team B</span>`}</div><div class="result-actions">${state.mode === 'solo' && result.passed && state.levelIndex < 4 ? '<button class="primary" data-action="next">Next level ↗</button>' : ''}<button class="${state.mode === 'duel' || !result.passed || state.levelIndex === 4 ? 'primary' : 'secondary'}" data-action="retry">${state.mode === 'duel' ? 'Rematch · switch starter' : 'Try this level again'}</button><button class="text-button" data-action="menu">Back to menu</button></div></div>`;
}
