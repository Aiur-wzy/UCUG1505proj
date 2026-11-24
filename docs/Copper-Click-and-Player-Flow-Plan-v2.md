# Copper contact input and player-led flow: implementation plan v2

Date: 2026-11-22. Supersedes v1. Status: revised proposal only; no firmware or runtime changes implemented. The subsequent implementation is one complete delivery, without developer ownership splits or postponing requested software features.

## 1. Verified baseline

- Remote `game-work` is now `6072c3b`, including the earlier B baseline `6e71d5d`. Local `motion-work` was fast-forwarded to `6072c3b`; local `game-work` also points there. Remote branches were not changed. Existing untracked submission documents were preserved.
- The current game includes five distinct maps, solo level navigation, duel map selection, portrait layouts, and detachable controls. Do not plan against the original square-field prototype.
- Current glove input recognizes red/green or two-green regions, calibrates each player, selects birds with a close-pose dwell, and updates angle/power together. Keyboard confirmation remains required.
- `MotionBridge.start()` currently only starts in play/calibration; returning to the menu stops motion. This lifecycle must change to support hands-on menu navigation.
- Detached controls currently move live DOM into a same-origin popup. The opener owns the only host, physics world and motion controller. Preserve that ownership model.
- Installed files show Arduino IDE 2.3.10 and Arduino AVR Boards 1.8.8. Target board: Arduino Uno R3 (`arduino:avr:uno`). Physical board/COM discovery was inconclusive because the sandbox CLI used an isolated Arduino data directory and could not load discovery tools; do not interpret this as an absent board or broken installation.
- Keep Node 24, TypeScript 7.0.2, Vite 8.3.6, Phaser 4.2.1 with Matter, and the existing OpenCV Worker. No dependency upgrade is required for this feature.
- After synchronization: 225 unit tests passed; English-source check, typecheck and production build passed. Browser and physical-device tests were not rerun in this planning task.

## 2. Recommended interaction

Use vision for continuous intent and a copper contact for discrete confirmation:

`two glove regions -> OpenCV -> pointing / angle / power`

`two copper pads -> UNO digital input -> USB serial -> contact classifier -> action router`

Both paths converge at the authoritative application/shot host. Do not synthesize OS mouse clicks or keyboard events. This is a contact switch, not an acoustic snap detector: thumb/middle-finger pads may touch before the audible snap. Start with deliberate touch-and-release and validate the actual snap contact waveform before promising snap timing.

Recommended gestures:

- Short touch-and-release: activate the focused option or confirm a shot according to the selected Two-step or Direct mode.
- Continuous contact for **3000 ms**: emit BACK once. In armed, cancel the lock; in unpaused select/adjust, open pause; in pause, return to play without a lock; in a submenu/calibration step, go back one safe step; in results, return to lobby. Root lobby is a no-op. One hold never cascades through cancel, pause and menu. Release after hold never clicks.
- Do not fire or confirm on DOWN. Short actions occur on UP, so a long hold cannot accidentally fire before being recognized.
- Initial short duration: 8-600 ms after debounce. Release between 600 and 3000 ms cancels the gesture without clicking. This deliberate dead zone prevents an abandoned long hold from firing. Show a progress indicator toward 3 s. The 3 s threshold is mandatory; short-window/debounce parameters are tunable.
- No double-click gesture. Two-step mode uses two separate cycles, with a 100 ms open interval and a 350 ms post-lock guard. Direct mode uses one atomic shot command on short release.
- During flight, consume contact gestures without queueing subsequent actions, including long holds. Require a new gesture after settlement; keyboard/operator pause remains available.
- Keep mouse/keyboard functional through the same reducers. A contact does not bypass a disabled command or tracking gate.

Except for the required 3000 ms hold threshold, timing values below are initial tuning values, not measured performance. Finger pairing and pad dimensions remain adjustable after a comfortable real-glove trial.

## 3. Hardware design

Minimum materials: UNO R3, USB data cable, two small copper foil/conductive-fabric pads, flexible insulated wire, breadboard or secured connector, insulation tape/heat-shrink, and optional 1 kohm series resistor. No capacitive-touch module, microphone, servo or extra microcontroller is needed.

Recommended single-channel wiring:

