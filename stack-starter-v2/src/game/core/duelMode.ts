import { levelFor } from '../config/rink';
import { scoreSolo } from './soloMode';
import type { PlayerId } from '../../shared/contract';
import type { BallSnapshot, GameResult } from './gameState';

export const otherPlayer = (player: PlayerId): PlayerId => player === 'A' ? 'B' : 'A';
export function scoreDuel(balls: BallSnapshot[], levelIndex = 0) {
  const level = levelFor('duel', levelIndex);
  return { A: scoreSolo(balls.filter(ball => ball.ownerId === 'A'), level), B: scoreSolo(balls.filter(ball => ball.ownerId === 'B'), level) };
}
export function duelResult(balls: BallSnapshot[], levelIndex = 0): GameResult {
  const score = scoreDuel(balls, levelIndex);
  return { score, winner: score.A === score.B ? null : score.A > score.B ? 'A' : 'B', passed: false, target: null };
}
