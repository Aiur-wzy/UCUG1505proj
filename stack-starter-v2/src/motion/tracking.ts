import defaults from '../shared/defaults.json';
import type { BlobCandidate, ColorId } from '../shared/vision-worker';
import type { GloveMode, HandPair, PairResult, Point } from './types';
import { distance } from './types';

const point = (blob: BlobCandidate, width: number): Point => ({ x: 1 - blob.cx / width, y: blob.cy / width });
type Detection = Point & { area: number };
type DetectedPair = { anchor: Detection; guide: Detection };

// On acquisition, ignore small patches relative to the smallest expected glove.
// In two-green mode, one glove plus a tiny speck cannot establish a pair.
function acquisitionCandidates(blobs: Detection[], required: number): Detection[] {
  const ranked = [...blobs].sort((a, b) => b.area - a.area);
  const reference = ranked[required - 1];
  if (!reference || reference.area < ranked[0].area * 0.25) return [];
  return ranked.filter(blob => blob.area >= reference.area * 0.4);
}
function similarArea(current: Detection, previous: Detection): boolean {
  return current.area >= previous.area * 0.35 && current.area <= previous.area / 0.35;
}
export class PairTracker {
  private previous: DetectedPair | null = null;
  private older: DetectedPair | null = null;
  private olderAt = -Infinity;
  private atMs = -Infinity;
  reset(): void { this.previous = null; this.older = null; this.atMs = -Infinity; }
  update(candidates: Record<ColorId, BlobCandidate[]>, mode: GloveMode, width: number, atMs: number): PairResult {
    if (atMs <= this.atMs || atMs - this.atMs > defaults.transport.maxSampleAgeMs) this.reset();
    const detect = (blob: BlobCandidate): Detection => ({ ...point(blob, width), area: blob.areaPx });
    const sameColor = mode === 'green-green';
    let anchor = candidates.anchor.map(detect);
    let guide = sameColor ? [] : candidates.guide.map(detect);
    if (!this.previous) {
      anchor = acquisitionCandidates(anchor, sameColor ? 2 : 1);
      if (!sameColor) guide = acquisitionCandidates(guide, 1);
    }
    // Keep looking near the last measured hands through a bad frame.
    const fail = (reason: Exclude<PairResult, { valid: true }>['reason']): PairResult => ({ valid: false, reason });
    if (anchor.length < (sameColor ? 2 : 1) || (!sameColor && !guide.length)) return fail('COLOR_MISSING');
    const choices: DetectedPair[] = [];
    if (sameColor) {
      for (let i = 0; i < anchor.length; i++) for (let j = i + 1; j < anchor.length; j++) {
        const [a, b] = [anchor[i], anchor[j]].sort((a, b) => b.y - a.y || a.x - b.x);
        choices.push({ anchor: a, guide: b });
        if (this.previous) choices.push({ anchor: b, guide: a });
      }
    } else for (const a of anchor) for (const b of guide) choices.push({ anchor: a, guide: b });
    let selected: DetectedPair;
    if (!this.previous) {
      if (choices.length !== 1) return fail('AMBIGUOUS_BLOBS');
      selected = choices[0];
    } else {
      const previous = this.previous;
      const predict = (hand: keyof DetectedPair): Point => {
        const last = previous[hand], prior = this.older?.[hand];
        if (!prior) return last;
        const steps = Math.min(1, (atMs - this.atMs) / (this.atMs - this.olderAt));
        return { x: last.x + (last.x - prior.x) * steps, y: last.y + (last.y - prior.y) * steps };
      };
      const anchorAt = predict('anchor'), guideAt = predict('guide');
      const cost = (pair: DetectedPair) => distance(pair.anchor, anchorAt) + distance(pair.guide, guideAt)
        + 0.025 * (Math.abs(Math.log(pair.anchor.area / previous.anchor.area)) + Math.abs(Math.log(pair.guide.area / previous.guide.area)));
      let ranked = choices.filter(p => similarArea(p.anchor, previous.anchor) && similarArea(p.guide, previous.guide))
        .map(pair => ({ pair, a: distance(pair.anchor, previous.anchor), b: distance(pair.guide, previous.guide) }))
        .filter(item => Math.max(item.a, item.b) <= defaults.vision.maxCentroidJumpWidthRatio)
        .map(item => ({ pair: item.pair, cost: cost(item.pair) }))
        .sort((a, b) => a.cost - b.cost);
      if (!ranked.length) {
        // A new pose can move faster or change area more than a local match.
        // Reacquire a clearly identifiable pair from this very frame.
        const a = acquisitionCandidates(anchor, sameColor ? 2 : 1);
        const b = sameColor ? a : acquisitionCandidates(guide, 1);
        if (a.length !== (sameColor ? 2 : 1) || b.length !== (sameColor ? 2 : 1)) return fail('POSITION_JUMP');
        ranked = choices.filter(p => a.includes(p.anchor) && b.includes(p.guide))
          .map(pair => ({ pair, cost: cost(pair) })).sort((x, y) => x.cost - y.cost);
      }
      selected = ranked[0].pair;
      const alternate = ranked.slice(1).find(({ pair }) => !(sameColor && pair.anchor === selected.guide && pair.guide === selected.anchor));
      // Similar matches inside one hand's footprint still give a useful position.
      if (alternate && alternate.cost - ranked[0].cost < 0.04 &&
        Math.max(distance(selected.anchor, alternate.pair.anchor), distance(selected.guide, alternate.pair.guide)) > 0.055) {
        return fail('AMBIGUOUS_BLOBS');
      }
    }
    if (distance(selected.anchor, selected.guide) < 0.055) return fail('PAIR_TOO_CLOSE');
    this.older = this.previous; this.olderAt = this.atMs;
    this.previous = selected; this.atMs = atMs;
    const pair: HandPair = { anchor: { x: selected.anchor.x, y: selected.anchor.y }, guide: { x: selected.guide.x, y: selected.guide.y } };
    return { valid: true, pair, reason: 'NONE' };
  }
}
