import { expect, it } from 'vitest';
import defaults from '../../src/shared/defaults.json';
import { levelFor } from '../../src/game/config/rink';
import { levels } from '../../src/game/config/levels';
import { scoreSolo, soloResult } from '../../src/game/core/soloMode';
import { pointInPolygon, dot } from '../../src/game/core/geometry';
import type { BallSnapshot } from '../../src/game/core/gameState';
import { obstacleContact, reflectObstacle, sweepObstacles } from '../../src/game/physics/obstacles';
import { predictPath } from '../../src/game/physics/shotMath';
import { harness } from '../input/helpers';

const level = levels[0], scale = 24 / 35;
const bird = (x: number, y: number, inPlay = true): BallSnapshot => ({ x: x * scale, y: y * scale, radius: 18, id: `${x}-${y}`, inPlay, typeId: 'normal', ownerId: 'A' });
it('uniformly scales the 700 by 1050 sketch, two 200-leg triangles and the 200-square bullseye', () => {
  const [left, right] = level.obstacles, [, middle, high] = level.scoringZones!;
  expect(left.vertices).toEqual([{ x: 0, y: 400 * scale }, { x: 200 * scale, y: 600 * scale }, { x: 0, y: 600 * scale }]);
  expect(right.vertices[2].x - left.vertices[1].x).toBeCloseTo(300 * scale);
  expect(720 - left.vertices[1].y).toBeCloseTo(450 * scale);
  expect(middle.vertices).toEqual([{ x: 200 * scale, y: 20 }, { x: 500 * scale, y: 20 }, { x: 500 * scale, y: 400 * scale }, { x: 200 * scale, y: 400 * scale }]);
  expect(high.vertices[0].y).toBe(36);
  expect(high.vertices[1].x - high.vertices[0].x).toBeCloseTo(200 * scale);
  expect(high.vertices[2].y - high.vertices[1].y).toBeCloseTo(200 * scale);
});
it.each([
  [100, 200, 1], [350, 500, 1], [350, 600, 1], [350, 600.001, 0],
  [200, 300, 2], [500, 400, 2], [199.999, 300, 1], [350, 400.001, 1],
  [250, 52.5, 4], [450, 252.5, 4], [350, 100, 4], [249.999, 100, 2], [350, 252.501, 2],
  [50, 550, 0], [650, 550, 0], [350, 900, 0],
])('scores the center at sketch (%s, %s) as %s, never adding nested regions', (x, y, points) => {
  const ball = bird(x, y);
  expect(scoreSolo([ball], level)).toBe(points);
  expect(scoreSolo([{ ...ball, radius: 100 }], level)).toBe(points);
  expect(scoreSolo([bird(x, y, false)], level)).toBe(0);
});
it('passes at six, including a four-point and a two-point bird, and fails at five', () => {
  expect(soloResult([bird(350, 100), bird(350, 300)], level)).toMatchObject({ passed: true, target: 6, score: { A: 6 } });
  expect(soloResult([bird(350, 100), bird(100, 200)], level)).toMatchObject({ passed: false, score: { A: 5 } });
});
it('reconfigures obstacles on start/retry/advance and scales them for duel and clears them for menu and disposal', () => {
  const h = harness(); expect(h.obstacles()).toEqual(level.obstacles);
  h.host.retry(); expect(h.obstacles()).toEqual(level.obstacles);
  for (const ballTypeId of ['normal', 'repel', 'attract', 'sticky']) {
    h.send('SELECT_BALL', { ballTypeId }); h.send('ARM_SHOT', {}); h.send('FIRE', {});
    h.finish([bird(350, 100), bird(350, 300)]);
  }
  expect(h.host.nextLevel()).toBe(true); expect(h.obstacles()).toEqual(levels[1].obstacles);
  h.host.start('solo'); h.host.start('duel'); expect(h.obstacles()).toEqual(levelFor('duel', 0).obstacles);
  h.host.start('solo'); h.host.menu(); expect(h.obstacles()).toEqual([]);
  h.host.start('solo'); h.host.destroy(); expect(h.obstacles()).toEqual([]);
});
it.each([0.02, 3, 26.25])('reflects slope-normal speed %s with the wall coefficient and unchanged tangent', speed => {
  const n = { x: Math.SQRT1_2, y: -Math.SQRT1_2 }, t = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
  const incoming = { x: -speed * n.x + 2 * t.x, y: -speed * n.y + 2 * t.y };
  const outgoing = reflectObstacle(incoming, n);
  expect(dot(outgoing, n)).toBeCloseTo(speed * 0.85);
  expect(dot(outgoing, t)).toBeCloseTo(2);
  expect(reflectObstacle(outgoing, n)).toEqual(outgoing);
});
it('sweeps both sloped faces, both bases and rounded inner tips', () => {
  for (let index = 0; index < 2; index++) {
    const obstacle = level.obstacles[index], sign = index === 0 ? 1 : -1;
    const slope = { x: (index === 0 ? 100 : 600) * scale, y: 500 * scale };
    const n = { x: sign * Math.SQRT1_2, y: -Math.SQRT1_2 };
    const hit = sweepObstacles({ x: slope.x + n.x * 23, y: slope.y + n.y * 23 }, { x: -n.x * 10, y: -n.y * 10 }, 18, [obstacle])!;
    expect(hit.t).toBeCloseTo(0.5); expect(hit.normal.x).toBeCloseTo(n.x); expect(hit.normal.y).toBeCloseTo(n.y);
    const base = sweepObstacles({ x: slope.x, y: 600 * scale + 23 }, { x: 0, y: -10 }, 18, [obstacle])!;
    expect(base.t).toBeCloseTo(0.5); expect(base.normal).toEqual({ x: 0, y: 1 });
    const tipX = (index === 0 ? 200 : 500) * scale;
    const tip = sweepObstacles({ x: tipX + sign * 30, y: 600 * scale }, { x: -sign * 26.25, y: 0 }, 18, [obstacle])!;
    expect(tip.t).toBeCloseTo(12 / 26.25); expect(tip.normal.x).toBeCloseTo(sign); expect(tip.normal.y).toBeCloseTo(0);
  }
});
it('catches a fast crossing and grazing corner even when both endpoints are outside', () => {
  const square = { id: 'fixture', vertices: [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }, { x: 100, y: 200 }] };
  expect(sweepObstacles({ x: 50, y: 150 }, { x: 250, y: 0 }, 18, [square])?.t).toBeCloseTo(32 / 250);
  expect(sweepObstacles({ x: 75, y: 83 }, { x: 50, y: 0 }, 18, [square])).not.toBeNull();
  expect(sweepObstacles({ x: 75, y: 81 }, { x: 50, y: 0 }, 18, [square])).toBeNull();
  const contact = obstacleContact({ x: 105, y: 150 }, 18, square)!;
  expect(contact.depth).toBe(23); expect(contact.normal.x).toBe(-1);
  expect(pointInPolygon({ x: 100, y: 150 }, [...square.vertices].reverse())).toBe(true);
});
it('includes triangle rebounds in debug predictions and leaves the central route clear', () => {
  const origin = defaults.world.launch;
  const clear = predictPath(origin, { aimDeg: 0, power01: 0.22 }, [], level.obstacles);
  expect(clear.bounces).toHaveLength(0); expect(scoreSolo([{ ...bird(0, 0), ...clear.end }], level)).toBe(4);
  const bank = predictPath(origin, { aimDeg: -30, power01: 0.3 }, [], level.obstacles);
  expect(bank.bounces.length).toBeGreaterThan(0);
  expect(bank.bounces[0].y).toBeGreaterThan(400);
});
