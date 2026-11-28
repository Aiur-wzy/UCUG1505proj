import { expect, it } from 'vitest';
import { rinkRenderScale } from '../../src/game/ui/renderScale';
it('keeps small rinks supersampled and increases real pixels for a large or high-DPI display', () => {
  expect(rinkRenderScale(720, 300, 1)).toBe(2);
  expect(rinkRenderScale(720, 1250, 1.5)).toBe(2.75);
  expect(rinkRenderScale(720, 900, 2)).toBe(2.5);
  expect(rinkRenderScale(936, 1000, 2)).toBe(2.25);
  expect(rinkRenderScale(720, 2200, 3)).toBe(3);
});
