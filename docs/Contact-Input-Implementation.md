# Contact input implementation and agent handoff

Implemented against the 2026-11-22 v3 proposal, on the synchronized `6072c3b` game baseline. This document describes the delivered software. The v1/v2/v3 proposal files remain historical design records; their “not implemented” status describes their publication time.

## Architecture

```text
UNO D2 / GND -> CC1 at 9600 -> existing p5.serialserver -> WebSocket envelope
VirtualTransport -------------------------------> same envelope / byte decoder
  -> CC1 parser -> ContactClassifier -> ContactSession -> InputHost / UiAction dispatcher

Camera or synthetic pixels -> existing OpenCV Worker -> GloveController
  -> raw midpoint for focus / calibrated PREVIEW_SHOT for continuous aim
```

There is one authoritative host, one Matter world, one camera controller and at most one contact transport. The opener owns all of them. `ControlWindow` moves live controls without duplicating a game or creating a second socket. `MotionBridge` and `ContactSession` together provide the persistent player/device session above individual rounds; a separate scene-owned camera would break that lifecycle.

| Implementation | Responsibility |
| --- | --- |
| `firmware/copper-contact/copper-contact.ino` | D2 pull-up, 8/15 ms debounce, open rearm, nonce handshake, sequential edges and heartbeat, bounded UART queue |
| `src/input/contact/protocol.ts` | Bounded ASCII byte framing and CC1 field/version/channel validation |
| `src/input/contact/transport.ts` | Real bridge WebSocket adapter and virtual bridge/device; bounded close acknowledgement |
| `src/input/contact/debounceModel.ts` | Explicit simulation of firmware filter, not physical evidence |
| `src/input/contact/contactClassifier.ts` | Device/host clock mapping, short/hold classification, state/sequence/liveness checks |
| `src/input/contact/session.ts` | Device lifecycle, target/context capture, UI focus/scan, diagnostics, player actions, popup cleanup |
| `src/input/inputHost.ts` | Snapshot history and transaction ownership, contact gate, atomic direct shot, rollback, lock deadline |
| `src/shared/uiActions.ts`, `src/game/app.ts` | Typed common dispatch for mouse/contact game navigation and settings |
| `src/input/motionBridge.ts` | Persistent camera lifecycle; calibrate only missing profiles unless explicitly requested |
| `src/motion/controller.ts` | Guided countdown sampling, raw pointing, in-memory A/B profiles, recalibration hooks |
| `src/motion/gestures.ts` | Continuous preview and hover; suppress old dwell commit when contact is enabled |
| `src/game/ui/shotPreview.ts` | One live/pending/locked snapshot for arrow and optional existing estimate |

## Contract 1.2

Public contract/defaults/fixtures are mirrored in the legacy folder `interface-v1.1`; its directory name is retained for compatibility, but its content version is now **1.2**. Internal vision Worker messages remain **1.0**. Old 1.1 callers receive VERSION_MISMATCH.

Continuous `InputSource` remains `keyboard | motion`. Discrete `CommandSource` adds `contact`. New host-owned fields are `contactEnabled` and `pendingShot`; optional declarations allow small standalone motion fixtures, while the real host initializes them explicitly. The new `COMMIT_SHOT { snapshotId }` is contact-only. Contact `ARM_SHOT` also requires a snapshot ID. Keyboard/motion ARM still use their existing empty payload.

The host retains up to 200 ms / 32 valid previews. DOWN captures the newest sample no later than the mapped device DOWN time, bound to the current context. Motion capture requires a fresh calibrated hand vector and a current-context preview. The snapshot is available for at most 1530 ms (the 1500 ms short-touch limit plus 30 ms for release delivery). Moving fingers during release cannot change the captured shot. Tracking loss, input-source/turn/scene changes, cancellation and expiry invalidate it. Once armed, vision sampling pauses. FIRE uses the locked snapshot and contact readiness independently of camera tracking.

Two-step ARM publishes `armed` and never launches. FIRE needs a new gesture after at least 100 ms open and 350 ms since locking. Direct validates and consumes its snapshot, invokes the existing spawn path, consumes inventory and publishes `resolving` in one transaction; observers never see an intermediate armed phase. Command deduplication is retained; physical spawn exceptions roll back and do not consume inventory.

The original five-second lock deadline remains the latest possible FIRE time. A held contact begun in armed can extend the displayed lock only until its three-second cancellation threshold plus 30 ms scheduling allowance. Clearing the gesture/context clears the extension. A shorter release after the original deadline cannot fire.

Contact selection submits with `source: contact`, rather than impersonating keyboard input. UI navigation uses a typed dispatcher shared with DOM buttons. Target, session/context and option-list revision are captured at DOWN; changed contexts consume the gesture. No flight input is queued. Mode switching is disabled while armed, resolving, calibrating or holding a contact. Selection can use actual bird rectangles, visible player options or an optional 1.2-second scan.

## CC1 and timing

```text
Host: CC1 HELLO <nonce>\n
UNO:  CC1 READY <nonce> 1 <uptimeMs>\n
UNO:  CC1 EDGE <nonce> <seq> <uptimeMs> 0 DOWN|UP\n
UNO:  CC1 STATE <nonce> <seq> <uptimeMs> 0 0|1\n
```

