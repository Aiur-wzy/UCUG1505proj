import { expect, it } from 'vitest';
import type Phaser from 'phaser';
import defaults from '../../src/shared/defaults.json';
import { drawShotPreview } from '../../src/game/ui/shotPreview';
import type { GameState } from '../../src/game/core/gameState';
import { harness } from '../input/helpers';

function draw(state: GameState) {
  const lines: number[][] = [];
  const graphics = {
    lineStyle() { return this; }, strokeCircle() { return this; },
    lineBetween(...points: number[]) { lines.push(points); return this; },
  };
  drawShotPreview(graphics as unknown as Phaser.GameObjects.Graphics, state);
  return lines.slice(2); // The first two lines are the fixed launch-position ticks.
}
const length = (line: number[]) => Math.hypot(line[2] - line[0], line[3] - line[1]);

it('renders a continuously longer arrow as either input source increases power', () => {
  for (const source of ['keyboard', 'motion'] as const) {
    const h = harness(source); h.toPhase('adjust');
    let previous = 0;
    for (const power01 of [0, .25, .5, .75, 1]) {
      h.advance(60); expect(h.send('PREVIEW_SHOT', { aimDeg: 30, power01 }, source).accepted).toBe(true);
      const arrow = draw(h.host.getSnapshot());
      expect(arrow).toHaveLength(3);
      expect(length(arrow[0])).toBeGreaterThan(previous);
      expect((arrow[0][2] - arrow[0][0]) / length(arrow[0])).toBeCloseTo(.5);
      previous = length(arrow[0]);
    }
    expect(previous).toBeGreaterThan(100);
  }
});

it('keeps direction and length frozen during a lock, and removes the arrow after launch', () => {
  const h = harness(); h.toPhase('adjust');
  const preview = draw(h.host.getSnapshot());
  h.send('ARM_SHOT', {});
  const locked = h.host.getSnapshot();
  locked.context.previewShot = { aimDeg: -80, power01: 0 };
  expect(draw(locked)).toEqual(preview);
  h.send('FIRE', {}); expect(draw(h.host.getSnapshot())).toEqual([]);
  expect(draw(harness().host.getSnapshot())).toEqual([]);
});

it('keeps the entire arrow inside the rink and distinct powers visible from edge launch positions', () => {
  const h = harness(); h.toPhase('adjust');
  const state = h.host.getSnapshot();
  for (const x of [23, defaults.world.width - 23, ...defaults.world.launchCandidatesX]) for (const aimDeg of [-90, -60, 0, 60, 90]) {
    state.origin = { x, y: defaults.world.launch.y };
    const lengths = [];
    for (const power01 of [0, .5, 1]) {
      state.context.previewShot = { aimDeg, power01 };
      const arrow = draw(state); lengths.push(length(arrow[0]));
      for (const line of arrow) for (const [px, py] of [[line[0], line[1]], [line[2], line[3]]]) {
        expect(px).toBeGreaterThanOrEqual(2); expect(px).toBeLessThanOrEqual(defaults.world.width - 2);
        expect(py).toBeGreaterThanOrEqual(2); expect(py).toBeLessThanOrEqual(defaults.world.height - 2);
      }
    }
    expect(lengths[0]).toBeLessThan(lengths[1]); expect(lengths[1]).toBeLessThan(lengths[2]);
  }
});
