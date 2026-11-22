import defaults from '../../shared/defaults.json';
import type { BallTypeId, Inventory } from './ballDefinitions';
import type { Point } from '../core/gameState';
import type { PolygonObstacle, ScoringZone } from '../core/geometry';

export interface Level {
  id: string; name: string; hint: string; target: number;
  zoneHalfSizes: number[]; zonePoints: number[];
  scoringZones?: ScoringZone[]; obstacles: PolygonObstacle[];
  inventory: Inventory; initialBalls: (Point & { typeId: BallTypeId })[];
}

const names = ['First Light', 'Ramparts of Thorns', 'Rivals in the Narrows', 'Fortune on Every Wind', 'Hearts in Harmony'];
const hints = ['Thread the gap between the banks. Land in the top square for 4 points; reach 6 to pass.', 'Guide the waiting Sunny past the bowtie. Reach the small top square and score 11.', 'Two Sunny birds, five throws. Bank around the diagonal barrier toward the upper-right 4-point zone.', 'Two Peach birds, five throws. Bring the two waiting Sunny birds into the central squares.', 'Bank around the chevrons. Guide three waiting Sunny birds toward either 4-point square to reach 14.'];
export const levels: Level[] = defaults.soloLevels.map((level, index) => ({
  ...level, name: names[index], hint: hints[index], inventory: { ...defaults.inventory, ...level.inventory },
  initialBalls: (level.initialBalls ?? []).map(ball => ({ ...ball, typeId: ball.typeId as BallTypeId })),
}));
