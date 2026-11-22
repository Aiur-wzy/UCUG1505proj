import { expect, it } from 'vitest';
import { levels } from '../../src/game/config/levels';
import { initialBalls, totalShots } from '../../src/game/core/modeRules';
import { pointInPolygon, polygonCentroid } from '../../src/game/core/geometry';
import { scoreSolo } from '../../src/game/core/soloMode';
import { obstacleContact, sweepObstacles } from '../../src/game/physics/obstacles';
import type { BallSnapshot, Point } from '../../src/game/core/gameState';
import { harness } from '../input/helpers';

const area = (vs: Point[]) => Math.abs(vs.reduce((sum, a, i) => { const b = vs[(i + 1) % vs.length]; return sum + a.x * b.y - a.y * b.x; }, 0)) / 2;
const bounds = (vs: Point[]) => ({ left: Math.min(...vs.map(p => p.x)), right: Math.max(...vs.map(p => p.x)), top: Math.min(...vs.map(p => p.y)), bottom: Math.max(...vs.map(p => p.y)) });
const bird = (x: number, y: number): BallSnapshot => ({ x, y, radius: 18, id: 'fixture', ownerId: 'A', typeId: 'normal', inPlay: true });

it('matches the Level 2 square sizes, separated top edges and centered four-triangle obstacle', () => {
  const level = levels[1], boxes = level.scoringZones!.map(z => bounds(z.vertices));
  expect(boxes.map(b => [b.right - b.left, b.bottom - b.top])).toEqual([[480, 480], [320, 320], [110, 110]]);
  for (const box of boxes) expect((box.left + box.right) / 2).toBe(240);
  expect(boxes.map(b => b.top)).toEqual([0, 40, 48]);
  expect(level.obstacles.map(o => area(o.vertices))).toEqual([1600, 3200, 1600]);
  for (const obstacle of level.obstacles) {
    const b = bounds(obstacle.vertices);
    expect(b.bottom - b.top).toBe(80);
    expect((b.top + b.bottom) / 2).toBe((boxes[1].bottom + boxes[2].bottom) / 2);
  }
  expect(level.obstacles[0].vertices.map(p => ({ x: 480 - p.x, y: p.y })).sort((a, b) => a.y - b.y)).toEqual([...level.obstacles[2].vertices].sort((a, b) => a.y - b.y));
  expect(level.initialBalls[0]).toEqual({ typeId: 'normal', x: 240, y: (boxes[0].bottom + boxes[1].bottom) / 2 });
});

it('insets the actual Level 5 scoring region and keeps two separate 100-square high zones', () => {
  const level = levels[4], boxes = level.scoringZones!.map(z => bounds(z.vertices));
  expect(level.scoringZones!.map(z => z.points)).toEqual([1, 2, 4, 4]);
  expect(boxes[1]).toEqual({ left: 20, right: 460, top: 80, bottom: 320 });
  for (const box of boxes.slice(2)) {
    expect(box.right - box.left).toBe(100); expect(box.bottom - box.top).toBe(100);
    expect(box.left).toBeGreaterThan(boxes[1].left); expect(box.right).toBeLessThan(boxes[1].right);
    expect(box.top).toBeGreaterThan(boxes[1].top); expect(box.bottom).toBeLessThan(boxes[1].bottom);
  }
  expect(boxes[2].left).toBe(480 - boxes[3].right);
});