```text
UNO D2 (INPUT_PULLUP) -- optional 1 kohm -- pad A
                                           |
                                    finger contact
                                           |
UNO GND -------------------------------- pad B
```

Open contact reads HIGH; closed reads LOW. The internal pull-up supplies a defined open state. Never wire the two touching pads directly between 5V and GND. Use D2 rather than D0/D1, which are used by serial. Insulate the backs/edges and wire joints; leave only intended outward contact faces exposed. Secure wires at the wrist with slack so fingers do not pull the board. Keep copper away from the large colored tracking regions where possible; measure whether glare affects segmentation. Use USB power for the initial build.

Start with internal pull-up and software filtering. Only add a stronger external pull-up after measured noise/contact resistance justifies it; a capacitor can erase short contacts and is not the first fix. Verify pad-to-pad continuity before diagnosing software. A disconnected wire is electrically indistinguishable from a permanently open switch with this simple circuit: heartbeats detect loss of the board, not a broken glove lead. Include a contact-test step each session.

MVP duel uses one shared instrumented glove set, with explicit handover and active-player readiness. If two simultaneous sets are later required, add D3/GND as channel 1 on the same UNO, or a second UNO with explicit channel-to-player binding. Do not infer player identity from a serial port or USB vendor ID. Ignore inactive-player channels.

## 4. Firmware responsibilities and electrical timing

Arduino C++ in a small sketch; use `pinMode(INPUT_PULLUP)`, `digitalRead`, `millis`, and `Serial`. No additional firmware library is required. Avoid dynamic String accumulation and blocking `delay()` loops.

1. Poll every approximately 1 ms without blocking.
2. Accept a closed transition after 8 ms stable LOW, and an open transition after 15 ms stable HIGH. Record first candidate transition time, and report confirmed edges with sequence numbers.
3. On power-up or handshake, suppress interaction until the switch has been open for 100 ms. Starting with fingers touching must never click.
4. Send DOWN/UP only on changes, plus a 500 ms state heartbeat. Never emit a stream of CLICKs while held.
5. Browser classifies 8-600 ms cycles as short on UP. Emit hold once at 3000 ms only with a live, continuously closed contact and fresh heartbeat. Release in the intervening dead zone is a canceled gesture. If UP reports >=3000 ms before the host timer ran, emit hold once, subject to freshness, never a click. A missing heartbeat, disconnect, open edge or invalidated context resets the gesture; separate touches never accumulate. Use device duration and synchronized host progress rather than assuming both clocks share an epoch.
6. Debounce is primarily firmware-owned. Browser owns semantic hold/click, duplicate suppression, cooldown and game-state validation. Do not build two independent click classifiers.

Bench test real snapping versus deliberate taps. If valid snaps are shorter than the initial close threshold, tune based on captured raw transition timings or adopt an edge-capture strategy; do not blindly remove all debounce. First verify 100 deliberate cycles before tuning for fast snaps.

## 5. Serial transport and protocol

Use native Web Serial in desktop Chrome/Edge on localhost or HTTPS. Retain the current local launcher. UNO R3 normally provides USB serial, not a native keyboard/mouse interface; do not reflash its USB interface for HID.

Select 115200 baud, 8N1 at both ends. Week10 uses 9600; either works for small contact messages, but the project must document one matched setting. Week10 lab1 recommends Web Serial and gives p5.serialcontrol as fallback. Lab2 demonstrates line-delimited sensor readings via the legacy bridge. Apply those transport ideas directly in TypeScript; do not add p5.js solely for serial.

Proposed wire protocol `CC1`: ASCII, one message per LF, optional CR stripped, maximum 128 bytes per line. Fields are bounded tokens/unsigned integers. Example schemas (not implemented):

```text
Host -> UNO: CC1 HELLO <connectionNonce>
UNO -> Host: CC1 READY <connectionNonce> <firmwareVersion> <uptimeMs>
UNO -> Host: CC1 EDGE <connectionNonce> <seq> <uptimeMs> <channel> <DOWN|UP>
UNO -> Host: CC1 STATE <connectionNonce> <seq> <uptimeMs> <channel> <0|1>
```

