import { expect, it } from 'vitest';
import defaults from '../../src/shared/defaults.json';
import { levels } from '../../src/game/config/levels';
import { initialBalls, initialInventories, totalShots } from '../../src/game/core/modeRules';
import { scoreSolo, soloResult } from '../../src/game/core/soloMode';
import type { BallSnapshot, Point } from '../../src/game/core/gameState';
import { dot, subtract, polygonEdges } from '../../src/game/core/geometry';
import { obstacleContact, sweepObstacles, reflectObstacle } from '../../src/game/physics/obstacles';
import { flowPresentation } from '../../src/game/ui/flow';
import { harness } from '../input/helpers';

const bird = (x: number, y: number): BallSnapshot => ({ x, y, radius: 18, id: `${x}-${y}`, inPlay: true, ownerId: 'A', typeId: 'normal' });
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const area = (vertices: Point[]) => Math.abs(vertices.reduce((sum, a, i) => { const b = vertices[(i + 1) % vertices.length]; return sum + a.x * b.y - a.y * b.x; }, 0)) / 2;
it('separates shared scoring edges while counting centers against the new visible regions', () => {
  const box = (vertices: Point[]) => ({ left: Math.min(...vertices.map(p => p.x)), right: Math.max(...vertices.map(p => p.x)), top: Math.min(...vertices.map(p => p.y)), bottom: Math.max(...vertices.map(p => p.y)) });
  for (const index of [0, 2, 3]) {
    const boxes = levels[index].scoringZones!.map(zone => box(zone.vertices));
    for (let i = 1; i < boxes.length; i++) {
      const inner = boxes[i], outer = boxes[i - 1];
      expect(inner.left - outer.left).toBeGreaterThanOrEqual(10);
      expect(outer.right - inner.right).toBeGreaterThanOrEqual(10);
      expect(inner.top - outer.top).toBeGreaterThanOrEqual(10);
      expect(outer.bottom - inner.bottom).toBeGreaterThanOrEqual(10);
    }
  }
  expect(scoreSolo([bird(240, 19.99)], levels[0])).toBe(1);
  expect(scoreSolo([bird(240, 20)], levels[0])).toBe(2);
  expect(scoreSolo([bird(240, 35.99)], levels[0])).toBe(2);
  expect(scoreSolo([bird(240, 36)], levels[0])).toBe(4);
  for (const [x, y, score] of [[19.99, 100, 1], [20, 100, 2], [460.01, 100, 1], [450, 100, 4], [450.01, 100, 2], [300, 230.01, 2]]) expect(scoreSolo([bird(x, y)], levels[2])).toBe(score);
});
it('keeps Level 3 banks and regions on the sketch dimensions with the diagonal edge collinear', () => {
  const level = levels[2], [left, right, diagonal] = level.obstacles;
  expect(left.vertices).toEqual([{ x: 0, y: 400 }, { x: 80, y: 480 }, { x: 0, y: 560 }]);
  expect(right.vertices).toEqual([{ x: 480, y: 240 }, { x: 480, y: 400 }, { x: 400, y: 320 }]);
  expect(diagonal.vertices.reduce((top, p) => p.y < top.y ? p : top).x).toBe(240);
  for (const p of [right.vertices[0], right.vertices[2], diagonal.vertices[1], diagonal.vertices[2]]) expect(p.x + p.y).toBe(720);
  for (let i = 0; i < 4; i++) expect(dot(subtract(diagonal.vertices[(i + 1) % 4], diagonal.vertices[i]), subtract(diagonal.vertices[(i + 3) % 4], diagonal.vertices[i]))).toBe(0);
  expect(level.scoringZones!.map(z => [z.points, Math.max(...z.vertices.map(p => p.y))])).toEqual([[1, 480], [2, 240], [4, 230]]);
  expect(level.scoringZones![2].vertices).toEqual([{ x: 240, y: 80 }, { x: 450, y: 80 }, { x: 450, y: 230 }, { x: 240, y: 230 }]);
});
it('gives Level 4 concentric 480, 200 and 100 squares, 60-hypotenuse triangles and four-triangle rectangles', () => {
  const level = levels[3];
  for (const [i, size] of [480, 200, 100].entries()) {
    const vertices = level.scoringZones![i].vertices;
    expect(vertices.reduce((sum, p) => sum + p.x, 0) / 4).toBe(240);
    expect(vertices.reduce((sum, p) => sum + p.y, 0) / 4).toBe(240);
    for (let j = 0; j < 4; j++) expect(length(vertices[j], vertices[(j + 1) % 4])).toBe(size);
  }
  for (const obstacle of level.obstacles.slice(4)) {
    const lengths = obstacle.vertices.map((p, i, vs) => length(p, vs[(i + 1) % vs.length])).sort((a, b) => a - b);
    expect(lengths[2]).toBe(60); expect(lengths[0]).toBeCloseTo(60 / Math.SQRT2); expect(lengths[1]).toBeCloseTo(lengths[0]);
    expect(area(obstacle.vertices)).toBe(900);
  }
  for (const obstacle of level.obstacles.slice(0, 4)) {
    expect(area(obstacle.vertices)).toBe(4 * 900);
    for (let i = 0; i < 4; i++) expect(dot(subtract(obstacle.vertices[(i + 1) % 4], obstacle.vertices[i]), subtract(obstacle.vertices[(i + 3) % 4], obstacle.vertices[i]))).toBe(0);
  }
  const [nw, ne, sw, se] = level.obstacles;
  expect(nw.vertices.some(p => p.x === 60)).toBe(true); expect(sw.vertices.some(p => p.x === 60)).toBe(true);
  expect(nw.vertices.some(p => p.y === 60)).toBe(true); expect(ne.vertices.some(p => p.y === 60)).toBe(true);
  expect(ne.vertices.some(p => p.x === 420)).toBe(true); expect(se.vertices.some(p => p.x === 420)).toBe(true);
});
it.each([
  [2, 100, 450, 1], [2, 100, 240, 2], [2, 100, 240.01, 1], [2, 240, 100, 4], [2, 239.99, 100, 2],
  [2, 360, 79.99, 2], [2, 360, 240.01, 1], [2, 240, 480, 1], [2, 240, 480.01, 0], [2, 240, 360, 0],
  [3, 240, 240, 4], [3, 190, 190, 4], [3, 189.99, 200, 2], [3, 140, 200, 2], [3, 139.99, 200, 1],
  [3, 240, 480, 1], [3, 240, 480.01, 0], [3, 105, 105, 0], [3, 240, 75, 0],
])('Level index %s scores center (%s, %s) as %s', (index, x, y, points) => {
  expect(scoreSolo([bird(x, y)], levels[index])).toBe(points);
  expect(scoreSolo([{ ...bird(x, y), radius: 30 }], levels[index])).toBe(points);
});
it('starts two ordinary yellow birds outside the second square without spending any throws', () => {
  const balls = initialBalls('solo', 3), level = levels[3];
  expect(balls.map(p => [p.x, p.y, p.typeId])).toEqual([[240, 122, 'normal'], [240, 358, 'normal']]);
  expect(balls[0].y + balls[0].radius).toBe(140); expect(balls[1].y - balls[1].radius).toBe(340);
  for (const ball of balls) for (const obstacle of level.obstacles) expect(obstacleContact(ball, ball.radius, obstacle)).toBeNull();
  expect(scoreSolo(balls, level)).toBe(2);
  const h = harness(); h.host.start('solo', 3);
  expect(h.host.getSnapshot().shotsTaken).toBe(0); expect(h.host.getSnapshot().balls).toEqual(balls); expect(h.seeded()).toEqual(balls);
  h.host.retry(); expect(h.seeded()).toHaveLength(2);
  h.host.start('solo', 2); expect(h.seeded()).toEqual([]);
  h.host.start('solo', 3); h.host.start('duel'); expect(h.seeded()).toEqual([]);
  h.host.start('solo', 3); h.host.menu(); expect(h.seeded()).toEqual([]);
});
it('reflects every edge of the diagonal rectangles in both winding directions without losing tangent speed', () => {
  for (const index of [2, 3]) for (const obstacle of levels[index].obstacles.filter(p => p.vertices.length === 4)) {
    for (const { a, b, normal } of polygonEdges(obstacle.vertices)) {
      const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const start = { x: midpoint.x + normal.x * 20, y: midpoint.y + normal.y * 20 };
      const move = { x: -normal.x * 4 - normal.y, y: -normal.y * 4 + normal.x };
      const hit = sweepObstacles(start, move, 18, [obstacle])!;
      expect(hit.t).toBeCloseTo(.5); expect(hit.normal.x).toBeCloseTo(normal.x); expect(hit.normal.y).toBeCloseTo(normal.y);
      const reflected = reflectObstacle(move, hit.normal);
      expect(dot(reflected, normal)).toBeCloseTo(4 * .85);
      expect(dot(reflected, { x: -normal.y, y: normal.x })).toBeCloseTo(1);
    }
  }
});
it.each([[2, 'normal', 12], [3, 'sticky', 14]] as const)('Level index %s permits the extra %s and waits for all five throws at target %s', (index, extra, target) => {
  const h = harness(); h.host.start('solo', index);
  const inventory = initialInventories('solo', index).A;
  expect(inventory[extra]).toBe(2); expect(totalShots('solo', index)).toBe(5);
  expect(h.host.getContext().ballOptions.find(option => option.id === extra)?.remaining).toBe(2);
  const order = [extra, extra, ...Object.keys(inventory).filter(type => type !== extra)];
  const center = index === 2 ? { x: 360, y: 160 } : { x: 240, y: 240 };
  const passed = Array.from({ length: 4 }, (_, i) => bird(center.x + (i % 2 ? 18 : -18), center.y + (i < 2 ? -18 : 18)));
  for (const [i, type] of order.entries()) {
    expect(h.send('SELECT_BALL', { ballTypeId: type }).accepted).toBe(true);
    h.send('ARM_SHOT', {}); h.send('FIRE', {});
    expect(flowPresentation(h.host.getSnapshot()).detail.includes('Final bird')).toBe(i === 4);
    h.finish(passed);
    expect(h.host.getSnapshot().context.scene).toBe(i === 4 ? 'result' : 'play');
    if (i === 1) expect(h.send('SELECT_BALL', { ballTypeId: extra }).reason).toBe('OUT_OF_STOCK');
  }
  expect(h.host.getSnapshot().result).toMatchObject({ passed: true, target });
  expect(soloResult(passed.slice(0, 2), levels[index]).passed).toBe(false);
  h.host.retry(); expect(h.host.getSnapshot().inventories.A).toEqual(inventory);
  expect(h.host.getSnapshot().shotsTaken).toBe(0);
  expect(initialInventories('duel', index).A).toEqual(defaults.inventory); expect(totalShots('duel', index)).toBe(8);
});