it('joins the Level 5 diamonds and triangle into exact exterior outlines with no filled notches', () => {
  const [left, right, lower] = levels[4].obstacles;
  expect(right.vertices).toEqual(left.vertices.map(p => ({ x: 480 - p.x, y: p.y })));
  for (const [obstacle, count, expectedArea] of [[left, 3, 9600], [right, 3, 9600], [lower, 6, 17600]] as const) {
    expect(obstacle.parts).toHaveLength(count);
    expect(area(obstacle.vertices)).toBe(expectedArea);
    expect(obstacle.parts!.reduce((sum, part) => sum + area(part), 0)).toBe(expectedArea);
    // Compare the union against every convex piece throughout the bounding box.
    const box = bounds(obstacle.vertices);
    for (let x = box.left + 3; x < box.right; x += 7) for (let y = box.top + 3; y < box.bottom; y += 7) {
      expect(pointInPolygon({ x, y }, obstacle.vertices)).toBe(obstacle.parts!.some(part => pointInPolygon({ x, y }, part)));
    }
    for (const part of obstacle.parts!) {
      expect(area(part)).toBe(part.length === 3 ? 1600 : 3200);
      const center = polygonCentroid(part);
      expect(pointInPolygon(center, part)).toBe(true);
      expect(polygonCentroid([...part].reverse())).toEqual(center);
      if (part.length === 4) expect(Math.hypot(part[0].x - part[2].x, part[0].y - part[2].y)).toBe(80);
    }
  }
  const box = bounds(levels[4].scoringZones![1].vertices);
  expect(left.parts![0].filter(p => p.y === box.top)).toHaveLength(2);
  expect(left.parts![1].filter(p => p.x === box.left || p.y === box.top)).toHaveLength(2);
  expect(obstacleContact({ x: 100, y: 150 }, 18, left)).toBeNull();
  expect(sweepObstacles({ x: 240, y: 300 }, { x: 0, y: 40 }, 18, [lower])).toBeNull();
  const hit = sweepObstacles({ x: 240, y: 330 }, { x: 0, y: 20 }, 18, [lower])!;
  expect(hit.t).toBeCloseTo(.6); expect(hit.normal).toEqual({ x: 0, y: -1 });
  // An internal seam is not a collision edge, even for a center inside the solid.
  expect(obstacleContact({ x: 240, y: 400 }, 18, lower)!.depth).toBeGreaterThan(50);
});

it.each([
  [1, 240, 39.99, 1], [1, 240, 40, 2], [1, 240, 47.99, 2], [1, 240, 48, 4],
  [1, 185, 103, 4], [1, 184.99, 103, 2], [1, 240, 259, 0], [1, 240, 420, 1],
  [4, 19.99, 220, 1], [4, 20, 220, 2], [4, 460, 220, 2], [4, 460.01, 220, 1],
  [4, 90, 230, 4], [4, 390, 230, 4], [4, 240, 230, 2], [4, 100, 80, 0],
  [4, 240, 498, 0], [4, 240, 342, 1], [4, 240, 198, 2],
])('Level index %s scores center (%s, %s) as %s', (index, x, y, points) => {
  expect(scoreSolo([bird(x, y)], levels[index])).toBe(points);
  expect(scoreSolo([{ ...bird(x, y), radius: 30 }], levels[index])).toBe(points);
});

it('moves the lowest Level 5 bird down half a body and preserves the other tangencies', () => {
  const balls = initialBalls('solo', 4), lower = levels[4].obstacles[2];
  expect(balls.map(b => [b.x, b.y])).toEqual([[240, 516], [240, 342], [240, 198]]);
  expect(balls[0].y - balls[0].radius).toBe(498);
  expect(balls[1].y + balls[1].radius).toBe(360);
  expect(balls[2].y - balls[2].radius).toBe(180);
  expect(obstacleContact(balls[0], 18, lower)).toBeNull();
  expect(obstacleContact(balls[1], 18, lower)?.depth).toBe(0);
  for (const ball of balls) for (const obstacle of levels[4].obstacles) expect(obstacleContact(ball, 18, obstacle)?.depth ?? 0).toBe(0);
});

it.each([[1, 11, 1], [4, 14, 3]])('Level index %s starts at %s target and %s initial points, with four throws and clean retries', (index, target, initialScore) => {
  const h = harness(); h.host.start('solo', index);
  expect(totalShots('solo', index)).toBe(4); expect(levels[index].target).toBe(target);
  expect(scoreSolo(h.seeded(), levels[index])).toBe(initialScore);
  expect(h.host.getSnapshot().shotsTaken).toBe(0);
  expect(h.host.getSnapshot().inventories.A).toEqual({ normal: 1, repel: 1, attract: 1, sticky: 1 });
  const high = index === 1 ? { x: 240, y: 103 } : { x: 90, y: 230 };
  for (const [i, type] of ['normal', 'repel', 'attract', 'sticky'].entries()) {
    h.send('SELECT_BALL', { ballTypeId: type }); h.send('ARM_SHOT', {}); h.send('FIRE', {});
    h.finish(Array.from({ length: 4 }, (_, n) => ({ ...bird(high.x + (n % 2 ? 18 : -18), high.y + (n < 2 ? -18 : 18)), id: `bird-${n}` })));
    expect(h.host.getSnapshot().context.scene).toBe(i === 3 ? 'result' : 'play');
  }
  expect(h.host.getSnapshot().result).toMatchObject({ passed: true, target });
  h.host.retry(); expect(h.seeded()).toEqual(initialBalls('solo', index));
  h.host.start('duel'); expect(h.seeded()).toEqual([]);
});
