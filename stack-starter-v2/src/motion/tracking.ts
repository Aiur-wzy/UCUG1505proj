import defaults from '../shared/defaults.json';
import type { BlobCandidate, ColorId } from '../shared/vision-worker';
import type { GloveMode, HandPair, PairResult, Point } from './types';
import { distance } from './types';

const point = (blob: BlobCandidate, width: number): Point => ({ x: 1 - blob.cx / width, y: blob.cy / width });
type Detection = Point & { area: number };
type DetectedPair = { anchor: Detection; guide: Detection };

/** Only discard tiny detached specks. A possible second hand vetoes selection. */
export function singleGlove(candidates: Record<ColorId, BlobCandidate[]>, mode: GloveMode, width: number, height: number): Point | null {
  const blobs = mode === 'green-green' ? candidates.anchor : [...candidates.anchor, ...candidates.guide];
  if (!blobs.length) return null;
  const largest = blobs.reduce((a, b) => a.areaPx >= b.areaPx ? a : b);
  if (largest.areaPx < defaults.vision.minBlobPixels * 2) return null;
  if (blobs.some(b => b !== largest && (b.areaPx >= defaults.vision.minBlobPixels * 2 || b.areaPx >= largest.areaPx * 0.16))) return null;
  return { x: 1 - largest.cx / width, y: largest.cy / height };
}

export class SingleGloveGate {
  private since = 0;
  private lastAt = -Infinity;
  private samples = 0;
  private previous: Point | null = null;

  reset(): void {
    this.previous = null;
    this.samples = 0;
  }

  update(cursor: Point | null, atMs: number, lastPairAt: number): Point | null {
    if (!cursor) {
      this.reset();
      return null;
    }
    if (!this.previous || atMs <= this.lastAt || atMs - this.lastAt > defaults.transport.maxSampleAgeMs ||
        distance(cursor, this.previous) > defaults.vision.maxCentroidJumpWidthRatio) {
      this.since = atMs;
      this.samples = 0;
    }
    this.previous = cursor;
    this.lastAt = atMs;
    this.samples++;
    // A recent pair has priority even if one glove briefly disappears behind the other.
    return this.samples >= 4 && atMs - this.since >= 200 && atMs - lastPairAt >= 400 ? cursor : null;
  }
}

export class PairTracker {
  private previous: DetectedPair | null = null;
  private largestHandArea = 0;

  singleCursor(candidates: Record<ColorId, BlobCandidate[]>, mode: GloveMode, width: number, height: number): Point | null {
    const cursor = singleGlove(candidates, mode, width, height);
    if (!cursor || mode !== 'green-green' || !this.largestHandArea) return cursor;
    // Two touching green gloves can produce one connected component.
    return candidates.anchor.some(b => b.areaPx > 1.6 * this.largestHandArea) ? null : cursor;
  }
  private atMs = -Infinity;
  reset(): void {
    this.previous = null;
    this.atMs = -Infinity;
    this.largestHandArea = 0;
  }
  update(candidates: Record<ColorId, BlobCandidate[]>, mode: GloveMode, width: number, atMs: number): PairResult {
    const sameColor = mode === 'green-green';
    const detect = (b: BlobCandidate): Detection => ({ ...point(b, width), area: b.areaPx });
    const anchor = candidates.anchor.map(detect);
    const guide = sameColor ? anchor : candidates.guide.map(detect);
    if (!anchor.length && !guide.length) this.largestHandArea = 0;

    // History ranks current measurements only. Never emit a previous position as a new sample.
    const age = atMs - this.atMs;
    const previous = age > 0 && age < 800 ? this.previous : null;
    const continuity = previous ? 1 - age / 800 : 0;
    const largest = Math.max(0, ...anchor.map(b => b.area));
    const usable = (b: Detection, last?: Detection) =>
      !sameColor || b.area >= defaults.vision.minBlobPixels * 2 || b.area >= largest * .7 ||
      (last && age <= defaults.transport.maxSampleAgeMs && distance(b, last) < .08);
    const score = (b: Detection, last?: Detection) =>
      .05 * Math.log(b.area) - (last ? continuity * Math.min(.25, distance(b, last)) : 0);

    let selected: DetectedPair | undefined;
    let best = -Infinity;
    let tooClose = false;
    for (const a of anchor) for (const b of guide) {
      if (a === b || !usable(a, previous?.anchor) || !usable(b, previous?.guide)) continue;
      if (sameColor && !previous && (a.y < b.y || (a.y === b.y && a.x > b.x))) continue;
      const gap = distance(a, b);
      if (gap < .04) { tooClose = true; continue; }
      // Prefer two sizeable, separate gloves. Extra blobs and fast moves never veto a pair.
      const rank = score(a, previous?.anchor) + score(b, previous?.guide)
        + .2 * Math.min(gap, .25) - .11 * Math.min(.4, Math.abs(Math.log(a.area / b.area)));
      if (rank > best) { best = rank; selected = { anchor: a, guide: b }; }
    }
    if (!selected) return { valid: false, reason: tooClose ? 'PAIR_TOO_CLOSE' : 'COLOR_MISSING' };
    this.previous = selected; this.atMs = atMs;
    this.largestHandArea = Math.max(selected.anchor.area, selected.guide.area);
    const pair: HandPair = { anchor: { x: selected.anchor.x, y: selected.anchor.y }, guide: { x: selected.guide.x, y: selected.guide.y } };
    return { valid: true, pair, reason: 'NONE' };
  }
}
