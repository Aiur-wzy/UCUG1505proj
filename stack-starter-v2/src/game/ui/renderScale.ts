/** Render pixels are independent of world units and input coordinates. */
export function rinkRenderScale(worldHeight: number, cssHeight: number, devicePixelRatio: number): number {
  const requested = Math.max(2, Math.max(1, cssHeight) * Math.max(1, devicePixelRatio || 1) / worldHeight);
  return Math.min(3, Math.ceil(requested * 4) / 4);
}
