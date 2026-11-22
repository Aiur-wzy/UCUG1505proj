# Duel maps and landing preview — 2026-11-22

Game rules version 2.14 is built and available at http://127.0.0.1:4173/. Shared defaults match interface-v1.1. Changes remain local.

## Delivered

- The lowest Level 5 waiting bird moved down half a body (18 units) from y=498 to y=516. Initial solo score stays at 3.
- Map names: First Light; Ramparts of Thorns; Rivals in the Narrows; Fortune on Every Wind; Hearts in Harmony.
- Both modes share the production Show landing preview toggle in the same control panel. Toggling preserves the shot and lock, and survives docking. Preview includes walls and banks, stops at first bird contact, and excludes later bird movement and special effects.
- Duel uses one four-bird column per team: A on the left, B on the right. Each side retains its own count badges; only the active side accepts selection. Glove targets follow that side.
- Duel score header mirrors A/score on the left and score/B on the right, with Throws at the top right. Each team adds the highest 1/2/4-point zone under each bird center. Results and control scores agree.
- All five maps are selectable from the menu or the top Map selector. Changing maps starts a fresh round; selection is disabled during flight. All preplaced birds are removed in duel. Rematches alternate starters.
- Duel environment scales uniformly by 1.3 to 624 by 936, launch (312,884); birds remain radius 18. Collision bounds, obstacles, zone scoring, painted field, pointer input, prediction and open-bottom exit all follow the enlarged geometry. Solo retains 480 by 720.

## Validation

- 222 unit tests passed; English-only checks, TypeScript checks and production build passed.
- 37 general game-browser checks, 17 existing UI checks and 5 dedicated duel/preview browser groups passed without runtime or resource errors.
- Solo playthroughs still pass all five targets. Dedicated duel checks complete eight legal throws on each map without injecting positions or scores, verifying inventory, owner-specific glove targets, score/result synchronization, rematch and map resets.
- Seven viewport sizes from 390 by 844 to 1920 by 1080 fit the complete rink, both bird columns, team scores and ability bubbles. Fullscreen and scaled pointer aiming passed. Screenshots were visually inspected.
- Actual physics fixtures verify the enlarged right wall and open-bottom exit, unchanged bird radius and restoration of solo seeds after leaving duel.

Evidence: `stack-starter-v2/test-results/duel-maps-game-20261122/`, `duel-maps-ui-20261122/` and `duel-maps-new-20261122/`. The dedicated suite is `scripts/duel-map-browser-check.mjs`.