The host generates a new unpredictable nonce on every connection/recovery; UNO echoes it. HELLO resets protocol state and requires open-to-rearm. Send HELLO again during a bounded startup handshake because opening serial may reset an UNO; do not depend only on a fixed sleep. Allow up to 5 seconds for READY, then expose Retry. No automatic infinite reconnect or repeated permission prompts.

Use one nonblocking stream reader, incremental text decoding and a bounded line buffer. Test partial lines, multiple lines per chunk, malformed fields, unsupported versions and oversized input. No command retry/replay: a missed click is preferable to a duplicate throw. Drop duplicate/old sequence values. A sequence gap, backwards clock/reset, or heartbeat timeout (>1500 ms) invalidates the pending gesture and requires handshake/rearm. Handle unsigned timer wrap explicitly or renegotiate before accepting subsequent input.

Do not compare UNO uptime directly with `performance.now()`. Estimate device-to-host timing at handshake/heartbeats and reject stale bursts (initial target: >250 ms transport age). On tab suspension, large scheduler stalls or visibility loss of the player surface, discard buffered input and renegotiate. Never stamp a buffered old press as a new action solely because it arrived now.

Serial Monitor, Serial Plotter, p5.serialcontrol and the game cannot own the same COM port simultaneously. Upload with the browser port released; close the monitor before reconnecting. Keep the fallback bridge optional, not a second process required for the first version.

## 6. Application contracts and ownership

Introduce a typed discrete-input boundary, separate from the continuous preview owner. Proposed internal event:

```text
ContactAction {
  eventId, connectionNonce, channel, gestureId,
  kind: ACTIVATE | BACK,
  downDeviceMs, upDeviceMs?, receivedHostMs,
  capturedSessionId, capturedContextId, capturedUiRevision,
  capturedPlayerId, capturedTargetId?
}
```

Capture game/UI context and target at DOWN. Validate again at UP or hold emission; reject if the scene, player, turn, option list, focus target or input gate changed. Continuous aim changes alone do not advance UI revision. Freeze target identity for that gesture so finger movement cannot click a different card.

Use `UiAction` for START, SET_MODE, SET_MAP, RETRY, NEXT_LEVEL, REMATCH, MENU, PAUSE, RESUME and calibration progression. Route existing DOM buttons and new input through the same dispatch functions instead of calling `.click()`. Use target IDs, allowed-actions and UI revision, not DOM coordinates, for final authorization. Respect existing flight/calibration navigation restrictions and current-level no-op behavior.

The existing shot contract uses `source: keyboard | motion` and only five commands. Propose contract 1.2 for explicit `source: contact` on discrete commands, an independent contact-ready gate and provenance; PREVIEW_SHOT remains keyboard or motion only. Update runtime and mirrored `interface-v1.1/contract.ts` together as required by AGENTS.md, clearly labeling that legacy directory's new protocol version, plus all fixtures, validators and mock hosts. Version-gate incompatible callers; do not silently add a source under protocol 1.1. UI actions remain a separate typed application contract.

Only the host maps ACTIVATE to ARM_SHOT/FIRE or the proposed atomic COMMIT_SHOT. UNO and transport never decide the game action. Menu BACK and shot CANCEL remain available during vision loss. All contact shot confirmations in glove-preview mode require valid tracking, calibrated active player, rearmed input, a legal phase and a valid snapshot. Preserve deliberate keyboard fallback rather than disguising serial as keyboard.

Critical invariant: one gesture ID produces at most one accepted semantic command and one shot. In Two-step, ARM_SHOT never cascades into FIRE; require a fresh DOWN in armed after the guard/open interval. In Direct, one atomic COMMIT_SHOT validates, freezes and launches internally, without an externally actionable intermediate armed frame. Never send two public commands with the same stale context. During resolving discard clicks, never queue them.

To avoid moving aim while snapping, retain approximately 200 ms of valid preview history and capture the latest fresh pre-DOWN snapshot. At DOWN show that pending candidate distinctly, without arming or consuming inventory. On short UP validate unchanged context, continuous tracking and candidate lifetime, then use that snapshot. Freshness is checked at capture; the pending transaction expires at 600 ms plus release-debounce allowance, rather than restamping an old sample as new. Contract 1.2 needs host-owned snapshot IDs for ARM_SHOT and COMMIT_SHOT; current 1.1 ARM snapshots the current preview. Dead-zone release, long hold, tracking loss or context changes discard the candidate and restore the live view. FIRE uses lockedShot, never a new vector.

