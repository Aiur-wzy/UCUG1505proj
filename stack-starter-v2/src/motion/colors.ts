import defaults from '../shared/defaults.json';
import type { ColorSpec, VisionConfig } from '../shared/vision-worker';
import type { GloveMode } from './types';
export const defaultGloveMode: GloveMode = 'green-green';
const presets = {
  measured: defaults.vision,
  wide: { greenHueDeg: 120, hueHalfWidthDeg: 25, saturationMin: .3, valueMin: .2 },
  original: { greenHueDeg: 120, hueHalfWidthDeg: 18, saturationMin: .4, valueMin: .25 },
};
export type ColorPreset = keyof typeof presets;
const presetKey = 'flock.gloveColorPreset';
export function savedPreset(): ColorPreset {
  try {
    const id = localStorage.getItem(presetKey);
    if (id === 'wide' || id === 'original') return id;
  } catch { /* Storage unavailable. */ }
  return 'measured';
}
export function savePreset(id: ColorPreset): void {
  try { localStorage.setItem(presetKey, id); } catch { /* Session only. */ }
}
export function colorConfig(mode: GloveMode, preset: ColorPreset = 'measured'): VisionConfig {
  const settings = presets[preset];
  const spec = (id: ColorSpec['id'], hueDeg: number): ColorSpec => ({ id, hueDeg,
    halfWidthDeg: settings.hueHalfWidthDeg, saturationMin: settings.saturationMin, valueMin: settings.valueMin });
  return { width: defaults.vision.width, height: defaults.vision.height,
    colors: [spec('anchor', settings.greenHueDeg), spec('guide', mode === 'red-green' ? 0 : settings.greenHueDeg)],
    minAreaPx: defaults.vision.minBlobPixels, maxAreaRatio: defaults.vision.maxBlobFrameRatio };
}
export function hueDistance(a: number, b: number): number { return Math.abs(((a - b + 540) % 360) - 180); }
/** Circular hue mean excludes dark/grey highlights instead of averaging through red's 0° seam. */
export function sampleHue(pixels: Uint8ClampedArray): number {
  let sx = 0, sy = 0, count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i] / 255, g = pixels[i + 1] / 255, b = pixels[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
    if (max < 0.2 || delta / max < 0.35) continue;
    const raw = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
    const angle = raw * Math.PI / 3; sx += Math.cos(angle); sy += Math.sin(angle); count++;
  }
  if (count < 9 || Math.hypot(sx, sy) / count < 0.8) throw new Error('Color is unclear. Sample the center of the glove, away from highlights');
  return (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360;
}
export function validateColors(config: VisionConfig, mode: GloveMode): void {
  const [a, b] = config.colors;
  if (mode === 'red-green' && hueDistance(a.hueDeg, b.hueDeg) < Math.max(defaults.vision.minimumColorSeparationDeg, a.halfWidthDeg + b.halfWidthDeg)) {
    throw new Error('Red/green mode needs distinct colors. Select two-green mode for matching gloves');
  }
}
