import { describe, expect, it } from 'vitest';
import { PairTracker } from '../../src/motion/tracking';
import { PairSmoother } from '../../src/motion/smoothing';
import { blob, pair } from './helpers';
describe('two glove tracking', () => {
  it.each(['red-green', 'green-green'] as const)('acquires and keeps both hands amid small patches in %s', mode => {
    const tracker = new PairTracker();
    const left = blob(240), right = blob(80);
    const speck = { ...blob(238), areaPx: 90 };
    const anchor = mode === 'green-green' ? [speck, left, right] : [speck, left];
    for (const t of [0, 50]) {
      expect(tracker.update({ anchor, guide: [right] }, mode, 320, t)).toMatchObject({ valid: true });
    }
  });
  it('rejects one green hand plus a speck on startup', () => {
    const anchor = [blob(240), { ...blob(80), areaPx: 80 }];
    expect(new PairTracker().update({ anchor, guide: [] }, 'green-green', 320, 0).valid).toBe(false);
  });
  it('uses recent hand positions to recover after ambiguity, but expires that history', () => {
    const tracker = new PairTracker(), guide = [blob(80)];
    tracker.update({ anchor: [blob(240)], guide }, 'red-green', 320, 0);
    expect(tracker.update({ anchor: [blob(230), blob(250)], guide }, 'red-green', 320, 50).valid).toBe(false);
    const clearHandAndDistractor = { anchor: [blob(238), blob(20)], guide };
    expect(tracker.update(clearHandAndDistractor, 'red-green', 320, 100).valid).toBe(true);
    expect(tracker.update(clearHandAndDistractor, 'red-green', 320, 400).valid).toBe(false);
  });
  it('mirrors once and normalizes both axes by width', () => {
    const result = new PairTracker().update({ anchor: [blob(240, 80)], guide: [blob(80, 120)] }, 'red-green', 320, 0);
    expect(result).toEqual({ valid: true, reason: 'NONE', pair: { anchor: { x: .25, y: .25 }, guide: { x: .75, y: .375 } } });
  });
  it('never averages multiple plausible blobs', () => expect(new PairTracker().update({ anchor: [blob(240), blob(200)], guide: [blob(80)] }, 'red-green', 320, 0)).toMatchObject({ valid: false, reason: 'AMBIGUOUS_BLOBS' }));
  it('reacquires an unambiguous change of pose immediately, including the first frame after loss', () => {
    const tracker = new PairTracker();
    tracker.update({ anchor: [blob(240)], guide: [blob(80)] }, 'red-green', 320, 0);
    expect(tracker.update({ anchor: [blob(150)], guide: [blob(80)] }, 'red-green', 320, 50)).toMatchObject({ valid: true });
    expect(tracker.update({ anchor: [], guide: [blob(80)] }, 'red-green', 320, 100)).toMatchObject({ reason: 'COLOR_MISSING' });
    expect(tracker.update({ anchor: [blob(150)], guide: [blob(80)] }, 'red-green', 320, 150).valid).toBe(true);
  });
  it('double-green uses two distinct components, ignoring the duplicated guide mask', () => {
    const two = [blob(240), blob(80)]; const tracker = new PairTracker();
    const result = tracker.update({ anchor: two, guide: two }, 'green-green', 320, 0);
    expect(result).toMatchObject({ valid: true, pair: { anchor: { x: .25 }, guide: { x: .75 } } });
    expect(tracker.update({ anchor: [blob(160)], guide: [blob(160)] }, 'green-green', 320, 50).valid).toBe(false);
  });
  it('keeps two green gloves visible through a quarter-turn with equally likely identities', () => {
    const tracker = new PairTracker();
    tracker.update({ anchor: [blob(160, 60), blob(160, 180)], guide: [] }, 'green-green', 320, 0);
    expect(tracker.update({ anchor: [blob(100, 120), blob(220, 120)], guide: [] }, 'green-green', 320, 50).valid).toBe(true);
  });
  it('double-green accepts vertically separated hands but refuses ambiguous reacquisition', () => {
    expect(new PairTracker().update({ anchor: [blob(160, 60), blob(160, 180)], guide: [] }, 'green-green', 320, 0)).toMatchObject({ valid: true });
    expect(new PairTracker().update({ anchor: [blob(240), blob(80), blob(160)], guide: [] }, 'green-green', 320, 0).valid).toBe(false);
  });
  it('history excludes a far distractor and keeps tracking through nearby competing fragments', () => {
    const tracker = new PairTracker(); tracker.update({ anchor: [blob(240)], guide: [blob(80)] }, 'red-green', 320, 0);
    expect(tracker.update({ anchor: [blob(238), blob(10)], guide: [blob(81)] }, 'red-green', 320, 50).valid).toBe(true);
    expect(tracker.update({ anchor: [blob(235), blob(241)], guide: [blob(81)] }, 'red-green', 320, 100)).toMatchObject({ valid: true });
  });
});
describe('smoothing', () => {
  it('uses elapsed time, not sample count', () => {
    const a = new PairSmoother(), b = new PairSmoother(); a.update(pair(.2), 0); b.update(pair(.2), 0);
    const once = a.update(pair(.5), 100); b.update(pair(.5), 40); const twice = b.update(pair(.5), 100);
    expect(once.guide.x).toBeCloseTo(twice.guide.x, 10);
    a.reset(); expect(a.update(pair(.8), 150)).toEqual(pair(.8));
  });
});
