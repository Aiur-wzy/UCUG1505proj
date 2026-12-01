# Contact input: setup and play

Double-click `Start-Game.cmd` to open the game inside Flock & Flick SerialControl. The project desktop edition connects directly to the UNO over USB. For browser development use `Start-Game.cmd --web` at http://127.0.0.1:4173/.

## 准备与就绪

选择「手套」并开始游戏。摄像头启动后 A、B 均可直接使用默认校准。默认将横向手距除以画面宽度、纵向手距除以画面高度，再用勾股定理合成。合成距离为 20%、50%、80% 时分别对应零、半、满力度。双手连线竖直时向正前方瞄准。若现场站位让玩家难以达到舒适力度，可在控制面板点「重新校准当前玩家」，请协助者记录中立、近距和远距，再确认保存。

使用默认或个人校准时，识别到双手连线即就绪，任意有效手距都可以选鸟和瞄准。短暂干扰时会持续匹配并将箭头保留最多约 0.2 秒；持续丢失时暂停瞄准，一旦重新识别就自动恢复。双步锁定后可将两手移出画面，在锁定后 5 秒内再次触碰并松开铜片发射。

## Quick start without hardware

1. Run `Start-Game.cmd` for play. Developers can start the desktop game lab with `Start-Game.cmd --lab`.
2. Choose an input method and start the game. The controls open in a second window. For keyboard play, select a bird with 1–4, aim, lock with Enter and launch with Space.
3. To inspect the virtual contact connection in glove mode, open **Player controls → Virtual contact → Connect virtual device**. The contact indicator shows the current pad state. Keyboard confirmation remains available.
4. Developers can run the desktop integration check to exercise the game with a simulated camera, colored blocks and virtual contact pulses. See [desktop interfaces and testing](Contact-Input-Implementation.md).

## Actions

Direction now follows the actual line between the hands in the mirrored preview: vertical is 0 degrees, leaning right is positive, and leaning left is negative. The upward-pointing end determines the shot, regardless of glove color order. Simulation and camera input use the same rule. Neutral calibration records a stable pose but does not rotate this direction; close/far poses still set power. Two separately visible green gloves may align vertically. At exactly horizontal, the axis has no upward end; right is the deterministic tie-break. Avoid that boundary for ordinary forward shots. Aim inversion is an explicit optional left/right reversal.

中文复测：刷新后重新校准，保持「反转瞄准方向」关闭。模拟「瞄准角度」0° 时两色块应一上一下，游戏箭头向上；+30° 时色块连线和箭头都向右倾 30°；−30° 时都向左倾 30°。间距改变力度，拖动角度不应再产生互余映射。真实手套按镜像预览中的同一连线方向操作。

| Situation | Short release | Continuous 3-second contact |
| --- | --- | --- |
| Menu / result / pause | Activate highlighted option | Result: menu; pause: resume; root menu: no action |
| Calibration | Start next pose countdown or confirm/save | Back one pose / abandon current sample |
| Choosing a bird | Select highlighted available bird | Pause |
| Aiming, Two-step | Freeze the pre-contact preview and lock | Pause without launching |
| Locked, either mode | Launch after a separate contact and guard | Cancel lock once |
| Aiming, Direct | Freeze and launch once | Pause without launching |
| Flight | Discard | Discard |

The short window is 8–1500 ms after firmware filtering. Releasing after 1500 ms but before 3000 ms does nothing. A long hold never also emits a click on release. Locks normally expire after 5 seconds. A cancellation hold begun before the deadline may finish, but never permits a launch after that original deadline. Separate fingers and start a new gesture after a phase/player change, fault or recovery.

**Enter locks, Space launches, Esc cancels** in both confirmation modes. Arrow keys/mouse still control the keyboard preview. Numeric values remain in the control deck. Camera tracking continues when keyboard aiming is selected; **Stop input** explicitly stops it.

The landing estimate is initially off. Toggle **Show landing preview** in controls, or hold to pause and select **Show aiming estimate**. It includes banks and walls, stops at first bird contact, and does not predict special effects. It is presentation only and is disabled during a pending contact. Amber indicates a pending or locked snapshot; gray indicates unavailable glove tracking. Releasing an abandoned gesture restores the live preview.

## Real UNO and copper pads