Nonce: 1–40 alphanumeric/hyphen characters. Unsigned values: at most 2^32-1. Only channel 0 is active. Lines are bounded to 128 characters; CR is ignored. READY resets sequence zero; the first subsequent STATE/EDGE is sequence one. Firmware reports debounce-confirmation timestamps, in monotonic wire order. Raw candidate time is retained for debounce, not backdated after a later heartbeat. Timer rollover/backwards time requires reconnection rather than accepting an ambiguous cycle.

Firmware samples without blocking delay, requires 8 ms stable close and 15 ms stable open, and suppresses startup-held edges until 100 ms open. A 256-byte output ring is drained only while UART buffer space is available. Queue overflow invalidates the protocol session until a new HELLO rather than silently losing an edge. The complete sketch compiles for `arduino:avr:uno`, AVR platform 1.8.8, without third-party libraries.

The browser requires exact monotonic sequence progression; duplicates are ignored, gaps/backwards time invalidate the stream. A READY/heartbeat maps UNO time to host time; events older than 250 ms or over 100 ms into the future are rejected. Heartbeat is every 500 ms; timeout is 1500 ms. Hold emission additionally requires a heartbeat within 650 ms. A contradictory open STATE during a press cannot synthesize a release click. No infinite auto-reconnect or queued command retry exists.

The bridge adapter uses `list`, explicit `openserial` at 9600, `write`, `data`, `close` and `error`. Each data envelope contains one ASCII byte. HELLO retries every 750 ms within a five-second handshake; socket/open operations are also bounded. A drained write is not a device acknowledgement. Real-to-virtual switching invalidates the old generation immediately, waits for close or a 500 ms bound, then permits the replacement connection. No browser Web Serial or p5 client library is required.

## Session lifecycle and calibration

Camera/controller and contact are independent of round restarts. Profiles survive menu, results, retry and map changes. A valid hand vector immediately enables input for a player with saved calibration, including on the first frame after a tracking interruption. An explicitly stopped camera can be started again; it requires new calibration. Color changes invalidate all profiles and enter guided calibration. The standalone motion lab retains its own calibration controls.

Guided calibration separates ACTIVATE from sampling: one short release starts a 1.5-second countdown; then the original sampler needs a stable one-second pose. Neutral, close and far progress independently. The final action confirms direction/power and saves. Hold goes back one step; missing tracking restarts sampling. A/B remain separate profiles; the MVP uses one shared wired glove set.

Popup close/dock retains devices and game state. Pending virtual gestures are aborted on pointer cancellation, focus loss or surface handover; an idle focus change must not cancel a locked shot. Hidden player surfaces disconnect contact to discard buffered data. Keyboard commands remain explicit and available, including during tracking faults. Stopping/reloading the owning page ends the session.

## Validation and physical boundary

Run from `stack-starter-v2`, with Node 24:

```powershell
npm ci
npm run check:vendor
npm test
npm run build
```

Browser scripts use `FLOCK_TEST_URL`, `FLOCK_PLAYWRIGHT` (path to playwright-core), optional `FLOCK_BROWSER` (Edge executable), and `FLOCK_TEST_OUTPUT`. They create fresh temporary browser profiles and never attach to the user's browser. Scripts:

- `scripts/contact-browser-check.mjs`: real synthetic pixels/Worker + virtual CC1 + host/physics, guided calibration, both confirmation modes, pause/guide, complete solo and eight-throw duel, detached controls, rematch, occlusion/reconnect. Fixed-step acceleration only advances the real physics after contact-triggered launches.
- `scripts/contact-bridge-browser-check.mjs`: actual installed bridge socket/list/error/shutdown/fallback; deliberately opens no COM port.
- `scripts/contact-boundary-browser-check.mjs`: keyboard-driven virtual contact, Space isolation, pending guide gate, idle popup lock preservation, partial hold/focus cancellation, both modes with guide on/off, and protocol fault recovery.
- `scripts/ui-browser-check.mjs`: original responsive, main/detached, keyboard, maps, guide and inventory regression; persistence expectation updated for the retained camera session.
- `scripts/motion-browser-check.mjs`: existing image/Worker and gesture regression, including dual green and simulated camera MediaStream.
- `scripts/browser-check.mjs`: existing game/physics/map regression.

Detailed evidence and limitations are recorded in `tasks/records/Contact-input-20261122.md`. Local screenshots/JSON output live in ignored `.local/contact-check/`. Compilation and native serial enumeration succeeded. No UNO was found in the fresh list (only COM3–COM6 Bluetooth ports), so no firmware was uploaded and no pad/snap, physical-camera-plus-UNO, latency or novice-user result is claimed. Those acceptance tests require the physical setup, not another software ownership split.

## Deployment constraints

`Start-Contact-Bridge.cmd` and `scripts/contact-bridge.mjs` reuse the external course bridge via `FLOCK_SERIAL_BRIDGE`, with a relative course-layout default. `FLOCK_BRIDGE_NODE` can select its runtime; the game and bridge need not use the same Node major version. Preflight checks versions and native enumeration; it never silently installs tools or kills an unrelated service. The cloned game repository alone does not contain the external bridge. Virtual input remains fully self-contained.

Keep one trusted game owner and close other p5 lab clients. The installed bridge has no exclusive-owner lease or origin allowlist. It listens on loopback; do not expose it to the LAN. A nonce protects against stale protocol data, not an untrusted local client. Read `Contact-Input-User-Guide.md` for setup, wiring, recovery and another-computer instructions.
