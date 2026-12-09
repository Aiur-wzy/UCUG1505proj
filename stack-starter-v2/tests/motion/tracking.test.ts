import { describe, expect, it } from 'vitest';
import { PairTracker, singleGlove, SingleGloveGate } from '../../src/motion/tracking';
import { joinGloveFragments } from '../../src/motion/fragments';
import { PairSmoother } from '../../src/motion/smoothing';
import { blob, pair } from './helpers';
describe('single glove cursor', () => {
  it('prioritizes recent pairs and requires uninterrupted evidence of one glove', () => {
    const gate = new SingleGloveGate();
    const p = { x: .65, y: .12 };
    for (let time = 50; time < 400; time += 50) expect(gate.update(p, time, 0)).toBeNull();
    expect(gate.update(p, 400, 0)).toEqual(p);
    expect(gate.update(null, 450, 450)).toBeNull();
    for (const time of [500, 550, 600]) expect(gate.update(p, time, 450)).toBeNull();
    gate.update(null, 650, 450);
    for (const time of [700, 750, 800, 850]) expect(gate.update(p, time, 450)).toBeNull();
    expect(gate.update(p, 900, 450)).toEqual(p);
  });
  it('keeps a merged pair out of selection after position history expires', () => {
    const tracker = new PairTracker();
    const merged = { anchor: [{ ...blob(160), areaPx: 1150 }], guide: [] };
    const pair = { anchor: [blob(80), blob(240)], guide: [] };
    expect(tracker.update(pair, 'green-green', 320, 0).valid).toBe(true);
    tracker.update(merged, 'green-green', 320, 600);
    expect(tracker.singleCursor(merged, 'green-green', 320, 240)).toBeNull();
    expect(tracker.update(pair, 'green-green', 320, 650).valid).toBe(true);
  });
  it('mirrors either color and ignores small green specks', () => {
    const hand = blob(240, 48);
    const expected = { x: .25, y: .2 };
    expect(singleGlove({ anchor: [], guide: [hand] }, 'red-green', 320, 240)).toEqual(expected);
    expect(singleGlove({ anchor: [hand], guide: [] }, 'red-green', 320, 240)).toEqual(expected);
    const speck = { ...blob(90), areaPx: 90 };
    expect(singleGlove({ anchor: [speck, hand], guide: [] }, 'green-green', 320, 240)).toEqual(expected);
  });
  it('clears the cursor for empty, paired or ambiguous frames', () => {
    expect(singleGlove({ anchor: [], guide: [] }, 'green-green', 320, 240)).toBeNull();
    expect(singleGlove({ anchor: [blob(60), blob(180)], guide: [] }, 'green-green', 320, 240)).toBeNull();
    expect(singleGlove({ anchor: [blob(60)], guide: [blob(180)] }, 'red-green', 320, 240)).toBeNull();
  });
});
describe('glove fragments', () => {
  const split = (cx: number) => [110, 130].map(cy => ({ ...blob(cx, cy), y: cy - 5, height: 10, areaPx: 200 }));
  it('rejoins one split glove without acquiring a false pair even after tracking two', () => {
    const tracker = new PairTracker();
    const anchor = joinGloveFragments([...split(80), ...split(210)]);
    expect(tracker.update({ anchor, guide: [] }, 'green-green', 320, 0).valid).toBe(true);
    const frame = { anchor: joinGloveFragments(split(80)), guide: [] };
    expect(tracker.update(frame, 'green-green', 320, 50).valid).toBe(false);
    expect(tracker.singleCursor(frame, 'green-green', 320, 240)).toEqual({ x: .75, y: .5 });
  });
  it('keeps nearby full gloves separate on either axis', () => {
    for (const other of [blob(108), blob(80, 158)]) {
      const anchor = joinGloveFragments([blob(80), other]);
      expect(new PairTracker().update({ anchor, guide: [] }, 'green-green', 320, 0).valid).toBe(true);
    }
  });
  it('does not pair a small glove with a detached speck', () => {
    const anchor = [{ ...blob(80), areaPx: 260 }, { ...blob(120), areaPx: 85 }];
    expect(new PairTracker().update({ anchor, guide: [] }, 'green-green', 320, 0).valid).toBe(false);
    expect(singleGlove({ anchor, guide: [] }, 'green-green', 320, 240)).toBeNull();
  });
});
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
  it('follows a turned glove below the startup cutoff only near its established position', () => {
    const tracker = new PairTracker();
    const frame = (cx: number, areaPx: number) => ({ anchor: [blob(80), { ...blob(cx), areaPx }], guide: [] });
    expect(tracker.update(frame(240, 550), 'green-green', 320, 0).valid).toBe(true);
    expect(tracker.update(frame(236, 88), 'green-green', 320, 50).valid).toBe(true);
    expect(tracker.update(frame(120, 88), 'green-green', 320, 100).valid).toBe(false);
    expect(tracker.update(frame(236, 88), 'green-green', 320, 500).valid).toBe(false);
  });
  it('acquires two distant small gloves and tolerates a smaller third patch', () => {
    const frame = (...areas: number[]) => ({ anchor: areas.map((areaPx, i) => ({ ...blob([80,240,160][i]), areaPx })), guide: [] });
    for (const f of [frame(84, 78), frame(610, 540, 245), frame(850, 185)]) {
      expect(new PairTracker().update(f, 'green-green', 320, 0).valid).toBe(true);
    }
  });
  it('rejects one green hand plus a speck on startup', () => {
    const anchor = [blob(240), { ...blob(80), areaPx: 80 }];
    expect(new PairTracker().update({ anchor, guide: [] }, 'green-green', 320, 0).valid).toBe(false);
  });
  it('keeps a measured hand through competing blobs and after history expires', () => {
    const tracker = new PairTracker(), guide = [blob(80)];
    tracker.update({ anchor: [blob(240)], guide }, 'red-green', 320, 0);
    expect(tracker.update({ anchor: [blob(230), blob(250)], guide }, 'red-green', 320, 50).valid).toBe(true);
    const clearHandAndDistractor = { anchor: [blob(238), blob(20)], guide };
    expect(tracker.update(clearHandAndDistractor, 'red-green', 320, 100).valid).toBe(true);
    expect(tracker.update(clearHandAndDistractor, 'red-green', 320, 1000)).toMatchObject({ valid: true, pair: { anchor: { x: 1 - 238 / 320 } } });
  });
  it('mirrors once and normalizes both axes by width', () => {
    const result = new PairTracker().update({ anchor: [blob(240, 80)], guide: [blob(80, 120)] }, 'red-green', 320, 0);
    expect(result).toEqual({ valid: true, reason: 'NONE', pair: { anchor: { x: .25, y: .25 }, guide: { x: .75, y: .375 } } });
  });
  it('never averages multiple plausible blobs', () => expect(new PairTracker().update({ anchor: [blob(240), blob(200)], guide: [blob(80)] }, 'red-green', 320, 0)).toMatchObject({ valid: true, pair: { anchor: { x: .25 } } }));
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
  it('double-green accepts vertically separated hands and picks a measured pair despite a third candidate', () => {
    expect(new PairTracker().update({ anchor: [blob(160, 60), blob(160, 180)], guide: [] }, 'green-green', 320, 0)).toMatchObject({ valid: true });
    expect(new PairTracker().update({ anchor: [blob(240), blob(80), blob(160)], guide: [] }, 'green-green', 320, 0)).toMatchObject({ valid: true, pair: { anchor: { x: .25 }, guide: { x: .75 } } });
  });
  it('tracks both hands through reordered clutter, changes of scale and fast motion', () => {
    const tracker = new PairTracker();
    for (let i = 0; i < 60; i++) {
      const x = 70 + i, y = 240 - i;
      const hands = [blob(x), { ...blob(y), areaPx: i % 2 ? 105 : 1100 }];
      const anchor = i ? [blob(20, 25), ...hands.reverse(), blob(290, 210)] : hands;
      expect(tracker.update({ anchor, guide: [] }, 'green-green', 320, i * 50)).toMatchObject({
        valid: true, pair: { anchor: { x: 1 - y / 320 }, guide: { x: 1 - x / 320 } },
      });
    }
    expect(tracker.update({ anchor: [blob(12), { ...blob(308), areaPx: 105 }], guide: [] }, 'green-green', 320, 3000).valid).toBe(true);
  });
  it('starts with the matching gloves when a slightly larger background patch is visible', () => {
    const anchor = [{ ...blob(20, 30), areaPx: 616 }, { ...blob(160, 70), areaPx: 560 }, { ...blob(160, 170), areaPx: 572 }];
    expect(new PairTracker().update({ anchor, guide: [] }, 'green-green', 320, 0))
      .toMatchObject({ valid: true, pair: { anchor: { x: .5 }, guide: { x: .5 } } });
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
