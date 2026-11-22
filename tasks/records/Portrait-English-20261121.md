# Portrait rink, right-side selection and English interface

Date: 2026-11-21. This update extends the local two-window UI built on GitHub commit `6e71d5d`.

## Behavior

- The four choices remain in the main game window, in one horizontal row at the far right. Their order is Normal, Repel, Attract and Sticky. Keyboard keys 1–4 and glove selection use this same order. Glove dwell feedback highlights the corresponding card and fills its progress indicator.
- The detached control window contains aiming, power, launch, camera and calibration controls. Docking it never moves bird selection away from the main game stage.
- The physical world is 350 × 700. Phaser rendering, mouse coordinate mapping, launch candidates and painted field markings use shared world dimensions. The scene is uniformly scaled to fit available viewport height; it is neither cropped nor stretched. Scrolling to docked controls does not enlarge the rink.
- The scoring center is `(175,180)`, with solo square half-sizes of 145, 90 and 40. The duel square retains half-size 130. Nine launch candidates at 38-unit intervals leave room for a complete eight-throw duel. Speed, drag, wall rebound coefficients and special-effect timing remain unchanged.
- Menu text, bird names, instructions, scores, pause/results, accessibility labels, HTML metadata, control-window labels, camera calibration, error feedback and all diagnostic pages are English. Shared fixture labels are English too.
- `AGENTS.md` records the ongoing language and layout requirements. `npm run check:english` rejects Chinese characters in runtime source/assets and requires English HTML metadata; the production build runs this check automatically. The current README is English.

## Verification

- 129 automated tests passed. Updated coordinate fixtures preserve the existing scoring, collision, wall and launch assertions. A new geometry check verifies the portrait ratio, scoring-zone containment, valid launch positions and room for the eighth throw.
- TypeScript checks and production build passed. Shared defaults and fixture mirrors match. The pre-existing Phaser bundle-size advisory remains.
- Game browser regression: 28 checks passed in development and preview, including five solo levels, three complete duels, all four bird effects, low-speed wall rebounds, sticky pairs, anchored radial effects, keyboard/mouse and mixed input.
- Window/UI regression: 12 checks passed in development and preview, including one authoritative game world, persistent main-screen bird selection, popup/dock/close/reload recovery, input focus, lock expiry, fullscreen, synchronized results and calibration inside the child window.
- Real canvas geometry was checked at 1920×1080, 1440×900, 1366×768, 1024×768 and 390×844. In each case the entire canvas stayed inside the viewport, both physical and displayed dimensions had ratio 1:2, and the four cards shared one row to its right.
- The main game, result and calibration states were checked for English text and accessibility labels. The 340px control window and 390px game layout had no horizontal overflow.
- Motion browser suite: 16 checks passed on the preview build, covering red/green and two-green calibration, independent player profiles, dwell selection, direction/power mapping, occlusion recovery, lifecycle cleanup, mocked permission denial, synthetic camera-stream shutdown and an actual game throw driven by the local OpenCV pipeline.

Browser: Microsoft Edge 157.0.4341.60. Node: the project-local Node 24.22.1. No page runtime errors or missing-resource errors were observed.

## Evidence and reproduction

Browser reports and screenshots are in the Git-ignored `stack-starter-v2/test-results/portrait-*` directories. The compact result summary is [Portrait-English-browser-20261121.json](Portrait-English-browser-20261121.json).

From `stack-starter-v2`, run `npm.cmd test`, `npm.cmd run build`, then `npm.cmd run preview`. The optional browser scripts are `scripts/browser-check.mjs`, `scripts/ui-browser-check.mjs` and `scripts/motion-browser-check.mjs`. Supply `FLOCK_PLAYWRIGHT` with a local `playwright-core` installation path, `FLOCK_TEST_URL` with the server address and `FLOCK_TEST_OUTPUT` with a separate evidence directory.

Physical glove colors, camera placement, lighting and live input latency still require hands-on verification. All camera-stream checks in this run used synthetic data; no physical camera permission was requested.
