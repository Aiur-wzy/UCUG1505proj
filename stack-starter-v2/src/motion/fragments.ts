import type { BlobCandidate } from '../shared/vision-worker';

// A seam leaves two short pieces facing each other across a narrow gap.
// Test along the split axis so nearby full-size gloves stay independent.
function seam(a: BlobCandidate, b: BlobCandidate, vertical: boolean): boolean {
  const [x, y, w, h] = vertical ? ['x', 'y', 'width', 'height'] as const : ['y', 'x', 'height', 'width'] as const;
  const span = Math.max(a[w], b[w]);
  const overlap = Math.min(a[x] + a[w], b[x] + b[w]) - Math.max(a[x], b[x]);
  const gap = Math.max(a[y], b[y]) - Math.min(a[y] + a[h], b[y] + b[h]);
  return gap >= 0 && gap <= span * .6 && overlap >= .6 * Math.min(a[w], b[w])
    && (Math.max(a[h], b[h]) <= (vertical ? .8 : .52) * span ||
      (Math.min(a.areaPx, b.areaPx) <= .32 * Math.max(a.areaPx, b.areaPx) && Math.min(a[h], b[h]) <= .55 * span));
}

export function joinGloveFragments(blobs: BlobCandidate[]): BlobCandidate[] {
  const hands: BlobCandidate[] = [];
  for (const b of blobs) {
    const index = hands.findIndex(a => seam(a, b, true) || seam(a, b, false));
    if (index < 0) { hands.push(b); continue; }
    const a = hands[index], areaPx = a.areaPx + b.areaPx;
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    hands[index] = { x, y, areaPx,
      width: Math.max(a.x + a.width, b.x + b.width) - x,
      height: Math.max(a.y + a.height, b.y + b.height) - y,
      cx: (a.cx * a.areaPx + b.cx * b.areaPx) / areaPx,
      cy: (a.cy * a.areaPx + b.cy * b.areaPx) / areaPx };
  }
  return hands;
}
