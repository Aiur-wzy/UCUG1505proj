import { expect, it } from 'vitest';
import defaults from '../../src/shared/defaults.json';
import { levels } from '../../src/game/config/levels';
import { levelFor, rinkFor } from '../../src/game/config/rink';
import { scoreDuel, duelResult } from '../../src/game/core/duelMode';
import { findLaunchOrigin, isOutOfPlay, predictPath } from '../../src/game/physics/shotMath';
import { reflectWalls } from '../../src/game/physics/walls';
import { initialBalls, totalShots } from '../../src/game/core/modeRules';
import type { BallSnapshot } from '../../src/game/core/gameState';
import { harness } from '../input/helpers';

const bird = (x: number, y: number, ownerId: 'A' | 'B' = 'A'): BallSnapshot => ({ id: `${ownerId}-${x}-${y}`, typeId: 'normal', x, y, radius: 18, ownerId, inPlay: true });

it.each([0, 1, 2, 3, 4])('scales every part of duel map %s by 1.3 while leaving birds and solo geometry unchanged', index => {
  const solo = levels[index], before = structuredClone(solo), duel = levelFor('duel', index);
  expect(rinkFor('duel')).toMatchObject({ width: 624, height: 936, launch: { x: 312, y: 884 } });
  expect(initialBalls('duel', index)).toEqual([]); expect(duel.initialBalls).toEqual([]); expect(totalShots('duel', index)).toBe(8);
  for (const [n, zone] of duel.scoringZones!.entries()) {
    expect(zone.points).toBe(solo.scoringZones![n].points);
    expect(zone.vertices).toEqual(solo.scoringZones![n].vertices.map(p => ({ x: p.x * 1.3, y: p.y * 1.3 })));
  }
  for (const [n, obstacle] of duel.obstacles.entries()) {
    expect(obstacle.vertices).toEqual(solo.obstacles[n].vertices.map(p => ({ x: p.x * 1.3, y: p.y * 1.3 })));
    expect(obstacle.parts).toEqual(solo.obstacles[n].parts?.map(part => part.map(p => ({ x: p.x * 1.3, y: p.y * 1.3 }))));
  }
  expect(defaults.world.ballRadius).toBe(18); expect(solo).toEqual(before); expect(rinkFor('solo').width).toBe(480);
});

it('sums both teams independently using highest center-point regions and excludes obstacles and out birds', () => {
  const balls = [bird(90 * 1.3, 230 * 1.3), bird(240 * 1.3, 230 * 1.3), bird(390 * 1.3, 230 * 1.3, 'B'), bird(80 * 1.3, 450 * 1.3, 'B'), bird(240 * 1.3, 400 * 1.3, 'B'), { ...bird(90 * 1.3, 230 * 1.3, 'B'), inPlay: false }];
  expect(scoreDuel(balls, 4)).toEqual({ A: 6, B: 5 });
  expect(duelResult(balls, 4)).toMatchObject({ winner: 'A', score: { A: 6, B: 5 } });
  expect(scoreDuel([bird(40 * 1.3, 230 * 1.3), bird(40 * 1.3 - .01, 230 * 1.3, 'B')], 4)).toEqual({ A: 4, B: 2 });
  expect(duelResult([bird(117, 299), bird(507, 299, 'B')], 4).winner).toBeNull();
});

it('resets map selection atomically, rejects stale shots and prevents switching during flight', () => {
  const h = harness(); h.host.start('duel', 1); h.toPhase('armed');
  const oldFire = h.host.command('FIRE', {});
  expect(h.host.selectMap(4)).toBe(true);
  expect(h.host.getSnapshot()).toMatchObject({ levelIndex: 4, shotsTaken: 0, balls: [], origin: { x: 312, y: 884 } });
  expect(h.obstacles()).toEqual(levelFor('duel', 4).obstacles); expect(h.rink()).toEqual(rinkFor('duel'));
  expect(h.host.submit(oldFire).reason).toBe('SESSION_MISMATCH');
  h.toPhase('resolving'); expect(h.host.selectMap(0)).toBe(false); expect(h.host.getSnapshot().levelIndex).toBe(4);
  h.finish(); expect(h.host.selectMap(0)).toBe(true); expect(h.seeded()).toEqual([]);
  h.host.start('solo', 4); expect(h.host.selectMap(0)).toBe(false); expect(h.rink().width).toBe(480); expect(h.seeded()[0].y).toBe(516);
});

it('uses scaled launch slots, wall positions and open-bottom limits while retaining bird radius', () => {
  const rink = rinkFor('duel');
  expect(findLaunchOrigin([], rink)).toEqual(rink.launch);
  expect(findLaunchOrigin([bird(312, 884)], rink)?.x).toBe(defaults.world.launchCandidatesX[1] * 1.3);
  expect(isOutOfPlay(bird(312, 800), rink)).toBe(false);
  expect(isOutOfPlay(bird(312, 955), rink)).toBe(true);
  const walls = { left: .85, right: .85, top: .85 };
  expect(reflectWalls({ minX: 470, maxX: 506, minY: 750 }, { x: 2, y: 0 }, walls, rink).hits).toEqual([]);
  expect(reflectWalls({ minX: 589, maxX: 625, minY: 750 }, { x: 2, y: 0 }, walls, rink).velocity.x).toBe(-1.7);
  const path = predictPath(rink.launch, { aimDeg: 90, power01: 1 }, [], levelFor('duel', 0).obstacles, rink);
  expect(path.bounces[0].x).toBeCloseTo(624 - 18);
  expect(path.points.every(p => p.x >= 18 - 1e-7 && p.x <= 606 + 1e-7)).toBe(true);
});
