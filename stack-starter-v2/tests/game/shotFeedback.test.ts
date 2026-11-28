import { expect, it } from 'vitest';
import { harness } from '../input/helpers';
import { settledFeedback, feedbackMarkup } from '../../src/game/ui/shotFeedback';
import type { BallSnapshot } from '../../src/game/core/gameState';
const bird = (id: string, x = 240, y = 100, ownerId: 'A' | 'B' = 'A'): BallSnapshot => ({ id, x, y, ownerId, typeId: 'normal', radius: 18, inPlay: true });
it('reports net gains, losses and zero across existing birds, only after settling', () => {
  const h = harness(); h.toPhase('resolving');
  let before = h.host.getSnapshot();
  expect(settledFeedback(before, before)).toBeNull();
  h.finish([bird('one')]);
  let recap = settledFeedback(before, h.host.getSnapshot())!;
  expect(recap.before.A).toBe(0); expect(recap.after.A).toBe(4); expect(feedbackMarkup(recap)).toContain('+4');
  h.send('SELECT_BALL', { ballTypeId: 'repel' }); h.send('ARM_SHOT', {}); h.send('FIRE', {});
  before = h.host.getSnapshot(); h.finish([bird('one', 240, 600)]);
  recap = settledFeedback(before, h.host.getSnapshot())!;
  expect(recap.after.A - recap.before.A).toBe(-4); expect(feedbackMarkup(recap)).toContain('−4');
  h.send('SELECT_BALL', { ballTypeId: 'attract' }); h.send('ARM_SHOT', {}); h.send('FIRE', {});
  before = h.host.getSnapshot(); h.finish([]);
  expect(feedbackMarkup(settledFeedback(before, h.host.getSnapshot())!)).toContain('No score change');
  expect(settledFeedback(h.host.getSnapshot(), h.host.getSnapshot())).toBeNull();
});
it('shows the last throw and rejects a stale or cancelled round', () => {
  const h = harness();
  for (const type of ['normal','repel','attract','sticky']) {
    h.send('SELECT_BALL', { ballTypeId: type }); h.send('ARM_SHOT', {}); h.send('FIRE', {});
    const before = h.host.getSnapshot(); h.finish([bird('one')]);
    const after = h.host.getSnapshot();
    expect(settledFeedback(before, after)?.shot).toBe(after.shotsTaken);
    if (type === 'sticky') expect(after.context.scene).toBe('result');
    const stale = structuredClone(after); stale.context.sessionId = 'old';
    expect(settledFeedback(before, stale)).toBeNull();
  }
});
it('keeps both duel deltas and attributes the throw to its shooter before the turn switches', () => {
  const h = harness(); h.host.start('duel',0);
  h.toPhase('resolving'); const before = h.host.getSnapshot();
  h.finish([bird('a',312,130,'A'),bird('b',312,500,'B')]);
  const recap = settledFeedback(before,h.host.getSnapshot())!;
  expect(recap.player).toBe('A'); expect(h.host.getContext().activePlayerId).toBe('B');
  expect(recap.after).toEqual({ A: 4, B: 1 }); expect(feedbackMarkup(recap)).toContain('B: 0 → 1 (+1)');
});
