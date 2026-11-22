import defaults from '../../shared/defaults.json';
import type { Point } from '../core/gameState';
import { closestOnSegment, dot, pointInPolygon, polygonEdges, subtract } from '../core/geometry';
import type { PolygonObstacle } from '../core/geometry';

const EPSILON = 1e-8;
export interface ObstacleContact { normal: Point; depth: number }
export interface ObstacleHit { normal: Point; t: number }
export function obstacleContact(position: Point, radius: number, obstacle: PolygonObstacle): ObstacleContact | null {
  let distance = Infinity, normal = { x: 0, y: 0 };
  const inside = pointInPolygon(position, obstacle.vertices);
  for (const edge of polygonEdges(obstacle.vertices)) {
    const closest = closestOnSegment(position, edge.a, edge.b), delta = subtract(position, closest), length = Math.hypot(delta.x, delta.y);
    if (length < distance) {
      distance = length;
      normal = inside || length < EPSILON ? edge.normal : { x: delta.x / length, y: delta.y / length };
    }
  }
  return inside || distance <= radius + EPSILON ? { normal, depth: inside ? radius + distance : Math.max(0, radius - distance) } : null;
}
/** Sweep against offset faces and circular corners, including grazing hits. */
export function sweepObstacles(start: Point, move: Point, radius: number, obstacles: PolygonObstacle[]): ObstacleHit | null {
  let best: ObstacleHit | null = null;
  const accept = (t: number, normal: Point) => {
    if (t >= -EPSILON && t <= 1 + EPSILON && (!best || t < best.t) && dot(move, normal) < -EPSILON) best = { t: Math.max(0, Math.min(1, t)), normal };
  };
  for (const obstacle of obstacles) {
    const contact = obstacleContact(start, radius, obstacle);
    if (contact) accept(0, contact.normal);
    for (const { a, b, normal } of polygonEdges(obstacle.vertices)) {
      const normalSpeed = dot(move, normal), distance = dot(subtract(start, a), normal);
      if (normalSpeed < -EPSILON && distance >= radius - EPSILON) {
        const t = (radius - distance) / normalSpeed, edge = subtract(b, a);
        const point = { x: start.x + move.x * t, y: start.y + move.y * t };
        const along = dot(subtract(point, a), edge) / dot(edge, edge);
        if (along >= 0 && along <= 1) accept(t, normal);
      }
      const offset = subtract(start, a), aa = dot(move, move), bb = 2 * dot(offset, move), cc = dot(offset, offset) - radius * radius;
      const discriminant = bb * bb - 4 * aa * cc;
      if (aa > EPSILON && discriminant >= 0 && cc >= -EPSILON) {
        const t = (-bb - Math.sqrt(discriminant)) / (2 * aa);
        const normal = { x: (offset.x + move.x * t) / radius, y: (offset.y + move.y * t) / radius };
        accept(t, normal);
      }
    }
  }
  return best;
}
/** Match rink walls: damp the normal component, preserve the tangent. */
export function reflectObstacle(velocity: Point, normal: Point): Point {
  const approach = dot(velocity, normal);
  if (approach >= 0) return { ...velocity };
  const impulse = (1 + defaults.physics.wallRestitution) * approach;
  return { x: velocity.x - impulse * normal.x, y: velocity.y - impulse * normal.y };
}