## 7. Player-led flow

| Stage | Player interaction | Result / guard |
| --- | --- | --- |
| Device setup | Mouse connects serial, permits camera; optionally opens controls/fullscreen | Browser privilege setup only; audio is unlocked here |
| Contact test | Touch/release three times | Visible pulse and count; no game command |
| Guided calibration | Read pose prompt, touch to start a countdown, then separate fingers and hold pose | Countdown precedes one-second stable sampling; automatically advance through neutral/close/far |
| Direction check | Rotate/spread, then confirm | Save per-player profile; repeat for B in duel |
| Lobby | Glove midpoint points at large mode/map/start tiles; short contact activates | Camera must remain active in lobby; changing mode to duel requests B calibration if missing |
| Select | Point at visible active-player bird card; short contact confirms | Keep current vertical card order/ability bubbles; no hidden horizontal slots |
| Aim | Rotate/spread; short contact locks in Two-step or launches in Direct | Live arrow, optional guide and validated pre-contact snapshot |
| Locked | Two-step: separate fingers, then make a second short contact | FIRE after guard; continuous 3 s hold cancels |
| Flight | Wait | Automatic physics/settlement; no queued actions |
| Next turn | Next player takes gloves and adopts near pose | Handover overlay, active-player indication, open contact and rearm required |
| Results | Point/click Next, Retry, Rematch or Menu | NEXT only when valid; fresh UI revision prevents click-through |
| Pause | Continuous 3 s hold in select/adjust opens pause; short contact activates Resume | Resume clears lock; options include recalibrate and menu |
| Recovery | Read fault, retry or use keyboard | No automatic throw after recovery |

Make contact selection the default when the contact device is enabled. Disable dwell COMMIT in that mode, retaining hover and ability explanations; otherwise dwell could select just before a tap and the same tap could unexpectedly lock. Keep the existing dwell route as an explicit fallback mode.

Pre-calibration menus cannot depend on fully calibrated shot vectors: initially use the guided setup sequence and raw valid midpoint for coarse focus, or an optional automatic focus scan (about 1.2 s per item) controlled by contact. Scan fallback also allows pause/result/lobby use when vision is unavailable, but never authorizes aiming or firing through invalid vision.

Use a dedicated PlayerSessionController above game scenes. It owns camera/controller, calibration profiles and serial connection across menu, retry, map changes and results. Separate device lifecycle from round lifecycle. Invalidate/recalibrate on changed camera, color config, stance or explicit new player; keep profiles only in memory initially. Reusing a profile after a new session still requires near-pose readiness, not immediate input.

Detailed numbered instructions, numerical aim/power and calibration controls remain in the control panel per current project requirements. Keep the game window's rink complete, bird cards visible, qualitative arrow and concise state/focus feedback. A lone player needs to see the control panel: offer a combined player layout or a second display facing the player. Do not detach essential prompts to an administrator-only monitor. The control window becomes optional diagnostics, not a required operator station.

## 8. Multiwindow and browser limits

One serial service in the opener, one reader, one input router and one authoritative state. Moving/closing the controls popup does not reconnect serial, reinitialize calibration or create another physics world. Connect-device actions should originate from an actual user click in the owner window; never rely on cross-window synthetic clicks for permission.

Initial `requestPort()` requires a browser user gesture; incoming serial bytes cannot grant themselves permission. Camera permissions, popup/fullscreen and audio activation also require setup handling. Previously granted ports may be enumerated with getPorts, but reconnect remains explicit and tested. Therefore the target is independent play AFTER device setup, not zero-click cold boot. Refresh/closed owner ends the session. An unfocused game canvas must not stop serial actions, but a hidden/suspended player surface must not accumulate them.

## 9. One complete implementation delivery

No developer ownership split or staged partial handoff. All requested software belongs to one integrated development round:

