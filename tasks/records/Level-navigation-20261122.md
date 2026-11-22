# In-game level navigation — 2026-11-22

The solo level-name row now contains accessible buttons. Narrow screens use a Level dropdown, and fullscreen retains navigation. Switching starts the chosen level with its initial birds, inventory, score and shot state in the existing game and control windows. Selecting the current level preserves the round. Navigation is disabled during flight or calibration; old-session commands are rejected after a switch.

## Verification

- 225 unit tests passed.
- English-only checks, TypeScript checks and the production build passed.
- Five production-browser acceptance groups passed with no runtime or resource errors: all five level switches and synchronized controls; keyboard focus and armed/paused transitions; real-flight disabling and current-level preservation; responsive dropdown/fullscreen fit; and unchanged duel map selection.
- Desktop, 800-pixel and 390-pixel screenshots were visually inspected. The complete rink and bird choices remain visible.

Reproduce with `scripts/level-navigation-browser-check.mjs`. Local report and screenshots are under `stack-starter-v2/test-results/level-navigation-20261122/` and are excluded from Git along with generated builds and installed dependencies.