1. Wire UNO **D2 → pad A** and **GND → pad B**. D2 uses `INPUT_PULLUP`; touching is LOW. An optional 1 kohm series resistor can sit in the D2 lead. Do not connect touching pads between 5V and GND. Use insulated joints and wrist strain relief.
2. Open `firmware/copper-contact/copper-contact.ino` in Arduino IDE. Select **Arduino Uno**, identify its actual port, and upload. Close Serial Monitor/Plotter afterwards. Disconnect the game's real device first if uploading again.
3. Run `Start-Game.cmd`, choose gloves and start the game. In the control window choose **Real Arduino (desktop USB)** and **Connect desktop USB**. For browser-only play start `Start-Contact-Bridge.cmd` and `Start-Game.cmd --web` and choose **Real Arduino (local bridge)**.
4. Select the identified UNO and **Open selected port**. The game uses 9600 baud. The player chooses the port explicitly.
5. Wait for protocol readiness, then separate the copper pads for rearm. Perform three deliberate test taps before entering gameplay. Old Blink/sensor firmware is not CC1: a handshake timeout means you must check the sketch, port and exclusive serial access.
6. Start with the default glove calibration. Divide the horizontal glove gap by frame width and the vertical gap by frame height. Combine the two fractions using the Pythagorean theorem. A combined distance of 20%, 50% or 80% gives 0%, 50% or 100% power. Tilt the hand axis away from vertical to aim. For a personal range, choose **Recalibrate active player** and have a helper record neutral/close/far.

单人使用 A 的手套，D2 接触控制操作，D3 仅监测。两路状态都显示在控制面板。双人共用一块 UNO，A 用 D2/GND，B 用 D3/GND，双方轮流进入同一摄像头。两路都会上报，当前玩家的铜片可以操作。

Both modes display both contact states. Solo uses D2 for actions and monitors D3. Duel uses one UNO and one camera, with A on D2/GND and B on D3/GND. Only the active player enters the camera and controls the turn. Both players start with the default range and can save personal profiles for the session. A legacy single-channel sketch reports D3 as unavailable.

## Another developer's computer

Install Node 24 on the second computer, then run `Start-Game.cmd` with internet available on first launch. The launcher installs both locked dependency sets locally, builds the game and opens the desktop app. The desktop connects directly to an enumerated UNO. The remaining bridge instructions apply to browser mode only. For real input in the browser, obtain the external course `Arduino IDE/p5.serialserver-main` directory and install its dependencies on that computer.

Defaults resolve relative to the repository: `../../Arduino IDE/p5.serialserver-main`. To use another location, set environment variable `FLOCK_SERIAL_BRIDGE`. The bridge uses the system Node executable under Program Files on Windows; override with `FLOCK_BRIDGE_NODE` if necessary. Its Node must be 20 or newer. The game keeps its separate Node 24 runtime.

From `stack-starter-v2`, using Node 24:

```powershell
node scripts/contact-bridge.mjs check
node scripts/contact-bridge.mjs start
# End use intentionally; this stops only the configured bridge instance.
node scripts/contact-bridge.mjs stop
```

The preflight reports actual Node, bridge, serialport and ws versions and runs native port enumeration. Verified package versions here are p5.serialserver 0.0.34, serialport 13.0.0 and ws 8.22.2. The old launcher prints a historical COM8 line; use the fresh enumeration, never that old line, to choose a port.

Only one game owner should use the bridge. Close legacy p5 lab pages and Serial Monitor. The bridge allows shared port clients and has no exclusive lease: a client can close another client's port. Its HTTP 8080 page is a tool example, not the game. Keep HTTP 8080 and WebSocket 8081 on loopback. A busy port or unrelated process is reported, never killed automatically.

## Recovery and diagnostics

- **No bridge**: start the configured server. A requested connection retries automatically; the desktop edition uses direct USB.
- **No CC1 response**: check firmware, actual COM selection, 9600 baud, USB data cable, Serial Monitor and other clients. The game retries the handshake on the open port. Choose Disconnect before selecting a different port.
- **Heartbeat lost / reset / sequence gap**: the game discards the pending touch and resynchronizes automatically. Separate the pads and wait for Contact ready. A physical disconnect triggers retries of the previously selected port. Choose Disconnect to stop retrying.
- **Tracking lost while aiming**: brief interference holds the last aim for up to 0.2 seconds while tracking continues. After a longer loss, new locks and direct throws wait for the hands. The first valid hand vector restores aiming automatically, even with hands apart. Once locked in two-step mode, the shot uses its saved aim and power. The player can take both hands out of view and tap again within the five-second lock window. Long-hold back/pause and deliberate keyboard fallback remain available.
- **最近一次连接异常** 显示上一条异常的时间和原因。当前显示「触碰已就绪」时即可继续。如果之前连通过的板子连续 20 秒不回答握手，游戏会自动重新打开同一个端口。若拔插后端口号改变，请点「断开连接」，重新连接并选择新端口。
- **Game minimized**: the COM port stays open. On return, separate the copper pads and wait for the fresh device state. The game discards touches made while it was hidden.
- **Virtual fault tests**: sequence gap, duplicate, old timestamp, heartbeat stop, board reset, unplug, oversized line, and a firmware-debounce bounce model. The bounce model is not an electrical measurement. Use test-only mode before fault experiments.
- A disconnected glove wire can look exactly like an open switch. Heartbeats prove board communication, not pad continuity. Check the contact-test counter every session.

Physical acceptance still requires real gloves/UNO: 100 deliberate cycles, duplicate/miss counts, actual snapping versus slower taps, lighting and cable movement, median/P95 latency, two-player turn changes with both glove pairs, and two novice user trials. Software simulation does not establish those results.
