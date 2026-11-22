# Sketch Levels 2 and 5 — 2026-11-22

Implemented game rules version 2.13 using the user's 480-by-720 sketches. Shared defaults match interface-v1.1 exactly.

## Geometry and behavior

- Level 2: centered 480/320/110 scoring squares, top offsets 0/40/48, four-triangle bowtie centered at (240,259), one ordinary waiting bird at (240,420), initial score 1, four throws, target 11.
- Level 5: 480-square outer region, actual 440-by-240 middle region at (20,80) with matching paint/dashes/scoring, two 100-square high zones, upper banks of three 80-diagonal squares each, lower bank of five squares and one 80-hypotenuse triangle.
- Level 5 waiting birds at (240,498)/(240,342)/(240,198) score 0/1/2. Tangency is accepted; penetration is rejected. Each remains dynamic and effect-free, with four playable birds and target 14.
- Composite obstacles retain their concave exterior outlines for reflection. Convex Matter sensor parts introduce no internal bounce edges. Separate high regions both display 4 PT.
- Retry restores initial birds, inventory and score; level changes, duel and menu remove obsolete bodies.

## Verification

- 214 unit tests passed.
- English-only check, TypeScript checks and production build passed.
- 37 main-browser checks and 17 UI checks passed with no runtime errors or missing resources. The UI suite includes detached controls, inventory counts, score synchronization, four-throw results/retry, seven viewport sizes and synthetic glove calibration.
- Actual Matter playthroughs passed every solo level using legal host commands, without injecting positions or scores.

| Level | Final score | Target |
| --- | --- | --- |
| 1 | 6 | 6 |
| 2 | 12 | 11 |
| 3 | 12 | 12 |
| 4 | 21 | 14 |
| 5 | 17 | 14 |

Browser evidence is in `stack-starter-v2/test-results/levels-2-5-game-20261122/` and `stack-starter-v2/test-results/levels-2-5-ui-20261122/`. Level 2 and Level 5 screenshots were visually inspected for geometry, scoring labels, birds, layout and screen fit. Deterministic passing recipes are in `scripts/sketch-level-regressions.mjs`.

Play the built version at http://127.0.0.1:4173/. All changes remain local.
