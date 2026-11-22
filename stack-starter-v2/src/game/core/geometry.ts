import type { Point } from './gameState';

export interface PolygonObstacle { id: string; vertices: Point[]; parts?: Point[][] }
export interface ScoringZone { points: number; vertices: Point[]; label: Point }
export const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
export const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
/** Area centroid keeps convex sensor pieces aligned with the shared outline. */
export function polygonCentroid(vertices: Point[]): Point {
  let area2 = 0, x = 0, y = 0;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i], b = vertices[(i + 1) % vertices.length], cross = a.x * b.y - b.x * a.y;
    area2 += cross; x += (a.x + b.x) * cross; y += (a.y + b.y) * cross;
  }
  return { x: x / (3 * area2), y: y / (3 * area2) };
}
export function closestOnSegment(point: Point, a: Point, b: Point): Point {
  const edge = subtract(b, a), length2 = dot(edge, edge);
  const t = length2 ? Math.max(0, Math.min(1, dot(subtract(point, a), edge) / length2)) : 0;
  return { x: a.x + edge.x * t, y: a.y + edge.y * t };
}
/** Boundary centers count; a bird scores only the highest containing region. */
export function pointInPolygon(point: Point, vertices: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const a = vertices[j], b = vertices[i], nearest = closestOnSegment(point, a, b);
    if (Math.hypot(point.x - nearest.x, point.y - nearest.y) < 1e-8) return true;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export function polygonEdges(vertices: Point[]): { a: Point; b: Point; normal: Point }[] {
  const area = vertices.reduce((sum, a, i) => { const b = vertices[(i + 1) % vertices.length]; return sum + a.x * b.y - b.x * a.y; }, 0);
  return vertices.map((a, i) => {
    const b = vertices[(i + 1) % vertices.length], dx = b.x - a.x, dy = b.y - a.y;
    const scale = (area >= 0 ? 1 : -1) / Math.hypot(dx, dy);
    return { a, b, normal: { x: dy * scale, y: -dx * scale } };
  });
}
