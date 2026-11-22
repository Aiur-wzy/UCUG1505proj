import { expect, it } from 'vitest';
import { harness } from '../input/helpers';
import { levels } from '../../src/game/config/levels';
import { initialBalls } from '../../src/game/core/modeRules';

it('switches an armed solo round to any level, replacing its inventory, seeds and obstacles and rejecting old input', () => {
  const h = harness('motion'); h.toPhase('armed');
  const oldFire = h.host.command('FIRE', {}), previousSession = h.host.getContext().sessionId;
  expect(h.host.selectLevel(3)).toBe(true);
  expect(h.host.getSnapshot()).toMatchObject({ levelIndex: 3, shotsTaken: 0, paused: false, result: null, currentShotId: null, inventories: { A: levels[3].inventory },
    context: { scene: 'play', phase: 'select', previewSource: 'motion', selectedBallId: null, lockedShot: null, previewShot: null } });
  expect(h.host.getContext().sessionId).not.toBe(previousSession);
  expect(h.seeded()).toEqual(initialBalls('solo', 3)); expect(h.obstacles()).toEqual(levels[3].obstacles);
  expect(h.host.submit(oldFire).reason).toBe('SESSION_MISMATCH');
  expect(h.host.selectLevel(1)).toBe(true); expect(h.seeded()).toEqual(initialBalls('solo', 1));
  expect(h.host.selectLevel(0)).toBe(true); expect(h.seeded()).toEqual([]);
});

it('leaves the current round intact for the current level, invalid levels, flight, calibration and duel', () => {
  const h = harness();
  const before = h.host.getSnapshot();
  for (const index of [0, -1, 5, .5, NaN]) expect(h.host.selectLevel(index)).toBe(false);
  expect(h.host.getSnapshot()).toEqual(before);
  h.toPhase('resolving'); expect(h.host.selectLevel(4)).toBe(false);
  h.finish(); h.host.setCalibrating(true); expect(h.host.selectLevel(4)).toBe(false);
  h.host.start('duel'); expect(h.host.selectLevel(4)).toBe(false);
});

it('allows a fresh level from paused play or a result without requiring a campaign pass', () => {
  const h = harness(); h.host.setPaused(true);
  expect(h.host.selectLevel(4)).toBe(true); expect(h.isPaused()).toBe(false);
  for (const type of ['normal', 'repel', 'attract', 'sticky']) {
    h.send('SELECT_BALL', { ballTypeId: type }); h.send('ARM_SHOT', {}); h.send('FIRE', {}); h.finish([]);
  }
  expect(h.host.getSnapshot().result?.passed).toBe(false);
  expect(h.host.selectLevel(2)).toBe(true); expect(h.host.getSnapshot().result).toBeNull();
  expect(h.host.getSnapshot().inventories.A.normal).toBe(2);
});
