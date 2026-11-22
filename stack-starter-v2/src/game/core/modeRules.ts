import type { PlayerId } from '../../shared/contract';
import defaults from '../../shared/defaults.json';
import { levels } from '../config/levels';
import { freshInventory } from '../config/ballDefinitions';
import type { BallSnapshot, Mode } from './gameState';
import { soloResult } from './soloMode';
import { duelResult, otherPlayer } from './duelMode';

export const initialInventories = (mode: Mode = 'duel', levelIndex = 0) => ({ A: mode === 'solo' ? { ...levels[levelIndex].inventory } : freshInventory(), B: freshInventory() });
export const totalShots = (mode: Mode, levelIndex = 0) => Object.values(initialInventories(mode, levelIndex).A).reduce((sum, count) => sum + count, 0) * (mode === 'solo' ? 1 : 2);
export const initialBalls = (mode: Mode, levelIndex: number): BallSnapshot[] => mode === 'duel' ? [] : levels[levelIndex].initialBalls.map((ball, index) => ({
  ...ball, id: `${levels[levelIndex].id}-waiting-${index + 1}`, ownerId: 'A', radius: defaults.world.ballRadius, inPlay: true,
}));
export const nextPlayer = (mode: Mode, player: PlayerId) => mode === 'solo' ? 'A' : otherPlayer(player);
export const matchResult = (mode: Mode, balls: BallSnapshot[], levelIndex: number) => mode === 'solo' ? soloResult(balls, levels[levelIndex]) : duelResult(balls, levelIndex);
