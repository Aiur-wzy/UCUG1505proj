import { expect, it } from 'vitest';
import { harness } from '../input/helpers';
import defaults from '../../src/shared/defaults.json';
import { levels } from '../../src/game/config/levels';
import { scoreSolo } from '../../src/game/core/soloMode';
import type { BallSnapshot } from '../../src/game/core/gameState';
import { ballDefinitions, freshInventory } from '../../src/game/config/ballDefinitions';
import { totalShots } from '../../src/game/core/modeRules';

const { x: cx, y: cy } = defaults.world.house;
const legacyLevel = { ...levels[1], scoringZones: undefined, obstacles: [], zoneHalfSizes: [145, 90, 40], zonePoints: [1, 2, 3] };
const [outer, middle, inner] = legacyLevel.zoneHalfSizes;
const bird = (dx: number, dy = 0, inPlay = true): BallSnapshot => ({ id: `${dx}-${dy}`, ownerId: 'A', typeId: 'normal', radius: 18, x: cx + dx, y: cy + dy, inPlay });
function fullMatch(h: ReturnType<typeof harness>, balls: BallSnapshot[] = []) {
  const turns = totalShots(h.host.getSnapshot().mode, h.host.getSnapshot().levelIndex);
  for (let i = 0; i < turns; i++) {
    const type = h.host.getContext().ballOptions.find(option => option.remaining > 0)!.id;
    expect(h.send('SELECT_BALL', { ballTypeId: type }).accepted).toBe(true);
    h.send('ARM_SHOT', {}); h.send('FIRE', {});
    expect(h.host.getSnapshot().result).toBeNull();
    h.finish(balls);
  }
}
it('uses the highest square solo zone once per in-play ball, at exact boundaries', () => {
  expect(scoreSolo([bird(0), bird(inner), bird(middle), bird(outer), bird(outer + 1), bird(0, 0, false)], legacyLevel)).toBe(9);
});
it('plays all five levels with passing results and rejects advancement after the last', () => {
  const h = harness();
  for (let index = 0; index < 5; index++) {
    expect(h.host.getSnapshot().levelIndex).toBe(index);
    const center = index === 1 ? { x: 240, y: 103 } : index === 4 ? { x: 90, y: 230 } : index === 2 ? { x: 360, y: 160 } : index === 3 ? { x: 240, y: 240 } : { x: cx, y: cy };
    fullMatch(h, Array.from({ length: totalShots('solo', index) }, (_, i) => ({ ...bird(i), x: center.x + (i - 2) * 20, y: center.y })));
    expect(h.host.getSnapshot().result).toMatchObject({ passed: true, target: levels[index].target });
    expect(h.host.nextLevel()).toBe(index < 4);
  }
});
it('fails an empty solo layout and resets inventory/session on retry', () => {
  const h = harness(); const session = h.host.getContext().sessionId; fullMatch(h);
  expect(h.host.getSnapshot().result?.passed).toBe(false); expect(h.host.nextLevel()).toBe(false);
  h.host.retry(); expect(h.host.getContext().sessionId).not.toBe(session);
  expect(h.host.getSnapshot().inventories.A).toEqual({ normal: 1, repel: 1, attract: 1, sticky: 1 });
});
it('plays three eight-throw duels, alternates owners and switches the rematch starter', () => {
  const h = harness(); h.host.start('duel');
  for (let match = 0; match < 3; match++) {
    fullMatch(h, [bird(0)]);
    const order = match % 2 === 0 ? ['A', 'B'] : ['B', 'A'];
    expect(h.shots.map(shot => shot.ownerId)).toEqual(Array.from({ length: 8 }, (_, i) => order[i % 2]));
    const empty = { normal: 0, repel: 0, attract: 0, sticky: 0 };
    expect(h.host.getSnapshot().inventories).toEqual({ A: empty, B: empty });
    expect(h.host.getSnapshot().result?.score).toEqual({ A: 4, B: 0 });
    h.host.retry();
  }
  h.host.menu(); h.host.start('duel'); expect(h.host.getContext().activePlayerId).toBe('A');
});
it('cancels without spending inventory and denies unavailable ball types', () => {
  const h = harness(); h.toPhase('armed'); h.send('CANCEL_SHOT', {}); h.send('CANCEL_SHOT', {});
  expect(h.host.getSnapshot().inventories.A.normal).toBe(1);
  h.toPhase('resolving'); h.finish();
  expect(h.send('SELECT_BALL', { ballTypeId: 'normal' }).reason).toBe('OUT_OF_STOCK');
  expect(h.send('SELECT_BALL', { ballTypeId: 'repel' }).accepted).toBe(true);
});
it('includes all four distinct types exactly once for each player', () => {
  const h = harness(); h.host.start('duel'); fullMatch(h);
  for (const player of ['A', 'B']) expect(h.shots.filter(shot => shot.ownerId === player).map(shot => shot.typeId).sort()).toEqual(ballDefinitions.map(ball => ball.id).sort());
  expect(Object.values(freshInventory()).reduce((sum, value) => sum + value, 0)).toBe(4);
});
it('counts square corners, but not centres just outside a side', () => {
  expect(scoreSolo([bird(inner, inner)], legacyLevel)).toBe(3);
  expect(scoreSolo([bird(middle, middle)], legacyLevel)).toBe(2);
  expect(scoreSolo([bird(outer, outer)], legacyLevel)).toBe(1);
  expect(scoreSolo([bird(outer + 0.01)], legacyLevel)).toBe(0);
});
