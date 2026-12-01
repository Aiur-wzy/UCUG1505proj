import { describe, expect, it } from 'vitest';
import { ContactClassifier, type ContactSignal } from '../../src/input/contact/contactClassifier';
import { LineDecoder, parseLine } from '../../src/input/contact/protocol';
import { DebounceModel } from '../../src/input/contact/debounceModel';
import { harness } from './helpers';

function device() {
  const signals: ContactSignal[] = [], faults: string[] = [];
  const c = new ContactClassifier(s => signals.push(s), m => faults.push(m));
  let seq = 0;
  const packet = (ms: number, down: boolean, edge = false, received = ms + 10000) => c.packet({ kind: edge ? 'EDGE' : 'STATE', nonce: 'n', seq: ++seq, ms, down, channel: 0 }, received);
  c.packet({ kind: 'READY', nonce: 'n', ms: 0 }, 10000);
  packet(0, false); c.tick(10100); signals.length = 0;
  const cycle = (duration: number) => { packet(200, true, true); for (let ms = 500; ms < 200 + duration; ms += 500) packet(ms, true); packet(200 + duration, false, true); };
  return { c, packet, signals, faults, cycle };
}
describe('CC1 framing and validation', () => {
  it('recovers monitor-only D3 after missing heartbeats or edges without issuing gestures or disconnecting', () => {
    const { c, signals, faults } = device();
    const level = (seq: number, ms: number, down: boolean) => c.packet({kind: 'EDGE', nonce: 'n', seq, ms, channel: 1, down}, ms + 10000, true);
    level(4, 200, true);
    expect(c.contactDown).toBe(true);
    expect(c.pressed).toBe(false);
    c.tick(12000, true);
    expect(c.contactDown).toBeNull();
    level(9, 3000, false);
    expect(c.contactDown).toBe(false);
    expect(faults).toEqual([]);
    expect(signals.filter(s => s !== 'clear')).toEqual([]);
  });
  it('assembles arbitrarily split and adjacent lines, stripping CR', () => {
    const decoder = new LineDecoder(), lines: string[] = [];
    for (const chunk of ['CC1 RE', 'ADY n 1 0\r\nCC1 STATE n ', '1 0 0 0\n']) for (const b of new TextEncoder().encode(chunk)) { const line = decoder.byte(b); if (line !== null) lines.push(line); }
    expect(lines.map(parseLine)).toHaveLength(2); expect(parseLine(lines[1])).toMatchObject({ kind: 'STATE', down: false });
  });
  it.each(['CC1 READY n 3 0', 'CC1 EDGE n 1 -1 0 DOWN', 'CC1 EDGE n 1 0 2 DOWN', 'CC1 STATE n 1 0 0 3', 'CC1 STATE n 4294967296 0 0 0', 'CC1 EDGE n 1 0 0 DOWN extra', 'noise'])('rejects %s', line => expect(parseLine(line)).toBeNull());
  it('reads both UNO generations and independent player channels', () => {
    expect(parseLine('CC1 READY n 1 80')).toMatchObject({ channels: 1 });
    expect(parseLine('CC1 READY n 2 80')).toMatchObject({ channels: 2 });
    expect(parseLine('CC1 EDGE n 1 95 1 DOWN')).toMatchObject({ channel: 1, down: true });
  });
  it('drops oversized input until newline and then recovers', () => {
    const decoder = new LineDecoder(); const lines: string[] = [];
    for (const b of new TextEncoder().encode('x'.repeat(129) + '\nCC1 READY n 1 0\n')) { const line = decoder.byte(b); if (line !== null) lines.push(line); }
    expect(lines).toEqual(['CC1 READY n 1 0']);
  });
  it.each([-1, 256, 2.5, '67', null])('rejects non-byte %s', value => expect(() => new LineDecoder().byte(value)).toThrow());
});
describe('contact timing and recovery', () => {
  it.each([8, 100, 600, 1323, 1500])('one tap at %i ms', duration => { const d = device(); d.cycle(duration); expect(d.signals.filter(s => s === 'tap')).toHaveLength(1); expect(d.signals).not.toContain('hold'); });
  it.each([1, 7, 1501, 1576, 2999])('no action at %i ms', duration => { const d = device(); d.cycle(duration); expect(d.signals.filter(s => s === 'tap' || s === 'hold')).toEqual([]); });
  it('exactly one hold at 3000, no click on release or repeat', () => {
    const d = device(); d.packet(200, true, true); for (let t = 500; t <= 3000; t += 500) d.packet(t, true);
    d.c.tick(13199); expect(d.signals).not.toContain('hold'); d.c.tick(13200); d.c.tick(13201); d.packet(3300, false, true);
    expect(d.signals.filter(s => s === 'hold')).toHaveLength(1); expect(d.signals).not.toContain('tap');
  });
  it('reports the physical level even when a startup-held contact cannot trigger an action', () => {
    const d = device();
    d.c.packet({ kind: 'READY', nonce: 'n', ms: 0 }, 10000);
    expect(d.c.contactDown).toBeNull();
    d.c.packet({ kind: 'STATE', nonce: 'n', seq: 1, ms: 0, channel: 0, down: true }, 10000);
    expect(d.c.contactDown).toBe(true);
    expect(d.c.pressed).toBe(false);
    d.c.abortGesture();
    expect(d.c.contactDown).toBe(true);
    d.c.packet({ kind: 'EDGE', nonce: 'n', seq: 2, ms: 20, channel: 0, down: false }, 10020);
    expect(d.c.contactDown).toBe(false);
    d.c.reset();
    expect(d.c.contactDown).toBeNull();
    expect(d.signals).not.toContain('tap');
  });
  it('release recognizes a hold when the host timer has not run', () => { const d = device(); d.cycle(3000); expect(d.signals.filter(s => s === 'hold')).toHaveLength(1); });
  it('does not accumulate separate contacts', () => { const d = device(); d.cycle(1500); d.c.tick(11800); d.packet(1900, true, true); d.packet(2400, true); d.packet(2900, true); d.packet(3400, false, true); expect(d.signals).not.toContain('hold'); });
  it('requires an open interval; startup-held state never clicks', () => {
    const d = device(); d.c.reset(); d.c.packet({ kind: 'READY', nonce: 'n', ms: 0 }, 10000);
    d.c.packet({ kind: 'STATE', nonce: 'n', seq: 1, ms: 0, down: true, channel: 0 }, 10000);
    d.c.tick(10500); expect(d.c.ready).toBe(false); expect(d.signals).not.toContain('tap');
  });
  it('invalidates on heartbeat loss and ignores release after abort', () => {
    const d = device(); d.packet(200, true, true); d.c.tick(11701); expect(d.faults).toHaveLength(1); expect(d.signals).not.toContain('hold');
    const e = device(); e.packet(200, true, true); e.c.abortGesture(); e.packet(300, false, true); expect(e.signals).not.toContain('tap');
  });
  it('a contradictory heartbeat never synthesizes a release click', () => {
    const d = device(); d.packet(200, true, true); d.packet(300, false); expect(d.signals).not.toContain('tap'); expect(d.faults).toHaveLength(1);
  });
  it('drops duplicate packets, fails gaps, old bursts and backwards clocks', () => {
    const d = device(); d.packet(200, true, true);
    d.c.packet({ kind: 'EDGE', nonce: 'n', seq: 2, ms: 200, down: true, channel: 0 }, 10200); expect(d.signals.filter(s => s === 'down')).toHaveLength(1);
    d.c.packet({ kind: 'STATE', nonce: 'n', seq: 4, ms: 300, down: true, channel: 0 }, 10300); expect(d.faults).toHaveLength(1);
    const stale = device(); stale.packet(200, true, true, 10500); expect(stale.faults).toHaveLength(1);
    const reset = device(); reset.packet(200, true, true); reset.packet(0, true); expect(reset.faults).toHaveLength(1);
  });
  it('firmware debounce model rejects bounce and emits one cycle', () => {
    const m = new DebounceModel(), edges: boolean[] = [];
    for (let t = 0; t < 400; t++) { const down = (t >= 110 && t < 114) || (t >= 116 && t < 118) || (t >= 120 && t < 200) || (t >= 205 && t < 208); const e = m.sample(down, t); if (e !== null) edges.push(e); }
    expect(edges).toEqual([true, false]);
  });
  it('accepts fresh heartbeats across gradual device clock drift while rejecting a sudden late packet', () => {
    const d = device();
    for (let n = 1; n <= 240; n++) d.packet(n * 500, false, false, 10000 + n * 502);
    expect(d.faults).toEqual([]);
    d.packet(120500, true, true, 10000 + 241 * 502 + 350);
    expect(d.faults).toEqual(['A contact packet arrived late.']);
    expect(d.signals).not.toContain('down');
  });
});
describe('authoritative contact shot transaction', () => {
  it.each(['ARM_SHOT', 'COMMIT_SHOT'] as const)('%s freezes the pre-DOWN preview, not finger movement', type => {
    const h = harness('motion'); h.host.setContactReady(true); h.toPhase('adjust');
    const before = h.now(); h.send('PREVIEW_SHOT', { aimDeg: 35, power01: 0.9 }, 'motion');
    expect(h.host.captureContact('g', before)).toBe(true);
    // Keep tracking live while the pads stay together for the full short-touch window.
    for (let elapsed = 0; elapsed < 1500; elapsed += 100) {
      h.advance(100); h.report();
    }
    const command = h.host.command(type, { snapshotId: 'g' }, 'contact'); expect(h.host.submit(command).accepted).toBe(true);
    const shot = type === 'ARM_SHOT' ? h.host.getContext().lockedShot : h.shots[0]; expect(shot).toMatchObject({ aimDeg: 12, power01: 0.6 });
    expect(h.host.submit(command).duplicate).toBe(true); expect(h.shots).toHaveLength(type === 'COMMIT_SHOT' ? 1 : 0);
  });
  it('never publishes an armed frame for direct launch', () => {
    const h = harness(); h.host.setContactReady(true); h.toPhase('adjust'); const phases: string[] = []; h.host.subscribe(s => phases.push(s.context.phase));
    h.host.captureContact('g'); h.host.submit(h.host.command('COMMIT_SHOT', { snapshotId: 'g' }, 'contact'));
    expect(phases).not.toContain('armed'); expect(h.host.getSnapshot().shotsTaken).toBe(1);
  });
  it.each(['expired', 'lost', 'pause', 'retry', 'source', 'disconnect'])('rejects %s candidate without using inventory', fault => {
    const h = harness('motion'); h.host.setContactReady(true); h.toPhase('adjust'); h.host.captureContact('g');
    if (fault === 'expired') h.advance(1531);
    if (fault === 'lost') h.report({ validPair: false });
    if (fault === 'pause') h.host.setPaused(true);
    if (fault === 'retry') h.host.retry();
    if (fault === 'source') h.host.setPreviewSource('keyboard');
    if (fault === 'disconnect') h.host.setContactReady(false);
    expect(h.host.submit(h.host.command('COMMIT_SHOT', { snapshotId: 'g' }, 'contact')).accepted).toBe(false);
    expect(h.shots).toHaveLength(0); expect(h.host.getSnapshot().shotsTaken).toBe(0);
  });
  it('bounds a hold extension and never allows a late FIRE', () => {
    const h = harness(); h.host.setContactReady(true); h.toPhase('armed'); h.advance(4500); h.host.captureContact('g'); h.advance(700);
    expect(h.host.getContext().phase).toBe('armed'); expect(h.host.submit(h.host.command('FIRE', {}, 'contact')).accepted).toBe(false); expect(h.shots).toHaveLength(0);
    const k = harness(); k.host.setContactReady(true); k.toPhase('armed'); k.advance(4500); k.host.captureContact('g'); k.advance(3031); expect(k.host.getContext().phase).toBe('adjust');
  });
  it('rolls back a failed direct spawn without inventory consumption', () => {
    const h = harness(); h.host.setContactReady(true); h.toPhase('adjust'); h.host.captureContact('g'); h.fail();
    expect(() => h.host.submit(h.host.command('COMMIT_SHOT', { snapshotId: 'g' }, 'contact'))).toThrow();
    expect(h.shots).toHaveLength(0); expect(h.host.getContext().lockedShot).toBeNull(); expect(h.host.getSnapshot().shotsTaken).toBe(0);
  });
});
