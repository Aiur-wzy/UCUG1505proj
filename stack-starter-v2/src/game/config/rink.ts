import defaults from '../../shared/defaults.json';
import { levels } from './levels';
import type { Level } from './levels';
import type { Mode, Point } from '../core/gameState';

export interface RinkBounds { width: number; height: number }
export const rinkScale = (mode: Mode): number => mode === 'duel' ? defaults.duel.rinkScale : 1;
export function rinkFor(mode: Mode) {
  const scale = rinkScale(mode), world = defaults.world;
  return { width: world.width * scale, height: world.height * scale,
    launch: { x: world.launch.x * scale, y: world.launch.y * scale },
    launchCandidatesX: world.launchCandidatesX.map(x => x * scale),
    walls: { ...world.walls, thickness: world.walls.thickness * scale } };
}
const scalePoint = (point: Point, scale: number): Point => ({ x: point.x * scale, y: point.y * scale });
const duelLevels: Level[] = levels.map(level => {
  const scale = rinkScale('duel');
  return { ...level, initialBalls: [], zoneHalfSizes: level.zoneHalfSizes.map(size => size * scale),
    scoringZones: level.scoringZones?.map(zone => ({ ...zone, vertices: zone.vertices.map(p => scalePoint(p, scale)), label: scalePoint(zone.label, scale) })),
    obstacles: level.obstacles.map(obstacle => ({ ...obstacle, vertices: obstacle.vertices.map(p => scalePoint(p, scale)), parts: obstacle.parts?.map(part => part.map(p => scalePoint(p, scale))) })) };
});
export const levelFor = (mode: Mode, index: number): Level => (mode === 'duel' ? duelLevels : levels)[index];
