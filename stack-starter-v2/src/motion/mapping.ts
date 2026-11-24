import defaults from '../shared/defaults.json';
import type { CalibrationProfile, HandPair, Observation } from './types';
import { clamp, distance } from './types';

export const wrapDeg = (deg: number): number => ((deg + 180) % 360 + 360) % 360 - 180;
export const pairAngle = (pair: HandPair): number => Math.atan2(-(pair.guide.y - pair.anchor.y), pair.guide.x - pair.anchor.x) * 180 / Math.PI;
/** Undirected hand axis, oriented toward the top of the mirrored preview.
 * Same basis as game aiming: 0 = up; positive = right. Endpoint/color order is irrelevant. */
export function pairAimDeg(pair: HandPair): number {
  let dx = pair.guide.x - pair.anchor.x, dy = pair.guide.y - pair.anchor.y;
  if (dy > 0 || (dy === 0 && dx < 0)) { dx = -dx; dy = -dy; }
  return Math.atan2(dx, -dy) * 180 / Math.PI;
}
export function mapPair(pair: HandPair, profile: CalibrationProfile, atMs: number,
  limits = defaults.shotLimits): Observation {
  const span = profile.dFar - profile.dClose;
  if (!(span >= defaults.calibration.minimumSpanWidthRatio)) throw new Error('Invalid calibration distance span');
  const r = clamp((distance(pair.anchor, pair.guide) - profile.dClose) / span);
  return { pair, atMs, r, rearmed: false,
    midpoint: { x: (pair.anchor.x + pair.guide.x) / 2, y: (pair.anchor.y + pair.guide.y) / 2 },
    aimDeg: clamp(profile.sign * pairAimDeg(pair), limits.aimMinDeg, limits.aimMaxDeg),
    power01: clamp((r - defaults.gesture.powerStartR) / (1 - defaults.gesture.powerStartR)) };
}
