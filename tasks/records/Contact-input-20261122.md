# Contact input acceptance record

Date: 2026-11-22 (Asia/Shanghai). Baseline: `6072c3b`; implementation developed locally on `motion-work`. No remote push is part of this record.

## Delivered software

- CC1 UNO firmware for D2/GND copper contact and the existing 9600-baud p5.serialserver tool.
- Independent real/virtual contact transport with explicit port choice, handshake, open rearm, short-release classification, continuous 3-second hold, disconnect/recovery and fault diagnostics.
- Default Two-step lock/launch and selectable atomic Direct launch; keyboard controls retained.
- Host-owned pre-contact snapshot history, live/pending/locked preview, optional shared landing estimate and expired-lock cancellation handling.
- Contact-controlled menus/options, birds, pause/resume, maps, retry, results and rematch; raw pointing or optional automatic focus scan.
- Guided pose countdown/sampling, persistent camera and A/B calibration profiles, active-player rearm, combined/detached controls with a single host.
- User guide, another-computer bridge preflight, firmware wiring instructions, contract 1.2 mirror and agent handoff.

## Automated validation

| Check | Result |
| --- | --- |
| Unit tests | **269 / 269 passed**, 18 files; baseline was 225 tests |
| TypeScript app / Worker / tools | Passed |
| English runtime/source check | Passed |
| Local OpenCV 4.13.0 integrity | Passed, 10,964,323 bytes |
| Production build | Passed; existing large Phaser chunk warning remains informational |
| Public contract / defaults / Worker mirrors | SHA-256 matches runtime files |
| Git whitespace check | Passed |
| UNO compile, AVR Boards 1.8.8 | Passed; 4532 bytes flash (14%), 718 bytes global RAM (35%) |

Fresh Edge profiles ran these browser suites against the locally built app:

| Suite | Recorded checks | Errors |
| --- | ---: | ---: |
| `contact-browser-check.mjs` | 9 | 0 |
| `contact-boundary-browser-check.mjs` | 6 | 0 |
| `contact-bridge-browser-check.mjs` | 5 | 0 |
| `ui-browser-check.mjs` | 17 | 0 |
| `motion-browser-check.mjs` | 17 | 0 |
| `browser-check.mjs` | 37 | 0 |
| Total | **91** | **0** |

The contact end-to-end suite uses the real synthetic image, OpenCV Worker, serial byte parser, gesture classifier, application routing and Matter physics. It completes guided calibration from the lobby, Two-step lock/cancel/launch, Direct pause/launch, guide and mode changes through pause, a full solo round, retry, a full eight-throw duel, alternating rematch and occlusion/reconnect recovery. The simulation advances the real fixed-step world after launches to shorten long glides; it never directly calls ARM or FIRE.

Additional boundary checks cover Space isolation, no action on DOWN, guide lockout while pressing, idle window/focus changes preserving a lock, discarded flight presses, partial holds, cancellation on focus loss, both modes with guide on/off, heartbeat/reset/unplug/stale/gap recovery, and firmware-debounce bounce simulation. Unit tests cover exact 2999/3000 ms boundaries, short-window limits, sequence/parser validation, candidate expiration and invalidation, direct rollback/deduplication, and lock deadline extension without late FIRE.

Existing regression suites cover the portrait rink and seven viewport sizes, bird cards/ability bubbles, both windows and keyboard focus, map navigation, inventory/score, all four effects, five-map geometry and full duels. The motion suite covers red/green, dual green, noise/brightness, crossing/ambiguity, A/B calibration, rearm, lost tracking and a generated MediaStream. Its duplicate bird selector was updated to target the visible solo inventory after the earlier dual-column game change. The UI suite's old camera-destruction expectation was changed to verify the newly required profile persistence.

Rendered game and detached controls screenshots were inspected. Evidence remains in ignored `.local/contact-check/{contact,boundaries,bridge,ui,motion,game}/`. JSON reports contain actual check names and errors; screenshots are local artifacts rather than claimed physical-device recordings.

## Actual local tool checks

The external tool preflight used system Node **22.4.1**, p5.serialserver **0.0.34**, serialport **13.0.0**, and ws **8.22.2**. Native serial enumeration succeeded. A real browser connected to the actual loopback WebSocket server, received the port list, confirmed that a socket alone does not enable contact, switched safely to virtual input and received the real write-without-open-port error. No physical serial port was opened during this test.

Fresh enumeration found **COM3, COM4, COM5 and COM6, all Bluetooth ports**, and did not find an UNO. The historical COM8 launcher message is not fresh detection. Firmware compilation used the installed Arduino CLI/AVR compiler, with output under ignored `.local/firmware-build`; no board was uploaded or overwritten.

Windows sandbox restrictions prevented the initial Edge/AVR executable launches. The successful runs used approved local execution outside that sandbox with fresh test browser profiles. No user browser session was accessed.

## Physical and user acceptance: not performed

The software/virtual gates above passed. These require hardware or participants and remain explicitly unverified:

1. Wiring continuity, electrical bounce, comfortable finger placement and strain relief.
2. At least 100 deliberate contacts, with misses and duplicates counted; provisional target at least 98 recognized once and zero duplicate throws.
3. Actual snapping versus deliberate touch-and-release, with measured timing before changing debounce values.
4. Synthetic camera plus a real UNO, then real gloves plus a real UNO, including lighting and cable movement.
5. Physical event-to-feedback median/P95 under load; provisional P95 target below 150 ms excluding intentional timing windows.
6. Real two-player glove handover and two novice-user trials, recording every administrator intervention.

No accuracy, physical latency or novice usability claim is derived from simulation. Follow [the user guide](../../docs/Contact-Input-User-Guide.md) for assembly and these checks. The full delivered architecture and agent continuation notes are in [the implementation handoff](../../docs/Contact-Input-Implementation.md).
