import { describe, expect, it } from 'vitest';
import { SyntheticScene } from '../../src/motion/dev/synthetic';
import { PairTracker } from '../../src/motion/tracking';
import { PairSmoother } from '../../src/motion/smoothing';
import { makeProfile } from '../../src/motion/calibration';
import { colorConfig } from '../../src/motion/colors';
import { mapPair, pairAimDeg } from '../../src/motion/mapping';
import { launchVelocity } from '../../src/game/physics/shotMath';
import type { GloveMode, Point } from '../../src/motion/types';
import { blob, pair } from './helpers';

const source = new SyntheticScene({} as HTMLCanvasElement);
it('dragging keeps each colored endpoint at the pointer even after passing the other hand', () => {
  const scene = new SyntheticScene({} as HTMLCanvasElement);
  scene.draw = () => {};
  const anchor = scene.positions().anchor;
  for (const point of [{ x: 200, y: 90 }, { x: 110, y: 210 }]) {
    scene.move('guide', point);
    const moved = scene.positions();
    expect(moved.anchor.x).toBeCloseTo(anchor.x); expect(moved.anchor.y).toBeCloseTo(anchor.y);
    expect(moved.guide.x).toBeCloseTo(point.x); expect(moved.guide.y).toBeCloseTo(point.y);
    const velocity = launchVelocity({ aimDeg: pairAimDeg(moved), power01: .5 });
    expect((point.x - anchor.x) * velocity.y - (point.y - anchor.y) * velocity.x).toBeCloseTo(0);
  }
});
function frame(angle: number, mode: GloveMode) {
  Object.assign(source.settings, { angle, distance: 120 });
  const positions = source.positions();
  const raw = (p: Point) => blob(320 - p.x, p.y);
  return { positions, candidates: mode === 'green-green'
    ? { anchor: [raw(positions.guide), raw(positions.anchor)], guide: [] }
    : { anchor: [raw(positions.anchor)], guide: [raw(positions.guide)] } };
}

describe.each<GloveMode>(['red-green', 'green-green'])('%s direct glove axis', mode => {
  it.each([-75, -45, -15, 0, 15, 45, 75])('keeps pixels, tracked axis and actual launch parallel at %s degrees', angle => {
    const { positions, candidates } = frame(angle, mode);
    const result = new PairTracker().update(candidates, mode, 320, 0);
    expect(result.valid).toBe(true); if (!result.valid) return;
    // Even a tilted recorded neutral pose must not rotate the actual hand axis.
    const profile = makeProfile('A', 1, mode, colorConfig(mode), 37, .15, .65, 1);
    const shot = mapPair(result.pair, profile, 0);
    expect(shot.aimDeg).toBeCloseTo(angle);
    expect(mapPair({ anchor: result.pair.guide, guide: result.pair.anchor }, profile, 0).aimDeg).toBeCloseTo(angle);
    const velocity = launchVelocity(shot);
    const dx = positions.guide.x - positions.anchor.x, dy = positions.guide.y - positions.anchor.y;
    expect((dx * velocity.y - dy * velocity.x) / Math.hypot(dx, dy) / Math.hypot(velocity.x, velocity.y)).toBeCloseTo(0);
    expect(velocity.y).toBeLessThan(0);
  });
});

it('keeps same-color endpoints stable when leaning across vertical, including smoothing', () => {
  const tracker = new PairTracker(), smoother = new PairSmoother();
  for (const [i, angle] of [15, 10, 5, 0, -5, -10, -15].entries()) {
    const result = tracker.update(frame(angle, 'green-green').candidates, 'green-green', 320, i * 50);
    expect(result.valid).toBe(true); if (!result.valid) continue;
    expect(result.pair.anchor.y).toBeGreaterThan(result.pair.guide.y);
    expect(pairAimDeg(result.pair)).toBeCloseTo(angle);
    const smoothed = smoother.update(result.pair, i * 50);
    expect(Math.abs(pairAimDeg(smoothed))).toBeLessThanOrEqual(15.01);
    expect(Math.hypot(smoothed.guide.x - smoothed.anchor.x, smoothed.guide.y - smoothed.anchor.y)).toBeGreaterThan(.35);
  }
});

it('uses an explicit user inversion only, while preserving power and host limits', () => {
  const profile = makeProfile('A', 1, 'red-green', colorConfig('red-green'), 30, .15, .65, 1);
  const shot = mapPair(pair(.5, 30), profile, 0);
  expect(shot.aimDeg).toBeCloseTo(60);
  expect(mapPair(pair(.5, 30), { ...profile, sign: -1 }, 0).aimDeg).toBeCloseTo(-60);
  expect(mapPair(pair(.5, 30), { ...profile, sign: -1 }, 0).power01).toBe(shot.power01);
  expect(mapPair(pair(.5, 30), profile, 0, { aimMinDeg: -40, aimMaxDeg: 40 }).aimDeg).toBe(40);
});