1. UNO sketch, wiring/setup instructions, CC1 real and virtual transport, parser, debounce and 3 s classifier.
2. Contract 1.2, UI actions, state-aware router, both confirmation modes, bounded snapshots and exactly-once launch.
3. Live preview, optional aiming guide, synchronized attached/detached controls and player-facing settings.
4. Persistent device session, guided calibration, menu/map/mode navigation, bird selection, turn handover, pause/recovery and results/restart flows.
5. Complete no-hardware simulation, fault injection, automated tests, main/detached browser checks and handoff documentation.
6. A report separating software evidence from physical verification. If a wired UNO is available, test it in the same round; if unavailable, deliver the complete software and sketch and explicitly mark electrical/user acceptance unperformed. Simulation must not be presented as a real hardware pass.

Implementation can proceed internally from transport through routing and flow to validation, but no requested feature is deferred as another developer's task. This revision updates the plan only, not runtime code.

Proposed files: `firmware/copper-contact/copper-contact.ino`; `src/input/contact/{protocol,serialTransport,virtualTransport,contactClassifier}.ts`; `src/input/actionRouter.ts`; `src/shared/uiActions.ts`; `src/game/playerSession.ts`; `src/game/ui/playerFocus.ts`; diagnostics and tests. Preserve existing game rules and physics.

### 9.1 Selectable confirmation modes

| Setting | Short contact in adjust | Subsequent action | Hold |
| --- | --- | --- | --- |
| Two-step (default) | Validate snapshot and lock | Separate fingers and short-contact again to fire | 3 s cancels lock |
| Direct | Atomically freeze snapshot and launch on release | Ignore contact during flight | 3 s pauses/returns without launching first |

Expose `Confirmation: Two-step / Direct` in setup and player-accessible control settings. Store in session memory, shared by both players. Allow changes only in lobby or unlocked idle select/adjust with no active contact; disable in armed, flight, calibration or a pending gesture. Changing mode increments context/UI revision and clears candidates without firing. Keyboard Enter/Space/Esc retain their explicit behavior: a keyboard-created lock still needs FIRE in either mode.

Add `COMMIT_SHOT { snapshotId }` to contract 1.2. The authoritative host validates session, context, player, inventory, source readiness and ongoing tracking; consumes one snapshot; calls the existing launch path once; then publishes resolving. On rejection, inventory/throws remain unchanged. Deduplicate commandId and gestureId. Invalidate snapshots on reuse, source/turn change, timeout or cancel.

Retain the lock timeout but make 3 s cancellation reachable: a hold begun before the lock deadline may extend the lock solely until that gesture's 3 s threshold plus debounce. It never permits FIRE after the original deadline. A shorter release after the deadline cancels instead; disconnect or invalidation clears the bounded extension. A stuck contact never extends the lock indefinitely.

### 9.2 Live preview and aiming guides

Both modes always show a live qualitative arrow before confirmation. Update direction and length from the same valid angle/power samples with existing smoothing. Numeric readings stay in controls. Mark tracking loss visibly and block shot confirmation.

Reuse the existing `Show landing preview` estimate, initially off, with a player-accessible toggle also available in attached/detached controls. Display path and estimated landing marker using current map geometry, walls and banks; stop at first bird contact and do not predict special effects or later bird motion. Do not create a second prediction implementation.

The guide and arrow must share a snapshot: live during aiming, frozen to the candidate during contact, frozen to lockedShot after Two-step locking. Direct starts physics after accepted short release. Canceling a pending contact restores live preview. Toggling guides is presentation-only and changes no aim, lock, inventory, turn or score; disable the toggle while a contact gesture is pending. Keep its value across rounds in the session, reset for a new session. Test both action modes and both window layouts with guide on/off.

### 9.3 Required virtual connection and no-hardware debugging

Offer `Real Arduino / Virtual contact` as contact source, with `Connect virtual device` and `Disconnect` buttons. Virtual connection performs a mock CC1 handshake and provides heartbeat/state through the same parser, classifier and router. Never request a COM port or camera permission for simulation; display `SIMULATED INPUT` clearly.

Provide a large `Touch / Hold` button: pointerdown emits DOWN and pointerup emits UP. Pointer capture handles release outside. A focused Space shortcut may operate this diagnostic button, ignoring repeat and preventing propagation so it cannot also trigger keyboard FIRE. Add `Tap` (100 ms) and `Hold 3 s` convenience controls; the latter runs the real timer and can be canceled, never directly dispatches BACK. Keep heartbeats while held. Pointer cancellation, window blur during a virtual press, closure or disconnect aborts a gesture without creating a click.

Only one contact source can be active. Switching closes old readers/timers, changes nonce/context, clears pending gestures and any dependent lock, and requires open-to-rearm. Simulate partial/batched lines, bounce, duplicate/stale events, heartbeat loss, reset and disconnect. Bounce tests use a model of firmware debounce before protocol edges; browser classifier tests alone cannot validate physical debounce.

Required walkthrough without either physical device: Virtual contact -> Connect -> Start existing synthetic color-block camera -> contact test -> guided neutral/close/far calibration -> point at mode/map/bird -> adjust angle and distance -> exercise Two-step and Direct -> actual game physics/score -> retry/rematch. Repeat with guide on/off and detached controls. Keep block dragging, noise, brightness, occlusion and color configuration. Dragging blocks must never produce a contact event.

## 10. Validation and release gates

Software: short-click boundaries, 2999 ms release with no BACK/click, 3000 ms hold exactly once, release after hold with no click, heartbeat loss during hold, Two-step guards, Direct atomic commit and duplicate rejection, lock-timeout/hold interaction, guide-setting invariance, virtual-only end-to-end flow and source-switch cleanup. Also cover bounce, held contact across state changes, stale input, queue backlog, parser overflow, reset, disconnect, inactive-player press, pause/retry/map changes and duplicate views. Test synthetic camera plus virtual contact, synthetic camera plus real UNO, and real gloves plus UNO. The simulator injects protocol/edge events through the real parser/classifier, never calls FIRE directly.

Physical acceptance targets (proposed, not achieved): at least 100 deliberate cycles with >=98 recognized once and zero duplicates; zero unintended FIRE events in recovery/hold tests; record end-to-end event-to-feedback median and P95 with a provisional P95 goal below 150 ms excluding intentional hold/debounce duration. Log misses, not only successes. Test actual snapping separately from slower taps. Measure under scene load, varying lighting, wire movement and real two-player handover.

Player acceptance: repeat in Two-step and Direct, with guides on/off and attached/detached controls. After initial device setup, complete a solo level and a full eight-throw duel, retry/rematch, change maps, return to lobby, pause with a 3 s hold and recover from tracking loss without administrator input. Additionally cancel a Two-step lock with a 3 s hold, and prove a Direct long hold does not fire. Run at least two novice users and record interventions and unclear prompts; this is exploratory, not a usability claim.

Regression: preserve all five-map rules, geometry, inventory, preview estimates, source switching and both window layouts. Run check:english, vendor check, typecheck, tests, build and relevant main/detached browser suites before implementation delivery. Real board tests cannot be replaced by synthetic test counts.

## 11. Sources and unresolved choices

Local sources: `Week10/lab/lab1.pdf` (Web Serial preferred; bridge fallback; matching baud; exclusive port ownership); `Week10/lab/(Updated version) lab2_control pitch with Arduino and p5js.docx.pdf` (physical sensor to serial to visual/audio mapping). Paths are relative to the course workspace, not this repository. Existing source references: AGENTS.md, src/shared/contract.ts, src/input/motionBridge.ts, src/game/ui/controlWindow.ts, src/game/app.ts, src/motion/ui/calibrationPanel.ts.

Primary references:
- Arduino InputPullupSerial: https://docs.arduino.cc/built-in-examples/digital/InputPullupSerial/
- UNO R3: https://store.arduino.cc/products/arduino-uno-rev3
- Chrome Web Serial guide: https://developer.chrome.com/docs/capabilities/serial/
- Web Serial permission/security requirements: https://developer.mozilla.org/en-US/docs/Web/API/Serial/requestPort

Confirmed scope: required 3 s hold, default Two-step plus selectable Direct, live preview and optional guide, virtual connection with synthetic color blocks, and one complete implementation delivery. Provisional hardware/tuning: one shared wired glove set, thumb/middle-finger placement, 600 ms short-click ceiling and Web Serial at 115200. Before assembly verify pad comfort, contact duration, cable reach, board identity and display arrangement. No runtime implementation is included in this plan revision.
